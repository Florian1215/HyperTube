import logging
import shutil
from datetime import timedelta

from django.db import transaction
from django.db.models.functions import Coalesce
from django.utils import timezone

from config.errors import NOT_ENOUGH_DISK_SPACE
from config.exceptions import InsufficientStorage
from config.notify import notify
from config.settings import DATA_DIR
from medias.next_episode import get_ordered_episodes
from medias.progress import get_serie_progress
from torrents.models import DownloadMedia, FileDeletionError
from users.models import UserHistory

logger = logging.getLogger(__name__)

GB = 1024 ** 3
SIZE_FACTOR = 2
FREE_MARGIN = 5 * GB
# always free before a download, whatever its size, and after the check of the night
MIN_FREE_SPACE = 15 * GB
WATCHING_DELAY = timedelta(hours=4)

# the order of the deletions
WATCHED_SERIE, WATCHED_EPISODE, WATCHED_MOVIE, NOT_WATCHED = range(4)


def get_download_size(torrent, episode_number=None):
    size = torrent.size * GB
    if torrent.is_complete_pack and episode_number is not None:
        if torrent.media.number_of_episodes:
            size /= torrent.media.number_of_episodes
    elif torrent.is_season_pack and episode_number is not None:
        season = torrent.media.seasons.filter(season_number=torrent.season_number).first()
        episodes = season.episodes.count() if season else 0
        if episodes:
            size /= episodes
    return size


def get_free_space():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return shutil.disk_usage(DATA_DIR).free


def get_deletion_priority(download):
    """What is deleted first: the watched episodes (the ones of a series watched to its end before the others),
    then the watched movies, then what isn't watched yet or only partially."""
    media = download.torrent.media
    # the day before: a view linked to a Letterboxd log is saved at noon, maybe before the download of the same evening
    since = download.created_at - timedelta(days=1)
    # an older view says nothing about this download: it was started to watch the media again
    views = UserHistory.objects.annotate(seen_at=Coalesce('watched_at', 'updated_at')).filter(media=media, seen_at__gte=since)
    if media.type == 'series':
        season_number, episode_number = download.get_episode_numbers()
        views = views.filter(episode__season__season_number=season_number, episode__episode_number=episode_number)
    watched = views.filter(complete=True)
    if download.requested_by_id is not None:
        watched = watched.filter(user=download.requested_by_id)
    watchers = [view.user for view in watched.select_related('user')]
    if not watchers or views.filter(complete=False, progress__gt=0).exists():
        return NOT_WATCHED
    if media.type != 'series':
        return WATCHED_MOVIE
    if any(get_serie_progress(media, user)['complete'] for user in watchers):
        return WATCHED_SERIE
    return WATCHED_EPISODE


def get_watched_previous_downloads(user, episode):
    """The downloads of the episode before this one, that the user finished and nobody else needs."""
    episodes = [item[2] for item in get_ordered_episodes(episode.serie)]
    index = episodes.index(episode) if episode in episodes else 0
    previous = episodes[index - 1] if index > 0 else None
    if previous is None:
        return []
    view = UserHistory.objects.filter(user=user, episode=previous, complete=True).order_by('-updated_at').first()
    if view is None:
        return []
    numbers = (previous.season.season_number, previous.episode_number)
    # a video loaded since the end of the view: someone else is watching it, or the user again
    downloads = DownloadMedia.objects.filter(
        torrent__media=episode.serie, status='completed', created_at__lt=view.updated_at, last_watched_at__lt=view.updated_at
    ).select_related('torrent__media').defer('torrent__file')
    return [d for d in downloads if d.get_episode_numbers() == numbers and get_deletion_priority(d) != NOT_WATCHED]


def make_room(needed):
    """Deletes downloads until this space is free: False when it's still not enough.
    One whose files can't be deleted (permissions) is kept, and the next ones are tried."""
    if get_free_space() >= needed:
        return True
    downloads = DownloadMedia.objects.filter(
        status='completed', last_watched_at__lt=timezone.now() - WATCHING_DELAY
    ).select_related('torrent__media').defer('torrent__file')
    errors = []
    enough = False
    for download in sorted(downloads, key=lambda d: (get_deletion_priority(d), d.last_watched_at)):
        download_id = download.id
        try:
            # a savepoint: a refused deletion doesn't break the transaction of the caller, if any
            with transaction.atomic():
                download.delete()
        except FileDeletionError as exc:
            logger.error('Download %s: %s', download_id, exc)
            errors.append(f'{download} ({download_id})\n{exc}')
            continue
        logger.warning('Download %s: deleted to make room', download_id)
        if get_free_space() >= needed:
            enough = True
            break
    if errors:
        # a single alert: every download can have the same problem
        notify('Files not deleted: making room', '\n\n'.join(errors), throttle_key='making-room')
    return enough


def ensure_disk_space(torrent, episode_number=None):
    needed = max(MIN_FREE_SPACE, get_download_size(torrent, episode_number) * SIZE_FACTOR + FREE_MARGIN)
    if make_room(needed):
        return
    notify_not_enough_space(f'{torrent.title} ({torrent.id})', needed)
    raise InsufficientStorage(NOT_ENOUGH_DISK_SPACE)


def notify_not_enough_space(reason, needed):
    notify('Not enough disk space', f'{reason}\nneeded {needed / GB:.1f} GB, free {get_free_space() / GB:.1f} GB',
           throttle_key='disk-space', priority=5)
