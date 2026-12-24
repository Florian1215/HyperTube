"""Temporary: the import of the Serializd account of the admin, to delete once it's done.

To remove it: this file, tests_serializd.py, SerializdSection.tsx in the front, and the lines found by `grep -rni serializd srcs`
(users/urls.py, users/tasks.py and the page of the settings). Nothing is in the database, except the views themselves.

Serializd has no export: its data is read with https://github.com/mhadifilms/serializd-exporter, which writes JSON files.

- episode_logs.json: the episodes watched, one by one, with the date they were logged
- watched.json: the seasons marked as watched, that can have episodes without a log
- diary.json: the views with a chosen date, and the rewatches
- watchlist.json

The ids of the shows and of the seasons are the ones of TMDB. The import can be run again: what is already there is not added twice.
The texts are in French: only the admin sees them."""
import json
import logging
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta, timezone as tz

from celery import shared_task
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.utils.translation import get_language_from_request
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from config.cache import is_released
from config.errors import MEDIA_NOT_FOUND
from config.exceptions import external_service
from medias.progress import get_serie_progress
from medias.services.tmdb import EPISODE_GROUPS, TMDBService
from series.fetch import get_or_fetch_season_in
from users.letterboxd import SAME_VIEW_DAYS, get_media, save_view, with_retries
from users.models import User, UserHistory, UserWatchlist
from users.permissions import IsSiteAdmin

logger = logging.getLogger(__name__)

FILES = ('episode_logs', 'watched', 'diary', 'watchlist')
SAME_VIEW = timedelta(days=SAME_VIEW_DAYS)
# the progress is only in the cache: no table to delete afterwards
STATUS_LIFETIME = 7 * 24 * 3600
# without any series imported for this long, the worker was restarted: the import can be started again
IMPORT_TIMEOUT = timedelta(minutes=10)


@dataclass
class Show:
    name: str = ''
    # {season id: its number}, for the ones that are known without asking TMDB
    seasons: dict = field(default_factory=dict)
    # {(season id, episode number, or None for the whole season): date}
    views: dict = field(default_factory=dict)
    rewatches: dict = field(default_factory=lambda: defaultdict(set))
    seasons_watched: set = field(default_factory=set)
    added: datetime | None = None
    watchlist: datetime | None = None


def parse_date(value):
    try:
        res = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    if len(value) == 10:
        res = datetime.combine(res, time(12))
    return res if res.tzinfo else res.replace(tzinfo=tz.utc)


def read_export(files):
    """{name of the file: its items}. A missing file is not in it, the other files of the export are ignored."""
    res = {}
    for file in files:
        name = file.name.removesuffix('.json')
        if name not in FILES:
            continue
        try:
            res[name] = json.load(file)
        except ValueError:
            raise ValidationError({'detail': f'{file.name} : ce n’est pas un fichier JSON.'})
    if not res:
        raise ValidationError({'detail': f'Aucun fichier de l’export : {", ".join(f"{name}.json" for name in FILES)}.'})
    return res


def parse_export(files):
    """{TMDB id: Show}"""
    shows = defaultdict(Show)

    def get_show(item):
        show = shows[int(item['showId'])]
        show.name = show.name or item.get('showName') or ''
        return show

    def add_view(show, key, day):
        show.views[key] = min(day, show.views.get(key, day))

    for item in files.get('diary', []):
        show = get_show(item)
        show.seasons.update({season['id']: season['seasonNumber'] for season in item.get('showSeasons') or []})
        day = parse_date(item.get('backdate')) or parse_date(item.get('dateAdded'))
        # a review alone is not a view, and the diary entry of a whole show doesn't tell which episodes were watched
        if not day or not item.get('isLog', True) or not item.get('seasonId'):
            continue
        key = (item['seasonId'], item.get('episodeNumber'))
        if item.get('isRewatch'):
            show.rewatches[key].add(day)
        else:
            add_view(show, key, day)
    # the date chosen in the diary is better than the one of the click on the episode
    in_diary = {(show_id, *key) for show_id, show in shows.items() for key in show.views}
    for item in files.get('episode_logs', []):
        show = get_show(item)
        if item.get('seasonNumber') is not None:
            show.seasons[item['seasonId']] = item['seasonNumber']
        day = parse_date((item.get('episodeLog') or {}).get('dateAdded'))
        if day and (int(item['showId']), item['seasonId'], item['episodeNumber']) not in in_diary:
            add_view(show, (item['seasonId'], item['episodeNumber']), day)
    for item in files.get('watched', []):
        show = get_show(item)
        show.seasons_watched.update(item.get('seasonIds') or [])
        show.added = parse_date(item.get('dateAdded'))
    for item in files.get('watchlist', []):
        show = get_show(item)
        day = parse_date(item.get('dateAdded')) or datetime.now(tz.utc)
        show.watchlist = min(day, show.watchlist or day)
    return dict(shows)


def fetch_season_numbers(tmdb_id):
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type='series')):
        return {season['id']: season['season_number'] for season in TMDBService('en').get_media('series', tmdb_id, False)['seasons']}


def import_episode(user, serie, episode, day, rewatches, fallback):
    """The number of views added. day: None when it's unknown, the view is then only sorted at the fallback date."""
    views = list(UserHistory.objects.filter(user=user, media=serie, episode=episode).order_by('id'))
    watched = [view for view in views if view.complete]
    count = 0

    def add(watched_at, rewatch=False):
        updated_at = watched_at or fallback
        # started here at that time, but not finished
        view = next((view for view in views if not view.complete and view.updated_at <= updated_at + SAME_VIEW), None)
        view = view or UserHistory(user=user, media=serie, episode=episode)
        view.complete, view.pourcent, view.watched_at, view.rewatch = True, 100, watched_at, rewatch
        save_view(view, updated_at)
        watched.append(view)

    # already watched here: it's the same view
    if not watched:
        add(day)
        count += 1
    for rewatched_at in sorted(rewatches):
        if not any(view.watched_at and abs(view.watched_at - rewatched_at) <= SAME_VIEW for view in watched):
            add(rewatched_at, True)
            count += 1
    return count


def import_show(user, tmdb_id, show, language):
    """(number of views added, those without a date, the episodes that don't exist on TMDB, added to the watchlist)"""
    serie = with_retries(get_media, 'series', tmdb_id, language)
    season_ids = {season_id for season_id, _ in [*show.views, *show.rewatches]} | show.seasons_watched
    numbers = dict(show.seasons)
    if season_ids - set(numbers):
        numbers.update(with_retries(fetch_season_numbers, tmdb_id))

    added, undated, missing = 0, 0, []
    fallback = show.added or min(show.views.values(), default=None) or datetime.now(tz.utc)
    for season_id in sorted(season_ids, key=lambda id: (numbers.get(id, 0), id)):
        # {episode number, or None for the whole season: ...}
        views = {number: day for (id, number), day in show.views.items() if id == season_id}
        rewatches = {number: days for (id, number), days in show.rewatches.items() if id == season_id}
        try:
            if season_id not in numbers:
                raise NotFound
            season = with_retries(get_or_fetch_season_in, language, serie, numbers[season_id])
        except NotFound:
            missing.append(f'season {numbers.get(season_id, f"with the id {season_id}")}')
            continue
        whole = season_id in show.seasons_watched or None in views or None in rewatches
        episodes = {episode.episode_number: episode for episode in season.episodes.all()}
        missing += [f'S{season.season_number}E{number}' for number in sorted({*views, *rewatches} - {None} - set(episodes))]
        for number, episode in episodes.items():
            if number not in views and number not in rewatches and not (whole and is_released(episode.release_date)):
                continue
            day = views.get(number) or views.get(None)
            count = import_episode(user, serie, episode, day, rewatches.get(number, set()) | rewatches.get(None, set()), fallback)
            added += count
            undated += bool(count and day is None)

    complete = get_serie_progress(serie, user)['complete']
    in_watchlist = False
    if show.watchlist and not complete:
        item, in_watchlist = UserWatchlist.objects.get_or_create(user=user, media=serie)
        if in_watchlist:
            UserWatchlist.objects.filter(id=item.id).update(created_at=show.watchlist)
    return added, undated, missing, in_watchlist


def get_status(user_id):
    status = cache.get(f'serializd:{user_id}') or {'status': 'idle'}
    if status['status'] == 'importing' and status['updated_at'] < timezone.now() - IMPORT_TIMEOUT:
        status['status'] = 'error'
    return status


def set_status(user_id, status, **fields):
    cache.set(f'serializd:{user_id}', {'status': status, 'updated_at': timezone.now(), **fields}, STATUS_LIFETIME)


@shared_task
def import_serializd_export(user_id, files, language):
    user = User.objects.get(id=user_id)
    shows = parse_export(files)
    counts = {'done': 0, 'total': len(shows), 'views': 0, 'watchlist': 0, 'problems': []}
    for tmdb_id, show in shows.items():
        name = show.name or f'TMDB {tmdb_id}'
        if tmdb_id in EPISODE_GROUPS:
            counts['problems'].append(f'{name} : saisons différentes sur HyperTube, à marquer à la main')
        else:
            try:
                # all or nothing for each series
                with transaction.atomic():
                    added, _, missing, in_watchlist = import_show(user, tmdb_id, show, language)
                counts['views'] += added
                counts['watchlist'] += in_watchlist
                if missing:
                    counts['problems'].append(f'{name} : introuvable sur TMDB ({", ".join(missing)})')
            except Exception as exc:
                # whatever it is, the other series are imported
                logger.exception('Serializd series not imported: %s', name)
                counts['problems'].append(f'{name} : non importée ({exc})')
        counts['done'] += 1
        set_status(user_id, 'importing', **counts)
    set_status(user_id, 'done', **counts)


class SerializdImportApiView(APIView):
    permission_classes = [IsSiteAdmin]
    parser_classes = [MultiPartParser]

    def get(self, request):
        return Response(get_status(request.user.id))

    def post(self, request):
        if get_status(request.user.id)['status'] == 'importing':
            raise ValidationError({'detail': 'Un import est déjà en cours.'})
        files = read_export(request.FILES.getlist('file'))
        try:
            total = len(parse_export(files))
        except (AttributeError, KeyError, TypeError, ValueError) as exc:
            raise ValidationError({'detail': f'Format de l’export inattendu : {exc!r}'})
        if not total:
            raise ValidationError({'detail': 'Aucune série dans l’export.'})
        set_status(request.user.id, 'importing', done=0, total=total, views=0, watchlist=0, problems=[])
        import_serializd_export.delay(request.user.id, files, get_language_from_request(request))
        return Response(get_status(request.user.id))
