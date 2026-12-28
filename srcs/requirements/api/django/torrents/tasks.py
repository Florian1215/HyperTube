import os
import re
import shutil
import time
import uuid
from datetime import timedelta

import requests
from celery import shared_task
from django.http import HttpRequest
from django.utils import timezone
from kombu.exceptions import OperationalError
import libtorrent as lt
from rest_framework.exceptions import APIException, NotFound

from config.cache import is_old, is_released
from config.errors import DOWNLOAD_FAILED, DOWNLOAD_INACTIVE, DOWNLOAD_NOT_STARTED, DOWNLOAD_STALLED, INVALID_TORRENT_FILE, TORRENT_FILE_UNAVAILABLE, TORRENT_NOT_FOUND, \
    TRANSCODE_FAILED, TRANSCODE_SERVER_UNREACHABLE, VIDEO_FILE_NOT_FOUND
from config.exceptions import ServiceUnavailable
from config.notify import notify, redact
from config.settings import DOWNLOAD_RETENTION, STREAM_DIR, TORRENT_DIR, TRANSCODE_URL
from series.models import Episode
from torrents.fetch import fetch_torrents, get_or_fetch_torrent
from torrents.models import DownloadMedia, FileDeletionError, Torrent, TorrentReplacement, TorrentRequest
from torrents.selection import get_best_torrent
from torrents.storage import MIN_FREE_SPACE, ensure_disk_space, get_watched_previous_downloads, make_room, notify_not_enough_space
from users.models import User


def set_status(torrent, stream_id, status, error=None):
    Torrent.objects.filter(id=torrent.id).update(status=status, error=error)
    DownloadMedia.objects.filter(id=stream_id).update(status=status, error=error, active_at=timezone.now())


IN_PROGRESS = ['downloading', 'transcoding']


# a download with no new data in this time is stopped: a torrent without seeders would wait forever
STALL_TIMEOUT = 15 * 60
# a download without any sign of its task: it was lost (worker restarted), or waits behind too many other ones.
# Longer than STALL_TIMEOUT, that also bounds the wait for the transcode server: a running task always ends by itself first
INACTIVE_TIMEOUT = 20 * 60


class DownloadError(Exception):
    """The download itself failed: no video in the torrent, an invalid .torrent, no data received."""


class TorrentFileError(DownloadError):
    """C411 didn't give the .torrent. Its url holds the API key: the error shown to everyone never says it,
    and the detail sent to ntfy has it masked."""
    def __init__(self, exc):
        super().__init__(TORRENT_FILE_UNAVAILABLE)
        self.status_code = exc.response.status_code if exc.response is not None else None
        self.detail = redact(f'{type(exc).__name__}: {exc}')


class TranscodeError(Exception):
    """The transcode server failed or could not be reached: its message is the one shown to the user,
    its detail the whole error sent to ntfy."""
    def __init__(self, message, detail=''):
        super().__init__(message)
        self.detail = detail


def get_transcode_error(response):
    """The error sent by the transcode server: the last line of an ffmpeg output says what went wrong."""
    try:
        error = str(response.json().get('error') or '')
    except ValueError:
        # not JSON: an HTML error page, of Flask or of a proxy, whose text is kept without its tags
        error = re.sub(r'<[^>]+>', ' ', response.text)
    lines = [line.strip() for line in error.splitlines() if line.strip()]
    if not lines:
        return TRANSCODE_FAILED.format(error=f'HTTP {response.status_code}')
    return TRANSCODE_FAILED.format(error=lines[-1][:300])


def get_public_error(exc):
    """The error shown to the users: only our own messages, the other ones can hold a url with an API key."""
    return str(exc) if isinstance(exc, (DownloadError, TranscodeError)) else DOWNLOAD_FAILED


def fetch_torrent_file(url):
    """The content of the .torrent, None when C411 doesn't have it anymore."""
    try:
        response = requests.get(url, timeout=30)
        if response.status_code in UNAVAILABLE_STATUSES:
            return None
        response.raise_for_status()
        return response.content
    except requests.RequestException as exc:
        error = TorrentFileError(exc)
    # raised out of the except: the original error, with the API key, would be in the logs of the worker
    raise error


def remove_source_video(torrent, stream_id, video_path):
    video_path.unlink(missing_ok=True)
    if not torrent.downloaded.filter(status__in=IN_PROGRESS).exclude(id=stream_id).exists():
        shutil.rmtree(TORRENT_DIR / torrent.id, ignore_errors=True)


VIDEO_EXTENSIONS = ('.mkv', '.mp4', '.avi', '.mov', '.webm', '.m4v')


def get_torrent_files(info):
    storage = info.files()
    return [(i, storage.file_path(i), storage.file_size(i)) for i in range(storage.num_files())]


def find_video_file(files, season_number=None, episode_number=None, complete=False):
    videos = [f for f in files if f[1].lower().endswith(VIDEO_EXTENSIONS)]
    season_re = rf'(?<![A-Za-z0-9])(?:S|Saison[ ._]?|Season[ ._]?)0*{season_number}(?!\d)'
    if complete:
        # a pack of the whole series: only the files of the season, found by their name or their folder
        videos = [f for f in videos if re.search(season_re, f[1], re.IGNORECASE)]
    if episode_number is not None:
        patterns = [
            rf'S0*{season_number}(?:[ ._-]?E\d+)*[ ._-]?E0*{episode_number}(?!\d)',
            rf'(?<!\d)0*{season_number}x0*{episode_number}(?!\d)',
            rf'(?<![A-Za-z])(?:E|EP|Episode)[ ._]?0*{episode_number}(?!\d)',
        ]
        for pattern in patterns:
            matches = [f for f in videos if re.search(pattern, f[1].rsplit('/', 1)[-1], re.IGNORECASE)]
            if matches:
                # an imported pack can hold several seasons whose files are only named by their episode
                videos = [f for f in matches if re.search(season_re, f[1], re.IGNORECASE)] or matches
                break
        else:
            videos = []
    if not videos:
        raise DownloadError(VIDEO_FILE_NOT_FOUND)
    return max(videos, key=lambda f: f[2])


# the video ahead of the reader that is asked to the fastest peers, and to several of them when it's late
READ_AHEAD = 32 * 1024 * 1024


def read_video(handle, info, video, path, torrent, stream_id, state):
    """The video, read while it downloads. A stalled download (a missing piece waited for, with no data
    received nor read for STALL_TIMEOUT) sets state['error'] before raising it:
    requests may hide the exception of the body behind its own.
    The next pieces have a deadline: a sequential download alone never asks another peer for a piece held by
    a stuck one before its very end, and the transcode can't start without the first pieces."""
    index, _, size = video
    offset = info.files().file_offset(index)
    piece_length = info.piece_length()
    last_piece = (offset + size - 1) // piece_length
    next_deadline = offset // piece_length
    playlist = STREAM_DIR / stream_id / 'stream.m3u8'
    transcoding = False
    position = 0
    last_update = 0
    last_done = -1
    last_progress = time.monotonic()
    while position < size:
        if time.monotonic() - last_update > 2:
            last_update = time.monotonic()
            status = handle.status()
            if status.total_wanted_done != last_done:
                last_done = status.total_wanted_done
                last_progress = last_update
            elif last_update - last_progress > STALL_TIMEOUT:
                state['error'] = DownloadError(DOWNLOAD_STALLED.format(minutes=STALL_TIMEOUT // 60))
                raise state['error']
            progress = status.progress * 100
            Torrent.objects.filter(id=torrent.id).update(progress=progress)
            DownloadMedia.objects.filter(id=stream_id).update(progress=progress, active_at=timezone.now())
            print(f'Torrent {torrent.id}: {progress:.1f}%', flush=True)
            if not transcoding and position > 0 and playlist.is_file():
                # ffmpeg already writes the stream, while the rest is downloaded
                transcoding = True
                set_status(torrent, stream_id, 'transcoding')
        piece = (offset + position) // piece_length
        while next_deadline <= min(last_piece, piece + READ_AHEAD // piece_length):
            handle.set_piece_deadline(next_deadline, (next_deadline - piece) * 1000)
            next_deadline += 1
        end = min(size, (piece + 1) * piece_length - offset)
        data = b''
        if handle.have_piece(piece) and path.is_file():
            with open(path, 'rb') as f:
                f.seek(position)
                data = f.read(end - position)
        if len(data) < end - position:
            time.sleep(1)
            continue
        yield data
        position = end
        # the transcoder reads at ffmpeg's pace: a slow transcode of a finished download isn't a stall
        last_progress = time.monotonic()
    Torrent.objects.filter(id=torrent.id).update(progress=100)
    DownloadMedia.objects.filter(id=stream_id).update(progress=100)
    set_status(torrent, stream_id, 'transcoding')


# C411 answers 403 'Torrent not available for download' for a removed or moderated torrent, 404/410 when it's gone
UNAVAILABLE_STATUSES = (403, 404, 410)


# an expired torrent is replaced at most this many times in a row: C411 refusing every .torrent isn't an expiry
MAX_REPLACEMENTS = 3


def drop_unavailable_torrent(torrent, stream_id, download_dir, replaced=False):
    """The .torrent can't be downloaded anymore: it's removed so it isn't offered again,
    unless other downloads of the same pack are still kept. Its download is removed too once replaced,
    else it shows TORRENT_NOT_FOUND."""
    print(f'Torrent {torrent.id}: not available on C411 anymore', flush=True)
    if torrent.downloaded.exclude(id=stream_id).exists():
        if replaced:
            delete_download(stream_id)
        else:
            set_status(torrent, stream_id, 'error', TORRENT_NOT_FOUND)
        return
    shutil.rmtree(download_dir, ignore_errors=True)
    try:
        torrent.delete()
    except FileDeletionError as exc:
        print(f'Torrent {torrent.id}: {exc}', flush=True)
        notify('Files not deleted: removed torrent', f'{torrent.title} ({torrent.id})\n{exc}')
        if not replaced:
            set_status(torrent, stream_id, 'error', TORRENT_NOT_FOUND)


def delete_download(stream_id):
    try:
        DownloadMedia.objects.filter(id=stream_id).delete()
    except FileDeletionError as exc:
        print(f'Download {stream_id}: {exc}', flush=True)


def find_replacement(torrent, season_number=None, episode_number=None):
    """The torrent the automatic selection picks once the expired one is gone, from a fresh C411 search."""
    media = torrent.media
    try:
        # the list is searched again: the other torrents found with the expired one may have expired too
        fetch_torrents(media, season_number if media.type == 'series' else None)
    except APIException as exc:
        print(f'Torrent {torrent.id}: search of a replacement, {exc}', flush=True)
    try:
        torrents = get_or_fetch_torrent(HttpRequest(), media.tmdb_id, media.type, season_number, episode_number)
    except APIException as exc:
        print(f'Torrent {torrent.id}: search of a replacement, {exc}', flush=True)
        return None
    return get_best_torrent([t for t in torrents if t.id != torrent.id], media, season_number, episode_number)


def get_download_language(user, media):
    """The preferred audio track: the original version unless the user asks for the French one."""
    return media.original_language if getattr(user, 'preferred_language', 'vo') == 'vo' else 'fr'


def start_download(torrent, lang, user=None, episode_number=None, season_number=None, replacements=0):
    """The download of a stream, started unless it's already running or done: (download, started)."""
    stream_id = torrent.get_stream_id(episode_number, season_number)
    if not DownloadMedia.objects.filter(id=stream_id).exclude(status='error').exists():
        ensure_disk_space(torrent, episode_number)
    job = uuid.uuid4().hex
    download, start = DownloadMedia.objects.get_or_create(
        id=stream_id, defaults={'torrent': torrent, 'language': lang, 'requested_by': user, 'job': job})
    if not start:
        start = DownloadMedia.objects.filter(id=stream_id, status='error').update(
            status='downloading', language=lang, error=None, requested_by=user, job=job, progress=0, visitor_pourcent=0,
            active_at=timezone.now(), waited_at=None, waiting_since=None, launched_at=None) == 1
    if not start:
        return download, False
    try:
        # stream dirs are created by the transcode service on the host: the API user may not own them,
        # the transcode service clears the old files itself before writing new ones
        (STREAM_DIR / stream_id / 'stream.m3u8').unlink(missing_ok=True)
    except PermissionError:
        pass
    try:
        download_and_transcode.delay(torrent.id, lang, episode_number, season_number, replacements, job)
    except OperationalError as exc:
        # Redis is down: nothing will ever run, the next try starts it again
        set_status(torrent, stream_id, 'error', DOWNLOAD_NOT_STARTED)
        raise ServiceUnavailable(DOWNLOAD_NOT_STARTED) from exc
    return download, True


def replace_unavailable_torrent(torrent, stream_id, download_dir, lang, episode_number, season_number, replacements):
    """The .torrent expired on C411 (frequent): the download restarts with another torrent, without an error,
    and the clients following the expired one are sent to the new download."""
    replacement = None
    if replacements < MAX_REPLACEMENTS:
        replacement = find_replacement(torrent, season_number, episode_number)
    if replacement is None:
        drop_unavailable_torrent(torrent, stream_id, download_dir)
        return
    old = DownloadMedia.objects.filter(id=stream_id).first()
    try:
        download, _ = start_download(replacement, lang, old.requested_by if old else None,
                                     episode_number, season_number, replacements + 1)
        if old is not None:
            # who left before the replacement never asks for the new download
            DownloadMedia.objects.filter(id=download.id, waited_at__isnull=True).update(
                asked_at=old.asked_at, waiting_since=old.waiting_since, waited_at=old.waited_at)
    except APIException as exc:
        # not enough disk space: shown like any download error
        raise DownloadError(str(exc)) from exc
    print(f'Torrent {torrent.id}: replaced by {replacement.id}', flush=True)
    # the clients sent to the expired download follow the new one
    TorrentReplacement.objects.filter(download_id=stream_id).update(download=download)
    TorrentReplacement.objects.update_or_create(old_stream_id=stream_id, defaults={
        'old_torrent_id': torrent.id, 'download': download,
        'season_number': season_number, 'episode_number': episode_number,
    })
    drop_unavailable_torrent(torrent, stream_id, download_dir, replaced=True)


@shared_task
def download_and_transcode(torrent_id, lang, episode_number=None, season_number=None, replacements=0, job=None):
    torrent = Torrent.objects.get(id=torrent_id)
    stream_id = torrent.get_stream_id(episode_number, season_number)
    # interrupted while it waited in the queue, maybe started again since: two tasks would write the same files
    if job is not None and not DownloadMedia.objects.filter(id=stream_id, job=job, status__in=IN_PROGRESS).exists():
        print(f'Torrent {torrent.id}: not wanted anymore', flush=True)
        return
    download_dir = TORRENT_DIR / torrent.id
    try:
        # everything created by this worker (dirs, .torrent, libtorrent files) is world-accessible
        os.umask(0)
        download_dir.mkdir(mode=0o777, parents=True, exist_ok=True)
        download_dir.chmod(0o777)
        Torrent.objects.filter(id=torrent.id).update(progress=0)
        set_status(torrent, stream_id, 'downloading')
        # -----------------------------
        # 1. Télécharger le .torrent
        # -----------------------------
        torrent_path = download_dir / 'source.torrent'
        if torrent.is_imported:
            torrent_path.write_bytes(torrent.file)
        else:
            content = fetch_torrent_file(torrent.url)
            if content is None:
                replace_unavailable_torrent(torrent, stream_id, download_dir, lang, episode_number, season_number, replacements)
                return
            torrent_path.write_bytes(content)
        torrent_path.chmod(0o777)

        # -----------------------------
        # 2. Charger le torrent
        # -----------------------------
        session = lt.session()
        session.listen_on(6881, 6891)
        try:
            info = lt.torrent_info(str(torrent_path))
        except RuntimeError as exc:
            raise DownloadError(INVALID_TORRENT_FILE.format(error=exc)) from exc
        files = get_torrent_files(info)
        if torrent.is_complete_pack:
            video = find_video_file(files, season_number, episode_number, complete=True)
        elif torrent.is_season_pack:
            video = find_video_file(files, torrent.season_number, episode_number)
        else:
            video = find_video_file(files)
        handle = session.add_torrent({'ti': info, 'save_path': str(download_dir)})
        # only the video is downloaded, from its beginning, so it can be transcoded while it downloads
        handle.prioritize_files([4 if i == video[0] else 0 for i, _, _ in files])
        handle.set_flags(lt.torrent_flags.sequential_download)

        # -----------------------------
        # 3. Télécharger et transcoder en parallèle
        # -----------------------------
        state = {}
        try:
            res = requests.post(
                f'{TRANSCODE_URL}/transcode',
                params={'preferred_language': lang, 'torrent_id': stream_id},
                data=read_video(handle, info, video, download_dir / video[1], torrent, stream_id, state),
                # it stops reading the video, or never answers once it has it all. The first value is also the time given
                # to send each piece: a slow transcode needs it
                timeout=(STALL_TIMEOUT, STALL_TIMEOUT),
            )
        except Exception as exc:
            if 'error' in state:
                raise state['error'] from exc
            if isinstance(exc, (requests.ConnectionError, requests.Timeout)):
                raise TranscodeError(TRANSCODE_SERVER_UNREACHABLE, str(exc)) from exc
            raise
        if not res.ok:
            raise TranscodeError(get_transcode_error(res), f'HTTP {res.status_code}\n{res.text}')
        session.remove_torrent(handle)
        remove_source_video(torrent, stream_id, download_dir / video[1])
        set_status(torrent, stream_id, 'completed')
        DownloadMedia.objects.filter(id=stream_id).update(size=DownloadMedia(id=stream_id).compute_size())
    except Exception as exc:
        set_status(torrent, stream_id, 'error', get_public_error(exc))
        if torrent.is_imported:
            reopen_requests(torrent, season_number)
        notify_download_error(torrent, stream_id, exc)
        raise


def notify_download_error(torrent, stream_id, exc):
    """Only the failures to fix are sent to ntfy: the ones of the transcode server, and C411 refusing our requests.
    A torrent without seeders or without video isn't a bug, its error is on the downloads page."""
    if isinstance(exc, TranscodeError):
        if str(exc) == TRANSCODE_SERVER_UNREACHABLE:
            # every download fails the same way while it's down: one alert is enough
            notify('Transcode server down', f'{torrent.title} ({stream_id})\n{exc.detail}', throttle_key='transcode:down', priority=5)
        else:
            notify('Transcode error', f'{torrent.title} ({stream_id})\n{exc}\n\n{exc.detail}')
    elif isinstance(exc, TorrentFileError) and exc.status_code in (400, 401):
        notify('C411 error: .torrent download', f'{exc.detail}\n{torrent.title} ({torrent.id})', throttle_key='C411:torrent-download')


def reopen_requests(torrent, season_number):
    """The import failed: its requests go back to the list of the admins, to be given another torrent."""
    requests_made = TorrentRequest.objects.filter(media=torrent.media, available_at__isnull=False)
    if torrent.media.type == 'series':
        requests_made = requests_made.filter(
            season__season_number=torrent.season_number if season_number is None else season_number)
    requests_made.update(available_at=None)


@shared_task
def expire_inactive_downloads():
    """The downloads whose task is lost end with an error, so nobody waits for them forever and they can be started again.
    Also called when a client asks for a download: the worker that runs this task may be the one that is down."""
    limit = timezone.now() - timedelta(seconds=INACTIVE_TIMEOUT)
    inactive = DownloadMedia.objects.filter(status__in=IN_PROGRESS, active_at__lt=limit)
    for download in inactive.select_related('torrent__media').defer('torrent__file'):
        error = DOWNLOAD_INACTIVE.format(minutes=INACTIVE_TIMEOUT // 60)
        if not inactive.filter(id=download.id).update(status='error', error=error):
            continue
        Torrent.objects.filter(id=download.torrent_id).update(status='error', error=error)
        print(f'Download {download.id}: inactive', flush=True)
        if download.torrent.is_imported:
            reopen_requests(download.torrent, download.get_episode_numbers()[0])


@shared_task
def delete_expired_downloads():
    expired = DownloadMedia.objects.filter(last_watched_at__lt=timezone.now() - DOWNLOAD_RETENTION)
    for download in expired:
        try:
            download.delete()
        except FileDeletionError as exc:
            print(f'Download {download.id}: expired, {exc}', flush=True)
            notify('Files not deleted: expired download', f'{download} ({download.id})\n{exc}')
            continue
        print(f'Download {download.id}: expired, deleted', flush=True)


@shared_task
def delete_previous_episode(user_id, episode_id):
    """The user really started this episode: the one before, that they finished, isn't kept."""
    user = User.objects.filter(id=user_id).first()
    episode = Episode.objects.filter(id=episode_id).select_related('serie', 'season').first()
    if user is None or episode is None:
        return
    for download in get_watched_previous_downloads(user, episode):
        download_id = download.id
        try:
            download.delete()
        except FileDeletionError as exc:
            print(f'Download {download_id}: watched, {exc}', flush=True)
            notify('Files not deleted: watched episode', f'{download} ({download_id})\n{exc}')
            continue
        print(f'Download {download_id}: watched and the next episode started, deleted', flush=True)


@shared_task
def free_disk_space():
    """Every night, once the permissions of the files are fixed by the cron of the host: the next download starts right away."""
    if not make_room(MIN_FREE_SPACE):
        notify_not_enough_space('Check of the night', MIN_FREE_SPACE)


def is_usable(torrent):
    """An import that failed doesn't make it available: an admin has to choose another torrent."""
    return not (torrent.is_imported and torrent.status == 'error')


def is_request_available(media, season):
    """A torrent of the movie or of the whole season, or one for each episode already released."""
    try:
        torrents = get_or_fetch_torrent(HttpRequest(), media.tmdb_id, media.type, season.season_number if season else None)
    except NotFound:
        torrents = []
    if any(is_usable(t) for t in torrents):
        return True
    if season is None:
        return False
    # the search above also saved the torrents of the episodes
    found = {t.episode_number for t in Torrent.objects.filter(media=media, season_number=season.season_number) if is_usable(t)}
    released = {e.episode_number for e in season.episodes.all() if is_released(e.release_date)}
    return bool(released) and released <= found


@shared_task
def check_requested_torrents():
    pending = TorrentRequest.objects.filter(available_at__isnull=True)
    targets = {(r.media, r.season) for r in pending.select_related('media', 'season__serie')}
    for media, season in targets:
        # the old ones are left to the admins: the search of their page already found nothing
        if is_old((season or media).release_date):
            continue
        try:
            available = is_request_available(media, season)
        except APIException as exc:
            print(f'Torrent request {season or media}: {exc}', flush=True)
            continue
        if available:
            print(f'Torrent request {season or media}: available', flush=True)
            pending.filter(media=media, season=season).update(available_at=timezone.now())
