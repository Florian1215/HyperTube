"""Letterboxd: its API is closed to personal projects, so the data comes from what each member can share.

- the public RSS feed of a member: their last logs with their TMDB id, read every 15 minutes
- the files exported from their settings: the whole diary, the films watched without a date and the watchlist

A log is never imported next to the same view on HyperTube: both are linked (letterboxd_date), see match_views().
"""
import csv
import io
import re
import time
import unicodedata
import zipfile
from dataclasses import dataclass
from datetime import date, datetime, time as day_time, timedelta, timezone as tz
from difflib import SequenceMatcher
from xml.etree import ElementTree

import requests
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, ValidationError

from config.errors import LETTERBOXD_FILE_INVALID, LETTERBOXD_FILE_TOO_LARGE, LETTERBOXD_USER_NOT_FOUND, MEDIA_NOT_FOUND
from config.exceptions import ServiceUnavailable, external_service
from medias.fetch import fetch_new_media
from medias.models import Media
from medias.services.tmdb import TMDBService
from users.models import LetterboxdAccount, LetterboxdFilm, UserHistory, UserWatchlist

# a film is often logged some days after it was watched, or with the date of the next day after midnight
SAME_VIEW_DAYS = 3
# a movie being watched right now is not completed by its log: the player would create a second view
WATCHING_NOW = timedelta(hours=6)

MAX_FILE_MB = 10
MAX_CSV_SIZE = 50 * 1024 * 1024
FILES = ('diary', 'watched', 'watchlist')
# the export also has the logs deleted by the member, in files of the same name
IGNORED_DIRS = {'deleted', 'orphaned', '__macosx'}

NAMESPACES = {'letterboxd': 'https://letterboxd.com', 'tmdb': 'https://themoviedb.org'}
MATCH_LIFETIME = 30 * 24 * 3600


@dataclass
class Log:
    date: date
    rewatch: bool = False
    id: str = ''


# ------------------------------------------------------ RSS FEED ------------------------------------------------------
def fetch_feed(username):
    """The last logs of a member: [(tmdb_id, Log)]. The films only, their feed also has their lists."""
    with external_service('Letterboxd', LETTERBOXD_USER_NOT_FOUND):
        response = requests.get(f'{settings.LETTERBOXD_URL}/{username}/rss/', timeout=15)
        response.raise_for_status()
        try:
            root = ElementTree.fromstring(response.content)
        except ElementTree.ParseError as exc:
            raise ValueError('invalid feed') from exc
        logs = []
        for item in root.iter('item'):
            tmdb_id = item.findtext('tmdb:movieId', namespaces=NAMESPACES)
            watched_date = item.findtext('letterboxd:watchedDate', namespaces=NAMESPACES)
            if not tmdb_id or not watched_date:
                continue
            rewatch = item.findtext('letterboxd:rewatch', namespaces=NAMESPACES) == 'Yes'
            # letterboxd-watch-1 becomes letterboxd-review-1 when a review is added to the log
            log_id = item.findtext('guid', default='').rsplit('-', 1)[-1]
            logs.append((int(tmdb_id), Log(date.fromisoformat(watched_date), rewatch, log_id)))
    return logs


def is_being_watched(user, tmdb_id):
    return UserHistory.objects.filter(user=user, media__tmdb_id=tmdb_id, media__type='movies', complete=False, progress__gt=0,
                                      updated_at__gte=timezone.now() - WATCHING_NOW).exists()


def sync_feed(account, language='en'):
    films = {}
    feed = fetch_feed(account.username)
    for tmdb_id, log in feed:
        films.setdefault(tmdb_id, []).append(log)
    seen, waiting = set(account.seen_ids), set()
    for tmdb_id, logs in films.items():
        known = {log.id for log in logs} & seen
        linked = set(UserHistory.objects.filter(user=account.user, letterboxd_id__in=known).values_list('letterboxd_id', flat=True))
        # seen but not linked anymore: deleted on HyperTube
        logs = [log for log in logs if log.id not in seen or log.id in linked]
        if not logs:
            continue
        if is_being_watched(account.user, tmdb_id):
            waiting.update(log.id for log in logs if log.id not in seen)
            continue
        try:
            media = get_media(tmdb_id, language)
            import_logs(account.user, media, logs)
            if any(log.id not in seen for log in logs):
                # Letterboxd removes a film from the watchlist when it's logged
                save_film(account, media, watched=True, in_watchlist=False)
        except APIException:
            # tried again at the next sync
            waiting.update(log.id for log in logs if log.id not in seen)
    account.seen_ids = [log.id for _, log in feed if log.id not in waiting]
    account.synced_at = timezone.now()
    account.save(update_fields=['seen_ids', 'synced_at', 'updated_at'])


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
    """[{name, year, logs, watched, watchlist}], one per film, and the names of the files that were sent.
    The dates are strings: it's sent to the worker."""
    films = {}

    def get_film(row):
        key = ((row['Name'] or '').strip(), (row['Year'] or '').strip())
        return films.setdefault(key, {'name': key[0], 'year': key[1], 'logs': [], 'watched': None, 'watchlist': None})

    contents = read_files(files)
    if 'diary' in contents:
        for row in read_csv(contents['diary'], ('Name', 'Year', 'Watched Date', 'Rewatch')):
            if watched_date := parse_date(row['Watched Date']):
                get_film(row)['logs'].append({'date': watched_date, 'rewatch': row['Rewatch'] == 'Yes'})
    for name in ('watched', 'watchlist'):
        if name in contents:
            for row in read_csv(contents[name], ('Date', 'Name', 'Year')):
                get_film(row)[name] = parse_date(row['Date']) or date.today().isoformat()
    return [film for film in films.values() if film['name']], sorted(contents)


def normalize(title):
    title = unicodedata.normalize('NFKD', title.casefold()).replace('&', 'and')
    # some titles only have symbols
    return re.sub(r'[\W_]+', '', ''.join(char for char in title if not unicodedata.combining(char))) or title


def choose_movie(results, name, year):
    """The TMDB movie of a Letterboxd film: its title and year come from TMDB, but both can have changed since."""
    name = normalize(name)
    year = int(year) if year.isdigit() else None
    best = None
    for index, result in enumerate(results):
        titles = {normalize(result.get(field) or '') for field in ('title', 'original_title')}
        result_year = (result.get('release_date') or '')[:4]
        gap = abs(int(result_year) - year) if year and result_year else 0 if not year else 1
        ratio = 1 if name in titles else max(SequenceMatcher(None, name, title).ratio() for title in titles)
        if gap > 1 or ratio < 1 and (ratio < 0.85 or gap):
            continue
        score = (ratio == 1, -gap, ratio, -index)
        if best is None or score > best[0]:
            best = (score, result['id'])
    return best and best[1]


def find_tmdb_id(name, year):
    key = f'letterboxd:{normalize(name)}:{year}'.encode('ascii', 'backslashreplace').decode()[:200]
    if tmdb_id := cache.get(key):
        return tmdb_id
    # the titles of Letterboxd are the English ones
    tmdb = TMDBService('en')
    with external_service('TMDB', MEDIA_NOT_FOUND.format(type='movies')):
        # the year of TMDB's search is a strict filter: without it when nothing matches
        tmdb_id = choose_movie(tmdb.search_movie_by_year(name, year), name, year)
        if tmdb_id is None and year:
            tmdb_id = choose_movie(tmdb.search_movie_by_year(name, None), name, year)
    if tmdb_id is None:
        raise NotFound(MEDIA_NOT_FOUND.format(type='movies'))
    cache.set(key, tmdb_id, MATCH_LIFETIME)
    return tmdb_id


def get_media(tmdb_id, language):
    """The saved media as it is: an import of thousands of films must not refresh all of them."""
    return Media.objects.filter(tmdb_id=tmdb_id, type='movies').first() or fetch_new_media(tmdb_id, 'movies', language)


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


def import_film(account, film, language):
    user = account.user
    media = with_retries(get_media, with_retries(find_tmdb_id, film['name'], film['year']), language)
    logs = [Log(date.fromisoformat(log['date']), log['rewatch']) for log in film['logs']]
    if logs:
        import_logs(user, media, logs, whole_diary=True)
    elif film['watched']:
        import_undated(user, media, date.fromisoformat(film['watched']))
    if film['watchlist']:
        import_watchlist(user, media, date.fromisoformat(film['watchlist']))
    known = {'watched': bool(film['logs'] or film['watched']), 'in_watchlist': bool(film['watchlist'])}
    save_film(account, media, **{field: True for field, value in known.items() if value})
    return media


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


def set_rewatches(user, media):
    """An older view was imported: the next ones are rewatches."""
    views = UserHistory.objects.filter(user=user, media=media, complete=True)
    first = views.filter(watched_at__isnull=True).first() or views.order_by('watched_at').first()
    if first:
        views.exclude(id=first.id).update(rewatch=True)


def import_watchlist(user, media, added):
    # watched since it was added: removed from the watchlist of HyperTube, but not from the one of Letterboxd
    if UserHistory.objects.filter(user=user, media=media, complete=True, updated_at__date__gte=added).exists():
        return
    _, created = UserWatchlist.objects.get_or_create(user=user, media=media)
    if created:
        UserWatchlist.objects.filter(user=user, media=media).update(created_at=noon(added))


# ----------------------------------------------------- DIFFERENCES ----------------------------------------------------
def finish_import(account, files, watchlist):
    """watchlist: the ids of the medias of the imported one. The other films were removed from it on Letterboxd."""
    now = timezone.now()
    if {'diary', 'watched'} <= set(files):
        account.watched_known_at = now
    if 'watchlist' in files:
        account.films.filter(in_watchlist=True).exclude(media__in=watchlist).update(in_watchlist=False)
        account.watchlist_known_at = now
    LetterboxdAccount.objects.filter(id=account.id).update(watched_known_at=account.watched_known_at,
                                                           watchlist_known_at=account.watchlist_known_at)


def get_differences(account):
    """The movies of HyperTube missing on Letterboxd: (the views to log, the medias to add to the watchlist)."""
    films = {film.media_id: film for film in account.films.all()}
    views = UserHistory.objects.filter(user=account.user, media__type='movies', complete=True, letterboxd_date__isnull=True)
    if account.watched_known_at is None:
        # only the new logs are known, from the feed
        views = views.filter(watched_at__gte=account.created_at)
    to_log = {}
    for view in views.select_related('media').prefetch_related('media__languages').order_by('-updated_at'):
        film = films.get(view.media_id)
        if film and (film.watched and view.watched_at is None or film.log_done_at and view.updated_at <= film.log_done_at):
            continue
        to_log.setdefault(view.media_id, view)
    to_watchlist = []
    if account.watchlist_known_at:
        items = UserWatchlist.objects.filter(user=account.user, media__type='movies').order_by('-created_at')
        in_watchlist = {media_id for media_id, film in films.items() if film.in_watchlist}
        to_watchlist = [item.media for item in items.select_related('media').prefetch_related('media__languages')
                        if item.media_id not in in_watchlist]
    return list(to_log.values()), to_watchlist
