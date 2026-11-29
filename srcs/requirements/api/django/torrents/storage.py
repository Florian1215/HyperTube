import logging
import shutil
from datetime import timedelta

from django.utils import timezone

from config.errors import NOT_ENOUGH_DISK_SPACE
from config.exceptions import InsufficientStorage
from config.notify import notify
from config.settings import DATA_DIR
from torrents.models import DownloadMedia, FileDeletionError

logger = logging.getLogger(__name__)

GB = 1024 ** 3
SIZE_FACTOR = 2
FREE_MARGIN = 5 * GB
WATCHING_DELAY = timedelta(hours=4)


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


def ensure_disk_space(torrent, episode_number=None):
    needed = get_download_size(torrent, episode_number) * SIZE_FACTOR + FREE_MARGIN
    if get_free_space() >= needed:
        return
    deletable = DownloadMedia.objects.filter(
        status='completed', last_watched_at__lt=timezone.now() - WATCHING_DELAY
    ).order_by('last_watched_at')
    for download in deletable:
        try:
            download.delete()
        except FileDeletionError as exc:
            logger.error('Download %s: %s', download.id, exc)
            notify('Files not deleted: making room', f'{download} ({download.id})\n{exc}')
            continue
        logger.warning('Download %s: deleted to make room', download.id)
        notify('Download deleted to make room', f'{download} ({download.id})', priority=2, tags=('wastebasket',))
        if get_free_space() >= needed:
            return
    notify('Not enough disk space', f'{torrent.title} ({torrent.id})\n'
           f'needed {needed / GB:.1f} GB, free {get_free_space() / GB:.1f} GB', throttle_key='disk-space', priority=5)
    raise InsufficientStorage(NOT_ENOUGH_DISK_SPACE)
