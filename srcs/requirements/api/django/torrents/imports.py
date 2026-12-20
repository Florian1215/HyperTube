"""The .torrent files uploaded by an admin for the requests that the automatic search can't satisfy."""
import re

import libtorrent as lt
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from config.errors import INVALID_TORRENT_FILE
from torrents.fetch import get_language, get_quality
from torrents.models import Torrent, TorrentRequest
from torrents.storage import GB
from torrents.tasks import VIDEO_EXTENSIONS, DownloadError, find_video_file, get_download_language, get_torrent_files, start_download

SAMPLE_RE = re.compile(r'(?<![A-Za-z])sample(?![A-Za-z])', re.IGNORECASE)


def import_torrent(torrent_request, content):
    """Saves the .torrent, starts the download of what was requested and tells the users it's available."""
    media, episode = torrent_request.media, torrent_request.episode
    try:
        info = lt.torrent_info(lt.bdecode(content))
    except (RuntimeError, TypeError, ValueError) as exc:
        raise ValidationError({'detail': INVALID_TORRENT_FILE.format(error=exc)}) from exc
    files = get_torrent_files(info)
    videos = [f for f in files if f[1].lower().endswith(VIDEO_EXTENSIONS) and not SAMPLE_RE.search(f[1])]
    season_number = episode.season.season_number if episode else None
    # several videos: a pack, where the episode is found by the name of its file
    is_pack = episode is not None and len(videos) > 1
    try:
        find_video_file(files, season_number, episode.episode_number if is_pack else None)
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
            'season_number': season_number,
            'episode_number': None if episode is None or is_pack else episode.episode_number,
        })
    try:
        make_available(torrent, episode)
    except APIException:
        # not started (disk full): the torrent must not be offered to the users
        if not torrent.downloaded.exists():
            torrent.delete()
        raise
    if is_pack:
        make_other_episodes_available(torrent, files, episode)
    return torrent


def make_available(torrent, episode):
    """The download is started for the first user who asked, and everyone who asked has it in "Continue watching"."""
    requests_made = TorrentRequest.objects.filter(media=torrent.media, episode=episode, available_at__isnull=True)
    first = requests_made.select_related('user').order_by('created_at').first()
    user = first.user if first else None
    start_download(torrent, get_download_language(user, torrent.media), user,
                   episode.episode_number if torrent.is_season_pack else None,
                   torrent.season_number if torrent.is_season_pack else None)
    requests_made.update(available_at=timezone.now())


def make_other_episodes_available(torrent, files, imported_episode):
    """The other requested episodes of the season, when they are in the same pack."""
    others = TorrentRequest.objects.filter(
        media=torrent.media, episode__season=imported_episode.season, available_at__isnull=True
    ).select_related('episode__season')
    for episode in {r.episode for r in others}:
        try:
            find_video_file(files, torrent.season_number, episode.episode_number)
            make_available(torrent, episode)
        except (DownloadError, APIException):
            # not in the pack, or no disk space left: it stays in the list
            continue
