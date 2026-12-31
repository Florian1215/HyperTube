from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from config.limits import Limit
from config.settings import CELERY_WORKER_CONCURRENCY
from torrents.models import IN_PROGRESS, DownloadMedia, DownloadSettings, PreviewViewer

PREVIEW_SHARE = 0.03
MIN_PREVIEW_SIZE = 20 * 1024 * 1024
PREVIEW_LIFETIME = timedelta(minutes=15)
OPENED_MEMORY = 24 * 60 * 60
MAX_PREVIEWS_PER_USER = 3
SWEEP_DELAY = timedelta(minutes=1)
MAX_OTHER_DOWNLOADS = 3
MAX_BUSY_WORKERS = CELERY_WORKER_CONCURRENCY - 2
TV_AGENTS = ('okhttp', 'web0s')


def is_tv(request):
    agent = request.headers.get('User-Agent', '').lower()
    return any(name in agent for name in TV_AGENTS)


def has_free_worker():
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS).count() < MAX_BUSY_WORKERS


def is_automatic_download_allowed():
    if DownloadSettings.objects.filter(automatic_download=False).exists():
        return False
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS, is_preview=False).count() <= MAX_OTHER_DOWNLOADS


def get_opened_key(viewer):
    return f'preview:opened:{viewer}'


def was_opened(viewer):
    return Limit.run(lambda cache: cache.get(get_opened_key(viewer), False))


def remember_opened(viewer):
    Limit.run(lambda cache: cache.set(get_opened_key(viewer), True, OPENED_MEMORY))


def has_preview_left(user, stream_id):
    others = DownloadMedia.objects.filter(
        is_preview=True, status__in=IN_PROGRESS, viewers__user=user, viewers__opened_at__gte=timezone.now() - PREVIEW_LIFETIME
    ).exclude(id=stream_id)
    return others.distinct().count() < MAX_PREVIEWS_PER_USER


def get_preview_size(size):
    return min(size, max(MIN_PREVIEW_SIZE, int(size * PREVIEW_SHARE)))


def is_preview(stream_id):
    return DownloadMedia.objects.filter(id=stream_id, is_preview=True).exists()


def add_viewer(download, viewer):
    viewer.download = download
    viewer.save()


def get_download(stream_id):
    return DownloadMedia.objects.filter(id=stream_id).exclude(is_preview=True, status='error', error=None)


def join_preview(stream_id, viewer):
    with transaction.atomic():
        download = get_download(stream_id).select_for_update().first()
        if download is not None and download.is_preview:
            add_viewer(download, viewer)
    return download


def unlock_preview(stream_id, user):
    unlocked = DownloadMedia.objects.filter(id=stream_id, is_preview=True).exclude(status='error').update(
        is_preview=False, requested_by=user, created_at=timezone.now()) == 1
    if unlocked:
        PreviewViewer.objects.filter(download_id=stream_id).delete()
    return unlocked


def get_expired_previews():
    return DownloadMedia.objects.filter(is_preview=True).exclude(viewers__opened_at__gte=timezone.now() - PREVIEW_LIFETIME)


def stop_unwanted_preview(stream_id, job, downloaded=False):
    is_kept = downloaded or is_automatic_download_allowed()
    previews = get_expired_previews() if is_kept else DownloadMedia.objects.filter(is_preview=True)
    return previews.filter(id=stream_id, job=job, status__in=IN_PROGRESS).update(
        status='error', error=None, active_at=timezone.now()) == 1


def get_stopped_previews():
    return get_expired_previews().exclude(status__in=IN_PROGRESS).filter(active_at__lt=timezone.now() - SWEEP_DELAY)
