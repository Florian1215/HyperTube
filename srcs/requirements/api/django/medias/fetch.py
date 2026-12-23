import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Literal

import requests
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.translation import get_language_from_request
from redis.exceptions import RedisError

from config.cache import LIFETIME_MOVING, LIFETIME_RECENT, LIFETIME_STABLE, is_outdated, is_recent, is_released, \
    keep_saved_data
from config.errors import MEDIA_NOT_FOUND
from config.exceptions import external_service
from config.tmdb_media import format_tmdb_image
from medias.models import BackdropUrl, Media, Genre, MediaLanguage
from medias.pagination import fetch_tmdb_page, TMDB_MAX_COUNT
from medias.services.tmdb import TMDBService

logger = logging.getLogger(__name__)

# a released movie with more votes is always listed: with fewer, it needs its images and the length of a feature film
FEW_VOTES = 10
MIN_RUNTIME = 60
RUNTIME_LIFETIME = timedelta(days=30)
# TMDB doesn't know the runtime yet: it may be added soon
UNKNOWN_RUNTIME_LIFETIME = timedelta(days=1)


def get_or_fetch_media_lang(media, lang, media_data=None):
    try:
        media_lang = media.languages.get(lang=lang)
    except MediaLanguage.DoesNotExist:
        with external_service('TMDB', MEDIA_NOT_FOUND.format(type=media.type)):
            if media_data is None or 'title' not in media_data:
                tmdb = TMDBService(lang)
                media_data = tmdb.get_media(media.type, media.tmdb_id, False)
            media_lang, _ = media.languages.get_or_create(lang=lang, defaults={
                'title': media_data['title'],
                'summary': media_data['overview'],
            })
    return media_lang


def get_collection_id(media_data):
    return (media_data.get('belongs_to_collection') or {}).get('id', 0)


def get_media_fields(type, media_data):
    fields = {
        'year': media_data['release_date'][:4],
        'poster_url': format_tmdb_image(media_data['poster_path'], 'w500'),
        'backdrop_url': format_tmdb_image(media_data['backdrop_path'], 'original'),
        'original_language': media_data['original_language'],
        'rating': media_data['vote_average'],
        'vote_count': media_data['vote_count'],
        'original_title': media_data['original_title'],
        'status': media_data['status'],
        'release_date': media_data['release_date'],
        'budget': media_data.get('budget'),
        'revenue': media_data.get('revenue'),
        'production_countries': [c['iso_3166_1'] for c in media_data.get('production_countries', [])],
        'production_companies': [c['name'] for c in media_data.get('production_companies', [])]
    }
    if type == 'movies':
        fields['runtime'] = media_data['runtime']
        fields['collection_id'] = get_collection_id(media_data)
    else:
        fields['in_production'] = media_data['in_production']
        fields['end_date'] = media_data.get('last_air_date')
        fields['number_of_seasons'] = media_data['number_of_seasons']
        fields['number_of_episodes'] = media_data['number_of_episodes']
    return fields


def set_media_relations(media, media_data, image_data):
    media.cast.all().delete()
    media.crew.all().delete()
    if media.type == 'series':
        for creator in media_data['created_by']:
            media.crew.create(crew_id=creator['id'], name=creator['name'], picture=format_tmdb_image(
                creator['profile_path'], 'w300'), job='Creator')
    media.genres.set([Genre.objects.get_or_create(genre_id=genre_data['id'])[0] for genre_data in media_data['genres']])
    for cast in media_data['credits']['cast']:
        media.cast.create(cast_id=cast['id'], name=cast['name'], picture=format_tmdb_image(cast['profile_path'],
                                                                                           'w300'), character=cast['character'])
    for crew in media_data['credits']['crew']:
        media.crew.create(crew_id=crew['id'], name=crew['name'], picture=format_tmdb_image(crew['profile_path'],
                                                                                           'w300'), job=crew['job'])
    saved_backdrops = set(media.backdrops_url.values_list('url', flat=True))
    new_backdrops = dict.fromkeys(format_tmdb_image(backdrop_data['file_path'], 'original')
                                  for backdrop_data in image_data['backdrops'])
    media.backdrops_url.bulk_create([BackdropUrl(media=media, url=url) for url in new_backdrops
                                     if url not in saved_backdrops])


def create_media(type, media_data, image_data):
    media = Media.objects.create(tmdb_id=media_data['id'], type=type, **get_media_fields(type, media_data))
    set_media_relations(media, media_data, image_data)
    return media


def get_media_lifetime(media):
    if not is_released(media.release_date):
        return LIFETIME_MOVING
    if media.type == 'series' and media.in_production:
        return LIFETIME_MOVING
    if is_recent(media.release_date):
        return LIFETIME_RECENT
    return LIFETIME_STABLE


def refresh_media(media, lang):
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type=media.type)):
        tmdb = TMDBService(lang)
        media_data = tmdb.get_media(media.type, media.tmdb_id)
        image_data = tmdb.get_images_media(media.type, media.tmdb_id)
        fields = get_media_fields(media.type, media_data)
        if media.backdrop_custom:
            del fields['backdrop_url']
        with transaction.atomic():
            for field, value in fields.items():
                setattr(media, field, value)
            media.fetched_at = timezone.now()
            media.save()
            set_media_relations(media, media_data, image_data)
            media.languages.exclude(lang=lang).delete()
            media.languages.update_or_create(lang=lang, defaults={
                'title': media_data['title'],
                'summary': media_data['overview'],
            })


def fetch_new_media(media_id, type, language):
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type=type)):
        tmdb = TMDBService(language)
        media_data = tmdb.get_media(type, media_id)
        image_data = tmdb.get_images_media(type, media_id)
        try:
            with transaction.atomic():
                media = create_media(type, media_data, image_data)
        except IntegrityError:
            media = Media.objects.get(tmdb_id=media_data['id'], type=type)
    get_or_fetch_media_lang(media, language, media_data)
    return media


def get_or_fetch_media(request, media_id, type: Literal['movies', 'series']):
    language = get_language_from_request(request)

    try:
        media = Media.objects.get(tmdb_id=media_id, type=type)
        if is_outdated(media, get_media_lifetime(media)):
            with keep_saved_data(f'{type} {media_id}'):
                refresh_media(media, language)
    except (Media.DoesNotExist, ValueError):
        return fetch_new_media(media_id, type, language)
    get_or_fetch_media_lang(media, language)
    return media


def get_media_collection(request, media):
    res = {'id': None, 'name': None, 'parts': []}
    if media.type != 'movies':
        return res
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type='collection')):
        tmdb = TMDBService(get_language_from_request(request))
        if media.collection_id is None:
            media.collection_id = get_collection_id(tmdb.get_media(media.type, media.tmdb_id, False))
            media.save(update_fields=['collection_id'])
        if not media.collection_id:
            return res
        collection = tmdb.get_collection(media.collection_id)
        res['id'] = collection['id']
        res['name'] = collection['name']
        res['parts'] = sorted(collection['parts'], key=lambda part: part.get('release_date') or '9999')
    set_custom_backdrops(res['parts'], media.type)
    return res


def fetch_search(type, query, lang, page):
    tmdb = TMDBService(lang)
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type=type)):
        return fetch_tmdb_page(lambda tmdb_page: tmdb.search_medias(type, query=query, page=tmdb_page), page,
                               max_count=TMDB_MAX_COUNT)


def set_custom_backdrops(medias_data, type):
    backdrops = dict(Media.objects.filter(type=type, tmdb_id__in=[m['id'] for m in medias_data])
                     .values_list('tmdb_id', 'backdrop_url'))
    for media_data in medias_data:
        if backdrops.get(media_data['id']):
            media_data['backdrop_url'] = backdrops[media_data['id']]
    return medias_data


def fetch_runtime(movie_id):
    """The runtime of a movie in minutes, 0 when TMDB doesn't know it, None when TMDB didn't answer."""
    try:
        return TMDBService(None).get_media('movies', movie_id, False).get('runtime') or 0
    except (requests.RequestException, ValueError) as exc:
        logger.warning('Runtime of the movie %s not fetched: %s', movie_id, exc)
        return None


def get_runtimes(movie_ids):
    """The TMDB lists don't give the runtimes: they are read from the saved movies, then the cache, then TMDB."""
    runtimes = dict(Media.objects.filter(type='movies', tmdb_id__in=movie_ids, runtime__gt=0).values_list('tmdb_id', 'runtime'))
    keys = {f'runtime:{movie_id}': movie_id for movie_id in movie_ids if movie_id not in runtimes}
    if not keys:
        return runtimes
    try:
        runtimes.update({keys[key]: runtime for key, runtime in cache.get_many(keys).items()})
    except RedisError as exc:
        logger.warning('Runtimes not read from the cache: %s', exc)
    missing = [movie_id for movie_id in keys.values() if movie_id not in runtimes]
    if not missing:
        return runtimes
    with ThreadPoolExecutor(max_workers=8) as executor:
        fetched = dict(zip(missing, executor.map(fetch_runtime, missing)))
    try:
        for movie_id, runtime in fetched.items():
            if runtime is not None:
                lifetime = RUNTIME_LIFETIME if runtime else UNKNOWN_RUNTIME_LIFETIME
                cache.set(f'runtime:{movie_id}', runtime, lifetime.total_seconds())
    except RedisError as exc:
        logger.warning('Runtimes not saved in the cache: %s', exc)
    return {**runtimes, **fetched}


def filter_obscure_movies(medias_data):
    """Without the shorts, clips and empty entries of TMDB: the small feature films are kept, even with few votes."""
    def has_few_votes(movie):
        return movie['vote_count'] <= FEW_VOTES and is_released(movie.get('release_date'))

    def has_images(movie):
        return movie['poster_path'] and (movie.get('backdrop_url') or movie['backdrop_path'])

    runtimes = get_runtimes([movie['id'] for movie in medias_data if has_few_votes(movie) and has_images(movie)])

    def is_feature_film(movie):
        runtime = runtimes.get(movie['id'])
        # TMDB didn't answer: better one short too many than a missing movie
        return has_images(movie) and (runtime is None or runtime >= MIN_RUNTIME)

    return [movie for movie in medias_data if not has_few_votes(movie) or is_feature_film(movie)]
