"""The .torrent files uploaded by an admin for the requests that the automatic search can't satisfy."""
import re

import libtorrent as lt
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from config.cache import is_released
from config.errors import INVALID_TORRENT_FILE, TORRENT_EPISODES_MISSING
from torrents.fetch import get_language, get_quality
from torrents.models import Torrent, TorrentRequest
from torrents.storage import GB
from torrents.tasks import VIDEO_EXTENSIONS, DownloadError, find_video_file, get_download_language, get_torrent_files, start_download

SAMPLE_RE = re.compile(r'(?<![A-Za-z])sample(?![A-Za-z])', re.IGNORECASE)


def check_whole_season(files, season, episodes):
    """Refuses a torrent without all the episodes already released."""
    released = [e.episode_number for e in episodes if is_released(e.release_date)]
    missing = []
    for number in released or [e.episode_number for e in episodes]:
        try:
            find_video_file(files, season.season_number, number)
        except DownloadError:
            missing.append(str(number))
    if missing or not episodes:
        raise DownloadError(TORRENT_EPISODES_MISSING.format(episodes=', '.join(missing) or '-'))


def import_torrent(torrent_request, content):
    """Saves the .torrent, starts the download of what was requested and tells the users it's available.
    A season has to be complete."""
    media, season = torrent_request.media, torrent_request.season
    try:
        info = lt.torrent_info(lt.bdecode(content))
    except (RuntimeError, TypeError, ValueError) as exc:
        raise ValidationError({'detail': INVALID_TORRENT_FILE.format(error=exc)}) from exc
    files = get_torrent_files(info)
    videos = [f for f in files if f[1].lower().endswith(VIDEO_EXTENSIONS) and not SAMPLE_RE.search(f[1])]
    episodes = list(season.episodes.all()) if season else []
    # the episodes are found by the name of their file, except the only video of a season of one episode
    is_pack = season is not None and not (len(videos) == 1 and len(episodes) == 1)
    try:
        if is_pack:
            check_whole_season(files, season, episodes)
        else:
            find_video_file(files)
    except DownloadError as exc:
        raise ValidationError({'detail': str(exc)}) from exc

    title = info.name()
    torrent, _ = Torrent.objects.update_or_create(
        # the same torrent can also be in the results of the automatic search, for this media or another one
        id=f'import-{media.id}-{info.info_hash()}',
        defaults={
            'media': media,
            'title': title,
            'url': '',
            'file': content,
            'size': info.total_size() / GB,
            'seeders': 0,
            'peers': 0,
            'quality': get_quality({'title': title}),
            'language': get_language({'title': title}),
            'published_at': timezone.now(),
            'season_number': season.season_number if season else None,
            'episode_number': episodes[0].episode_number if season and not is_pack else None,
        })
    try:
        download = make_available(torrent, season)
    except APIException:
        # not started (disk full): the torrent must not be offered to the users
        if not torrent.downloaded.exists():
            torrent.delete()
        raise
    return download


def make_available(torrent, season):
    """The download is started for the first user who asked, and everyone who asked has it in "Continue watching".
    Only the next episode they will watch is downloaded: the other ones are when they are played."""
    requests_made = TorrentRequest.objects.filter(media=torrent.media, season=season, available_at__isnull=True)
    first = requests_made.select_related('user', 'season').order_by('created_at').first()
    episode = (first.get_next_episode() or season.episodes.first()) if torrent.is_season_pack else None
    download, _ = start_download(torrent, get_download_language(first.user, torrent.media), first.user,
                                 episode.episode_number if episode else None, torrent.season_number if episode else None)
    requests_made.update(available_at=timezone.now())
    return download
