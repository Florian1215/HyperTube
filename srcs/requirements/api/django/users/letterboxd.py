"""Letterboxd: its API is closed to personal projects, so the data comes from what each member can share.

- the public RSS feed of a member: their last logs with their TMDB id, read every 15 minutes
- their public watchlist, read at the same time but only when a film of HyperTube is missing there: it isn't in the feed
- the files exported from their settings: the whole diary, the films watched without a date, the watchlist, the likes, the reviews and the ratings

A log is never imported next to the same view on HyperTube: both are linked (letterboxd_date), see match_views().
The reviews become comments, see import_reviews().
"""
import csv
import html
import io
import logging
import re
import time
import unicodedata
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, datetime, time as day_time, timedelta, timezone as tz
from difflib import SequenceMatcher
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree

import requests
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Count, Max
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, ValidationError

from comments.models import Comment
from config.cache import is_released
from config.errors import LETTERBOXD_FILE_INVALID, LETTERBOXD_FILE_TOO_LARGE, LETTERBOXD_USER_NOT_FOUND, MEDIA_NOT_FOUND
from config.exceptions import ServiceUnavailable, external_service
from config.tmdb_media import format_tmdb_image
from medias.fetch import fetch_new_media, get_or_fetch_media_lang
from medias.models import Media
from medias.progress import get_serie_progress
from medias.services.tmdb import TMDBService
from series.fetch import get_or_fetch_season_in
from users.letterboxd_links import find_linked_medias
from users.models import LetterboxdAccount, LetterboxdFilm, LetterboxdMatch, UserHistory, UserLike, UserRating, UserWatchlist

logger = logging.getLogger(__name__)

# a film is often logged some days after it was watched, or with the date of the next day after midnight
SAME_VIEW_DAYS = 3
# a movie being watched right now is not completed by its log: the player would create a second view
WATCHING_NOW = timedelta(hours=6)

MAX_FILE_MB = 10
MAX_CSV_SIZE = 50 * 1024 * 1024
FILES = ('diary', 'watched', 'watchlist', 'reviews', 'ratings')
# the export also has the logs deleted by the member, and their lists, in files that can have the same name
IGNORED_DIRS = {'deleted', 'orphaned', 'lists', '__macosx'}
# the only tags of the reviews: '<3' is not one
REVIEW_TAG = re.compile(r'<(/?)(p|br|blockquote|b|strong|i|em|a|img)\b[^>]*>', re.IGNORECASE)

NAMESPACES = {'letterboxd': 'https://letterboxd.com', 'tmdb': 'https://themoviedb.org'}
# the films of a page of the watchlist: 'Fight Club (1999)'
WATCHLIST_FILM = re.compile(r'data-item-name="([^"]+) \((\d{4})\)"')
MATCH_LIFETIME = 30 * 24 * 3600
# the next page of the watchlist to read
WATCHLIST_PAGE_LIFETIME = 24 * 3600
# one request for each
MAX_TITLES_READ = 3
# with the same title, the year alone can be this wrong
MAX_YEAR_GAP = 5
# between two movies with the same title, the one of the exact year is chosen unless the other one has this many times more votes
EXACT_YEAR_WEIGHT = 10
SUGGESTIONS_LIFETIME = 24 * 3600
MAX_SUGGESTIONS = 8
# TMDB refuses too many requests at the same time
SUGGESTIONS_THREADS = 5


@dataclass
class Review:
    # the day of the log, or the one of the review when the film was reviewed without a log
    date: date
    text: str
    published_at: datetime
    id: str = ''


@dataclass
class Log:
    # None: a review without a log
    date: date | None
    rewatch: bool = False
    id: str = ''
    type: str = 'movies'
    liked: bool = False
    review: Review | None = None
    # in half stars
    rating: int | None = None


# ------------------------------------------------------ RSS FEED ------------------------------------------------------
def read_review(content):
    """The text of a review, without its HTML."""
    def replace(match):
        closing, tag = match[1], match[2].lower()
        return '\n' if tag == 'br' else '\n\n' if closing and tag in ('p', 'blockquote') else ''

    text = html.unescape(REVIEW_TAG.sub(replace, content)).replace('\x00', '').replace('\r\n', '\n')
    return re.sub(r'\n{3,}', '\n\n', re.sub(r'[ \t]+\n[ \t]*|\n[ \t]+', lambda match: '\n', text)).strip()


def read_rating(value):
    """'3.5' is 7 half stars. None without a rating."""
    try:
        half_stars = float(value or 0) * 2
    except ValueError:
        return None
    return int(half_stars) if half_stars in range(1, 11) else None


def read_feed_review(item, watched_date, log_id):
    # letterboxd-watch-1: its description only tells when the film was watched
    if '-review-' not in item.findtext('guid', default=''):
        return None
    text = read_review(item.findtext('description', default=''))
    if not text:
        return None
    published_at = parsedate_to_datetime(item.findtext('pubDate')) if item.findtext('pubDate') else timezone.now()
    return Review(watched_date or published_at.date(), text, published_at, log_id)


def fetch_feed(username):
    """The last logs of a member: [(tmdb_id, Log)]. Their feed also has their lists."""
    with external_service('Letterboxd', LETTERBOXD_USER_NOT_FOUND):
        response = requests.get(f'{settings.LETTERBOXD_URL}/{username}/rss/', timeout=15)
        response.raise_for_status()
        try:
            root = ElementTree.fromstring(response.content)
        except ElementTree.ParseError as exc:
            raise ValueError('invalid feed') from exc
        logs = []
        for item in root.iter('item'):
            movie_id = item.findtext('tmdb:movieId', namespaces=NAMESPACES)
            tmdb_id = movie_id or item.findtext('tmdb:tvId', namespaces=NAMESPACES)
            watched_date = item.findtext('letterboxd:watchedDate', namespaces=NAMESPACES)
            if not tmdb_id:
                continue
            watched_date = date.fromisoformat(watched_date) if watched_date else None
            rewatch = item.findtext('letterboxd:rewatch', namespaces=NAMESPACES) == 'Yes'
            # letterboxd-watch-1 becomes letterboxd-review-1 when a review is added to the log
            log_id = item.findtext('guid', default='').rsplit('-', 1)[-1]
            liked = item.findtext('letterboxd:memberLike', namespaces=NAMESPACES) == 'Yes'
            logs.append((int(tmdb_id), Log(watched_date, rewatch, log_id, 'movies' if movie_id else 'series', liked,
                                           read_feed_review(item, watched_date, log_id),
                                           read_rating(item.findtext('letterboxd:memberRating', namespaces=NAMESPACES)))))
    return logs


def is_being_watched(user, tmdb_id):
    return UserHistory.objects.filter(user=user, media__tmdb_id=tmdb_id, media__type='movies', complete=False, progress__gt=0,
                                      updated_at__gte=timezone.now() - WATCHING_NOW).exists()


def get_rating_key(log):
    return f'{log.id}:{log.rating}'


def sync_opinions(account, feed, language):
    """The likes, the reviews and the ratings not seen yet: one removed on HyperTube doesn't come back."""
    seen_likes, seen_reviews, seen_ratings, waiting = set(account.seen_likes), set(account.seen_reviews), set(account.seen_ratings), set()
    # a film has one rating: the one of its last log, the first of the feed
    last_rated = {}
    for tmdb_id, log in feed:
        if log.rating:
            last_rated.setdefault((log.type, tmdb_id), log.id)
    for tmdb_id, log in feed:
        new_like = log.liked and log.id not in seen_likes
        new_review = log.review is not None and log.id not in seen_reviews
        new_rating = log.rating and last_rated[log.type, tmdb_id] == log.id and get_rating_key(log) not in seen_ratings
        if log.review and not new_review:
            # changed on Letterboxd since, and never on HyperTube
            Comment.objects.filter(user=account.user, letterboxd_id=log.id, edited=False).exclude(content=log.review.text).update(
                content=log.review.text)
        if not new_like and not new_review and not new_rating:
            continue
        try:
            media = get_media(log.type, tmdb_id, language)
        except APIException:
            # tried again at the next sync
            waiting.add(log.id)
            continue
        if new_like:
            import_like(account.user, media, timezone.now())
        if new_review:
            import_reviews(account.user, media, [log.review])
        if new_rating:
            import_rating(account.user, media, log.rating)
    account.seen_likes = [log.id for _, log in feed if log.liked and (log.id not in waiting or log.id in seen_likes)]
    account.seen_reviews = [log.id for _, log in feed if log.review and (log.id not in waiting or log.id in seen_reviews)]
    account.seen_ratings = [get_rating_key(log) for _, log in feed
                            if log.rating and (log.id not in waiting or get_rating_key(log) in seen_ratings)]


def sync_feed(account, language='en'):
    films = {}
    feed = fetch_feed(account.username)
    sync_opinions(account, feed, language)
    feed = [(tmdb_id, log) for tmdb_id, log in feed if log.date]
    for tmdb_id, log in feed:
        films.setdefault((log.type, tmdb_id), []).append(log)
    seen, waiting = set(account.seen_ids), set()
    for (type, tmdb_id), logs in films.items():
        known = {log.id for log in logs} & seen
        linked = set(UserHistory.objects.filter(user=account.user, letterboxd_id__in=known).values_list('letterboxd_id', flat=True))
        # seen but not linked anymore: deleted on HyperTube
        logs = [log for log in logs if log.id not in seen or log.id in linked]
        if not logs:
            continue
        if type == 'movies' and is_being_watched(account.user, tmdb_id):
            waiting.update(log.id for log in logs if log.id not in seen)
            continue
        try:
            media = get_media(type, tmdb_id, language)
            if type == 'series':
                import_series(account.user, media, max(log.date for log in logs), language)
            else:
                import_logs(account.user, media, logs)
            if any(log.id not in seen for log in logs):
                # Letterboxd removes a film from the watchlist when it's logged
                save_film(account, media, watched=True, in_watchlist=False)
        except APIException:
            # tried again at the next sync
            waiting.update(log.id for log in logs if log.id not in seen)
    account.seen_ids = [log.id for _, log in feed if log.id not in waiting]
    account.synced_at = timezone.now()
    account.save(update_fields=['seen_ids', 'seen_likes', 'seen_reviews', 'seen_ratings', 'synced_at', 'updated_at'])
    sync_watchlist(account)


def fetch_watchlist_page(username, page):
    """[(name, year)], the last films added first."""
    response = requests.get(f'{settings.LETTERBOXD_URL}/{username}/watchlist/page/{page}/', timeout=15)
    if page > 1 and response.status_code == 404:
        # after the last page
        return []
    response.raise_for_status()
    return [(html.unescape(name), int(year)) for name, year in WATCHLIST_FILM.findall(response.text)]


def is_in_films(media, films):
    """The year can change by one from a site to the other."""
    names = {normalize(name) for name, year in films if media.year.isdigit() and abs(int(media.year) - year) <= 1}
    if not names:
        return False
    if names & {normalize(title) for title in (media.original_title, *(language.title for language in media.languages.all()))}:
        return True
    try:
        # the titles of Letterboxd are in English
        return normalize(get_or_fetch_media_lang(media, 'en').title) in names
    except APIException:
        return False


def sync_watchlist(account):
    """The films added to the watchlist of Letterboxd since the import aren't missing there anymore.
    Letterboxd blocks the programs that read many pages: each sync reads the last films added, then only one of the next pages,
    the following one at the next sync."""
    missing = get_differences(account)[1]
    key = f'letterboxd:watchlist-page:{account.id}'
    for page in (1, cache.get(key, 2)):
        if not missing:
            return
        try:
            films = fetch_watchlist_page(account.username, page)
        except requests.RequestException as exc:
            # private, or blocked for now: tried again at the next sync
            logger.warning('Letterboxd watchlist of %s not read: %s', account.user, exc)
            return
        found = [media for media in missing if is_in_films(media, films)]
        for media in found:
            save_film(account, media, in_watchlist=True)
        missing = [media for media in missing if media not in found]
        if page > 1:
            # after the last page, back to the first ones
            cache.set(key, page + 1 if films else 2, WATCHLIST_PAGE_LIFETIME)
        elif not films:
            return


# ---------------------------------------------------- EXPORTED FILES --------------------------------------------------
def read_csv(content, columns):
    if len(content) > MAX_CSV_SIZE:
        raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
    try:
        reader = csv.DictReader(io.StringIO(content.decode('utf-8-sig')))
        rows = list(reader)
    except (UnicodeDecodeError, csv.Error):
        raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
    if not set(columns) <= set(reader.fieldnames or []):
        raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
    return rows


def get_csv_name(path):
    """'diary' for diary.csv, whatever the folder the export was unzipped then zipped in."""
    *dirs, name = path.lower().split('/')
    name = name.removesuffix('.csv')
    # likes/films.csv, next to the reviews of the other members that they liked. Without its folder when it's sent alone
    if name == 'films' and dirs[-1:] in ([], ['likes']):
        return 'likes' if path.lower().endswith('.csv') and not IGNORED_DIRS & set(dirs) else None
    if dirs[-1:] == ['likes']:
        return None
    return name if path.lower().endswith('.csv') and name in FILES and not IGNORED_DIRS & set(dirs) else None


def read_files(files):
    """The content of the exported files: the .zip, or its .csv files as Safari unzips the downloads."""
    contents = {}
    for file in files:
        if file.size > MAX_FILE_MB * 1024 * 1024:
            raise ValidationError({'detail': LETTERBOXD_FILE_TOO_LARGE.format(max=MAX_FILE_MB)})
        if not file.name.lower().endswith('.zip'):
            if name := get_csv_name(file.name):
                contents[name] = file.read()
            continue
        try:
            with zipfile.ZipFile(file) as archive:
                for info in archive.infolist():
                    if name := get_csv_name(info.filename):
                        with archive.open(info) as content:
                            # the announced size can be wrong: never read more than the limit
                            contents[name] = content.read(MAX_CSV_SIZE + 1)
            if 'watched' in contents:
                # a whole export: without these files, the member has no like, review or rating
                contents.setdefault('likes', None)
                contents.setdefault('reviews', None)
                contents.setdefault('ratings', None)
        except (zipfile.BadZipFile, NotImplementedError, RuntimeError, EOFError, OSError):
            raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
    if not contents:
        raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
    return contents


def parse_date(value):
    try:
        return date.fromisoformat((value or '')[:10]).isoformat()
    except ValueError:
        return None


def parse_export(files):
    """[{name, year, link, logs, watched, watchlist, liked, reviews, rating}], one per film, and the names of the files that were sent.
    The dates are strings: it's sent to the worker."""
    films = {}

    def get_film(row):
        key = ((row['Name'] or '').strip(), (row['Year'] or '').strip())
        film = films.setdefault(key, {'name': key[0], 'year': key[1], 'link': None, 'logs': [], 'watched': None, 'watchlist': None,
                                     'liked': None, 'reviews': [], 'rating': None})
        film['link'] = film['link'] or (row.get('Letterboxd URI') or '').strip() or None
        return film

    contents = read_files(files)
    if 'diary' in contents:
        for row in read_csv(contents['diary'], ('Name', 'Year', 'Watched Date', 'Rewatch')):
            if watched_date := parse_date(row['Watched Date']):
                get_film(row)['logs'].append({'date': watched_date, 'rewatch': row['Rewatch'] == 'Yes'})
    for name in ('watched', 'watchlist'):
        if name in contents:
            for row in read_csv(contents[name], ('Date', 'Name', 'Year')):
                get_film(row)[name] = parse_date(row['Date']) or date.today().isoformat()
    if contents.get('likes'):
        for row in read_csv(contents['likes'], ('Date', 'Name', 'Year')):
            get_film(row)['liked'] = parse_date(row['Date']) or date.today().isoformat()
    if contents.get('ratings'):
        for row in read_csv(contents['ratings'], ('Name', 'Year', 'Rating')):
            get_film(row)['rating'] = read_rating(row['Rating'])
    if contents.get('reviews'):
        for row in read_csv(contents['reviews'], ('Date', 'Name', 'Year', 'Review', 'Watched Date')):
            if text := read_review(row['Review'] or ''):
                published = parse_date(row['Date']) or date.today().isoformat()
                get_film(row)['reviews'].append({'date': parse_date(row['Watched Date']) or published, 'published': published, 'text': text})
    return [film for film in films.values() if film['name']], sorted(contents)


def normalize(title):
    title = unicodedata.normalize('NFKD', title.casefold()).replace('&', 'and')
    # some titles only have symbols
    return re.sub(r'[\W_]+', '', ''.join(char for char in title if not unicodedata.combining(char))) or title


def get_digits(title):
    return re.sub(r'\D', '', title)


def choose_movie(results, name, year, max_gap=1):
    """The TMDB movie of a Letterboxd film: its title and year come from TMDB, but both can have changed since.
    The most voted one when several have the same title: a short film often has the title of a well-known movie.
    A movie without a date is never chosen: it wasn't released, so it can't have been watched."""
    name = normalize(name)
    year = int(year) if year.isdigit() else None
    best = None
    for index, result in enumerate(results):
        if not result.get('release_date'):
            continue
        titles = {normalize(result.get(field) or '') for field in ('title', 'original_title')}
        gap = abs(int(result['release_date'][:4]) - year) if year else 0
        ratio = 1 if name in titles else max(SequenceMatcher(None, name, title).ratio() for title in titles)
        if gap > max_gap or ratio < 1 and (ratio < 0.85 or gap):
            continue
        # nearly the same title, but another episode: "Zootopia" for "Zootopia 3"
        if ratio < 1 and all(get_digits(title) != get_digits(name) for title in titles):
            continue
        votes = ((result.get('vote_count') or 0) + 1) * (1 if gap else EXACT_YEAR_WEIGHT)
        # one year more or less is often the same movie, first shown in a festival
        score = (ratio, -max(gap, 1), votes, result.get('popularity') or 0, -index)
        if best is None or score > best[0]:
            best = (score, result['id'])
    return best and best[1]


def has_title(result, name):
    return normalize(name) in {normalize(result.get(field) or '') for field in ('title', 'original_title')}


def find_other_match(tmdb, name, year):
    """(type, tmdb_id) of what choose_movie doesn't find, from the surest to the least sure."""
    movies = [movie for movie in tmdb.search_movie_by_year(name, year) if movie.get('release_date')]
    # released this year somewhere, even when the main date of TMDB is years later
    same_title = [movie for movie in movies if has_title(movie, name)]
    if same_title:
        return 'movies', max(same_title, key=lambda movie: movie.get('vote_count') or 0)['id']
    # Letterboxd also has some series
    series = [serie for serie in tmdb.search_medias('series', name)['results'] if has_title(serie, name)]
    if serie_id := choose_movie(series, name, year):
        return 'series', serie_id
    # hidden from the searches by default
    adult = [movie for movie in tmdb.search_movie_by_year(name, year, include_adult=True) if has_title(movie, name)]
    if movie_id := choose_movie(adult, name, year):
        return 'movies', movie_id
    # found with the title of another country
    for movie in movies[:MAX_TITLES_READ]:
        if normalize(name) in {normalize(title) for title in tmdb.get_movie_titles(movie['id'])}:
            return 'movies', movie['id']
    # without its subtitle: "Fyre" for "FYRE: The Greatest Party That Never Happened"
    subtitled = [movie for movie in movies if normalize(movie['title'].split(':')[0]) == normalize(name) and movie['release_date'][:4] == year]
    if len(subtitled) == 1:
        return 'movies', subtitled[0]['id']
    same_title = [movie for movie in tmdb.search_movie_by_year(name, None) if has_title(movie, name)]
    if movie_id := choose_movie(same_title, name, year, MAX_YEAR_GAP):
        return 'movies', movie_id
    if serie_id := choose_movie(series, name, year, MAX_YEAR_GAP):
        return 'series', serie_id
    return None


def find_tmdb_id(name, year):
    """(type, tmdb_id)"""
    # v2: the matches chosen without the votes and the dates were wrong
    key = f'letterboxd:match:v2:{normalize(name)}:{year}'.encode('ascii', 'backslashreplace').decode()[:200]
    if match := cache.get(key):
        return tuple(match)
    # the titles of Letterboxd are the English ones
    tmdb = TMDBService('en')
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type='movies')):
        # the year of TMDB's search is a strict filter: without it when nothing matches
        movie_id = choose_movie(tmdb.search_movie_by_year(name, year), name, year)
        if movie_id is None and year:
            movie_id = choose_movie(tmdb.search_movie_by_year(name, None), name, year)
        match = ('movies', movie_id) if movie_id else find_other_match(tmdb, name, year) if year else None
    if match is None:
        raise NotFound(MEDIA_NOT_FOUND.format(type='movies'))
    cache.set(key, match, MATCH_LIFETIME)
    return match


def get_closeness(result, name, year):
    """How much a TMDB result looks like a film, to sort the ones that are not a sure match."""
    titles = [normalize(result.get(field) or '') for field in ('title', 'original_title')]
    result_year = (result.get('release_date') or '')[:4]
    gap = abs(int(result_year) - int(year)) if result_year and year.isdigit() else MAX_YEAR_GAP
    return max(SequenceMatcher(None, normalize(name), title).ratio() for title in titles) - 0.1 * min(gap, MAX_YEAR_GAP)


def search_suggestions(tmdb, name):
    res = {}
    for type in ('movies', 'series'):
        for result in tmdb.search_medias(type, name)['results']:
            res[type, result['id']] = result
    return res


def get_shared_match(film):
    """(type, tmdb_id) chosen the most for this film by the users who had it in their titles not found, the last one when it's a tie."""
    return LetterboxdMatch.objects.filter(film=get_film_key(film)).values_list('type', 'tmdb_id').annotate(
        count=Count('id'), last=Max('updated_at')).order_by('-count', '-last').values_list('type', 'tmdb_id').first()


def fetch_suggestions(name, year, language, match):
    try:
        match = match or find_tmdb_id(name, year)
    except NotFound:
        match = None
    tmdb = TMDBService(language)
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type='movies')):
        # nothing with the whole title: without its subtitle, or what is in brackets
        results = search_suggestions(tmdb, name) or search_suggestions(tmdb, re.split(r'[:(\[]', name)[0].strip() or name)
        if match and match not in results:
            results[match] = tmdb.get_media(*match, get_credits=False)
        keys = sorted(results, key=lambda key: (key == match, get_closeness(results[key], name, year)), reverse=True)
        return [{'id': tmdb_id, 'type': type, 'title': results[type, tmdb_id]['title'], 'year': (results[type, tmdb_id].get('release_date') or '')[:4],
                 'backdrop_url': format_tmdb_image(results[type, tmdb_id].get('backdrop_path'), 'w300')} for type, tmdb_id in keys[:MAX_SUGGESTIONS]]


def get_suggestions(films, language):
    """The medias that can be each film [(name, year)], the closest first. None when TMDB didn't answer."""
    def get(film):
        (name, year), match = film
        key = f'letterboxd:suggestions:{language}:{match}:{normalize(name)}:{year}'.encode('ascii', 'backslashreplace').decode()[:200]
        suggestions = cache.get(key)
        if suggestions is None:
            try:
                suggestions = fetch_suggestions(name, year, language, match)
            except APIException:
                # the user can still search it
                return None
            cache.set(key, suggestions, SUGGESTIONS_LIFETIME)
        return suggestions

    # not in the threads: each one would open its connection to the database
    matches = [(film, get_shared_match({'name': film[0], 'year': film[1]})) for film in films]
    with ThreadPoolExecutor(SUGGESTIONS_THREADS) as executor:
        return list(executor.map(get, matches))


def get_media(type, tmdb_id, language):
    """The saved media as it is: an import of thousands of films must not refresh all of them."""
    return Media.objects.filter(tmdb_id=tmdb_id, type=type).first() or fetch_new_media(tmdb_id, type, language)


def with_retries(function, *args):
    """TMDB refuses the requests for some seconds when there are too many of them."""
    for delay in (2, 10, None):
        try:
            return function(*args)
        except ServiceUnavailable:
            if delay is None:
                raise
            time.sleep(delay)


def save_film(account, media, **fields):
    LetterboxdFilm.objects.update_or_create(account=account, media=media, defaults=fields)


def get_film_key(film):
    return f'{film["name"]} ({film["year"]})' if film['year'] else film['name']


def find_exact_matches(films):
    """{link: (type, tmdb_id)} of the films known for sure from their link: the title of the others is searched."""
    try:
        return with_retries(find_linked_medias, [film.get('link') for film in films])
    except APIException as exc:
        logger.warning('Letterboxd links not read: %s', exc)
        return {}


def get_exact_media(match, language):
    """None when its id was deleted from TMDB since."""
    try:
        media = with_retries(get_media, *match, language)
    except NotFound:
        return None
    if not media.release_date:
        # not released: never imported, as for the titles
        raise NotFound(MEDIA_NOT_FOUND.format(type=match[0]))
    return media


def import_film(account, film, language, exact_match=None):
    """The media of the film, None when the user ignored it."""
    key = get_film_key(film)
    media = None
    if key in account.matches:
        match = account.matches[key]
        if match is None:
            return None
    else:
        media = exact_match and get_exact_media(exact_match, language)
        match = media or get_shared_match(film) or with_retries(find_tmdb_id, film['name'], film['year'])
    media = media or with_retries(get_media, *match, language)
    import_media(account, media, film, language)
    return media


def import_media(account, media, film, language):
    user = account.user
    logs = [Log(date.fromisoformat(log['date']), log['rewatch']) for log in film['logs']]
    if media.type == 'series':
        if logs or film['watched']:
            last = max((log.date for log in logs), default=None)
            import_series(user, media, last, language, date.fromisoformat(film['watched']) if film['watched'] else None)
    elif logs:
        import_logs(user, media, logs, whole_diary=True)
    elif film['watched']:
        import_undated(user, media, date.fromisoformat(film['watched']))
    if film['watchlist']:
        import_watchlist(user, media, date.fromisoformat(film['watchlist']))
    # the films not found by the imports before the likes, the reviews and the ratings don't have them
    if film.get('liked'):
        import_like(user, media, noon(date.fromisoformat(film['liked'])))
    if film.get('reviews'):
        import_reviews(user, media, [Review(date.fromisoformat(review['date']), review['text'], noon(date.fromisoformat(review['published'])))
                                     for review in film['reviews']])
    if film.get('rating'):
        import_rating(user, media, film['rating'])
    known = {'watched': bool(film['logs'] or film['watched']), 'in_watchlist': bool(film['watchlist'])}
    save_film(account, media, **{field: True for field, value in known.items() if value})


def import_chosen_media(account, media, film, status, dates, language):
    """A film not found, with the media, the status ('log', 'watched' or 'watchlist') and the dates chosen by the user."""
    today = timezone.localdate().isoformat()
    dates = [day.isoformat() for day in dates]
    logs = film['logs'] if status == 'log' else []
    chosen = {'name': film['name'], 'year': film['year'], 'logs': [], 'watched': None, 'watchlist': None,
              'liked': film.get('liked'), 'reviews': film.get('reviews'), 'rating': film.get('rating')}
    if status == 'watchlist':
        chosen['watchlist'] = dates[0] if dates else today
    elif dates:
        # the views stay linked to the date of their log, for the next imports
        keep_links = media.type == 'movies' and len(logs) == len(dates)
        chosen['logs'] = logs if keep_links else [{'date': day, 'rewatch': False} for day in dates]
    else:
        chosen['watched'] = film['watched'] or today
    import_media(account, media, chosen, language)
    if media.type == 'movies':
        for log, day in zip(chosen['logs'], dates):
            if log['date'] != day:
                view = noon(date.fromisoformat(day))
                UserHistory.objects.filter(user=account.user, media=media, letterboxd_date=log['date']).update(watched_at=view, updated_at=view)


def read_not_found(account):
    """Only the names were kept by the first imports."""
    films = []
    for film in account.not_found:
        if isinstance(film, str):
            match = re.fullmatch(r'(.*) \((\d{4})\)', film)
            film = {'name': match[1] if match else film, 'year': match[2] if match else '', 'logs': [], 'watched': None, 'watchlist': None}
        films.append(film)
    return films


@transaction.atomic
def remove_not_found(account, key, match, keep=True):
    """match: (type, tmdb_id), used for the imports of everyone, or None to ignore the film, only for this user.
    keep: the choice is kept for the next imports, otherwise the film is searched again."""
    account = LetterboxdAccount.objects.select_for_update().get(id=account.id)
    account.not_found = [film for film in read_not_found(account) if get_film_key(film) != key]
    if keep:
        account.matches[key] = match
    account.save(update_fields=['not_found', 'matches', 'updated_at'])
    if match and len(key) <= LetterboxdMatch._meta.get_field('film').max_length:
        LetterboxdMatch.objects.update_or_create(user=account.user, film=key, defaults={'type': match[0], 'tmdb_id': match[1]})


# -------------------------------------------------------- VIEWS -------------------------------------------------------
def noon(day):
    return datetime.combine(day, day_time(12), tz.utc)


def lock(user):
    """The feed and the files can be imported at the same time: one film at a time."""
    LetterboxdAccount.objects.select_for_update().filter(user=user).first()


def match_views(logs, views, whole_diary=False):
    """The view of HyperTube of each log: [(log, view or None)]. A view is only used once.

    By order of confidence: the view already linked to this log, the one watched around its date, the movie started
    but not finished here around its date, then the one marked as watched without a date (not for a rewatch:
    it can be the first view)."""
    res = {}
    free = list(views)

    def match(is_same, distance=lambda log, view: 0):
        pairs = sorted(((distance(log, view), i, j) for i, log in enumerate(logs) for j, view in enumerate(views)
                        if is_same(log, view)), key=lambda pair: pair)
        for _, i, j in pairs:
            if i not in res and views[j] in free:
                res[i] = views[j]
                free.remove(views[j])

    def gap(log, view):
        return abs(((view.watched_at if view.complete else view.updated_at).date() - log.date).days)

    match(lambda log, view: log.id and view.letterboxd_id == log.id)
    match(lambda log, view: view.letterboxd_date == log.date)
    # linked to another log: it can only be this one with a new date when the diary is complete
    linkable = [view for view in free if whole_diary or view.letterboxd_date is None]
    match(lambda log, view: view in linkable and view.complete and view.watched_at and gap(log, view) <= SAME_VIEW_DAYS, gap)
    match(lambda log, view: view in linkable and not view.complete and view.progress > 0 and gap(log, view) <= SAME_VIEW_DAYS, gap)
    match(lambda log, view: view in linkable and view.complete and not view.watched_at and not log.rewatch,
          lambda log, view: log.date.toordinal())
    return [(log, res.get(i)) for i, log in enumerate(logs)]


def save_view(view, updated_at):
    view.save()
    # the history is sorted by this date, that is the current one after each save
    UserHistory.objects.filter(id=view.id).update(updated_at=updated_at)


@transaction.atomic
def import_logs(user, media, logs, whole_diary=False):
    lock(user)
    # two logs of the same day are the same view
    logs = sorted({log.date: log for log in logs}.values(), key=lambda log: log.date)
    views = list(UserHistory.objects.filter(user=user, media=media).order_by('id'))
    for log, view in match_views(logs, views, whole_diary):
        # the date changed on Letterboxd: only the views created by an import follow it, the player knows better
        moved = view is not None and view.letterboxd_date not in (None, log.date) and view.watched_at == noon(view.letterboxd_date)
        if view is None:
            view = UserHistory(user=user, media=media, watched_at=noon(log.date))
        elif moved or view.complete and view.watched_at is None:
            view.watched_at = noon(log.date)
        elif not view.complete:
            view.watched_at = view.updated_at
        view.complete, view.pourcent = True, 100
        view.rewatch = view.rewatch or log.rewatch
        view.letterboxd_date = log.date
        view.letterboxd_id = log.id or view.letterboxd_id
        save_view(view, view.watched_at)
        UserWatchlist.objects.filter(user=user, media=media, created_at__lte=view.watched_at + timedelta(days=1)).delete()
    set_rewatches(user, media)


@transaction.atomic
def import_undated(user, media, added):
    """A film marked as watched on Letterboxd, without a log: nothing to add when it was already watched here."""
    lock(user)
    if not UserHistory.objects.filter(user=user, media=media, complete=True).exists():
        save_view(UserHistory(user=user, media=media, complete=True, pourcent=100), noon(added))
        set_rewatches(user, media)


def import_series(user, serie, day, language, added=None):
    """Letterboxd logs a series as one film: its episodes released at that time are watched, once whatever the number of logs.
    day: the one of the log, None for a series only marked as watched, on the day added."""
    until = day or added
    episodes = []
    for number in range(1, (serie.number_of_seasons or 0) + 1):
        try:
            season = with_retries(get_or_fetch_season_in, language, serie, number)
        except NotFound:
            continue
        episodes += [episode for episode in season.episodes.all() if is_released(episode.release_date)]
    # all of them when it was seen before its release, in a festival
    episodes = [episode for episode in episodes if episode.release_date <= until.isoformat()] or episodes
    if not episodes:
        raise NotFound(MEDIA_NOT_FOUND.format(type='series'))
    with transaction.atomic():
        lock(user)
        views = UserHistory.objects.filter(user=user, episode__in=episodes)
        watched = set(views.filter(complete=True).values_list('episode_id', flat=True))
        started = {view.episode_id: view for view in views.filter(complete=False)}
        for episode in episodes:
            if episode.id in watched:
                continue
            view = started.get(episode.id) or UserHistory(user=user, media=serie, episode=episode)
            view.complete, view.pourcent, view.watched_at = True, 100, day and noon(day)
            save_view(view, noon(until))
        if get_serie_progress(serie, user)['complete']:
            UserWatchlist.objects.filter(user=user, media=serie, created_at__lte=noon(until) + timedelta(days=1)).delete()


def set_rewatches(user, media):
    """An older view was imported: the next ones are rewatches."""
    views = UserHistory.objects.filter(user=user, media=media, complete=True)
    first = views.filter(watched_at__isnull=True).first() or views.order_by('watched_at').first()
    if first:
        views.exclude(id=first.id).update(rewatch=True)


def import_watchlist(user, media, added):
    # watched since it was added: removed from the watchlist of HyperTube, but not from the one of Letterboxd
    if UserHistory.objects.filter(user=user, media=media, complete=True, updated_at__date__gte=added).exists() and (
            media.type == 'movies' or get_serie_progress(media, user)['complete']):
        return
    _, created = UserWatchlist.objects.get_or_create(user=user, media=media)
    if created:
        UserWatchlist.objects.filter(user=user, media=media).update(created_at=noon(added))


# --------------------------------------------- LIKES, REVIEWS AND RATINGS ---------------------------------------------
def import_like(user, media, liked_at):
    _, created = UserLike.objects.get_or_create(user=user, media=media)
    if created:
        UserLike.objects.filter(user=user, media=media).update(created_at=liked_at)


def import_rating(user, media, half_stars):
    """A rating given on HyperTube is kept."""
    _, created = UserRating.objects.get_or_create(user=user, media=media, defaults={'half_stars': half_stars, 'from_letterboxd': True})
    if not created:
        UserRating.objects.filter(user=user, media=media, from_letterboxd=True).update(half_stars=half_stars, updated_at=timezone.now())


def match_comments(reviews, comments):
    """The comment that each review already is: [comment or None], from the feed, the export or written twice. A comment is only used once."""
    def is_same_log(review, comment):
        # two logs of the same day
        others = review.id and comment.letterboxd_id and review.id != comment.letterboxd_id
        return comment.letterboxd_date == review.date and not others

    res, free = [None] * len(reviews), list(comments)
    for is_same in (lambda review, comment: review.id and comment.letterboxd_id == review.id,
                    lambda review, comment: normalize(comment.content) == normalize(review.text),
                    is_same_log):
        for i, review in enumerate(reviews):
            if res[i] is None and (comment := next((comment for comment in free if is_same(review, comment)), None)):
                res[i] = comment
                free.remove(comment)
    return res


@transaction.atomic
def import_reviews(user, media, reviews):
    """The reviews become comments, never added twice. The text of a comment already there is kept."""
    lock(user)
    comments = Comment.objects.filter(user=user, media=media)
    for review, comment in zip(reviews, match_comments(reviews, comments.order_by('id'))):
        fields = {'letterboxd_date': review.date, 'letterboxd_id': review.id or (comment.letterboxd_id if comment else '')}
        if comment is None:
            comment = Comment.objects.create(user=user, media=media, content=review.text)
            published_at = min(review.published_at, timezone.now())
            fields.update(created_at=published_at, updated_at=published_at)
        # not saved: updated_at would be the current date
        comments.filter(id=comment.id).update(**fields)


@transaction.atomic
def correct_watched(account, watchlist):
    """The titles not found were once imported as watched, even the ones of the watchlist: they go back to it.
    watchlist: {media id: day added} of the films that a complete export only has in the watchlist."""
    lock(account.user)
    for film in account.films.filter(watched=True, media__in=watchlist).select_related('media'):
        media, added = film.media, watchlist[film.media_id]
        views = UserHistory.objects.filter(user=account.user, media=media, complete=True)
        # only an import saves a view without a date at noon: the ones marked as watched on HyperTube are kept
        wrong = [view for view in views.filter(watched_at__isnull=True, letterboxd_date__isnull=True)
                 if view.updated_at == noon(view.updated_at.astimezone(tz.utc).date())]
        if not wrong:
            continue
        UserHistory.objects.filter(id__in=[view.id for view in wrong]).delete()
        for episode_id in {view.episode_id for view in wrong}:
            # watched on HyperTube since: it was the first time
            first = views.filter(episode=episode_id).order_by('watched_at').first()
            if first and first.letterboxd_date is None:
                UserHistory.objects.filter(id=first.id).update(rewatch=False)
        if not views.filter(letterboxd_date__isnull=False).exists():
            account.films.filter(id=film.id).update(watched=False)
        import_watchlist(account.user, media, date.fromisoformat(added))


# ----------------------------------------------------- DIFFERENCES ----------------------------------------------------
def finish_import(account, files, watchlist):
    """watchlist: the ids of the medias of the imported one. The other films were removed from it on Letterboxd."""
    now = timezone.now()
    if {'diary', 'watched'} <= set(files):
        account.watched_known_at = now
    if 'watchlist' in files:
        account.films.filter(in_watchlist=True).exclude(media__in=watchlist).update(in_watchlist=False)
        account.watchlist_known_at = now
    if {'likes', 'reviews', 'ratings'} <= set(files):
        account.opinions_known_at = now
    LetterboxdAccount.objects.filter(id=account.id).update(watched_known_at=account.watched_known_at,
                                                           watchlist_known_at=account.watchlist_known_at,
                                                           opinions_known_at=account.opinions_known_at)


def get_views_to_log(account):
    """The views of HyperTube missing on Letterboxd, the last ones first."""
    films = {film.media_id: film for film in account.films.all()}
    views = UserHistory.objects.filter(user=account.user, media__type='movies', complete=True, letterboxd_date__isnull=True)
    if account.watched_known_at is None:
        # only the new logs are known, from the feed
        views = views.filter(watched_at__gte=account.created_at)
    res = []
    for view in views.select_related('media').prefetch_related('media__languages').order_by('-updated_at'):
        film = films.get(view.media_id)
        if film and (film.watched and view.watched_at is None or film.log_done_at and view.updated_at <= film.log_done_at):
            continue
        res.append(view)
    return res


def get_differences(account):
    """The movies of HyperTube missing on Letterboxd: (the views to log, one per movie, the medias to add to the watchlist)."""
    to_log = {}
    for view in get_views_to_log(account):
        to_log.setdefault(view.media_id, view)
    to_watchlist = []
    if account.watchlist_known_at:
        items = UserWatchlist.objects.filter(user=account.user, media__type='movies').order_by('-created_at')
        in_watchlist = set(account.films.filter(in_watchlist=True).values_list('media_id', flat=True))
        to_watchlist = [item.media for item in items.select_related('media').prefetch_related('media__languages')
                        if item.media_id not in in_watchlist]
    return list(to_log.values()), to_watchlist
