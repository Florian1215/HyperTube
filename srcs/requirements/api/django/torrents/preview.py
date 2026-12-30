from datetime import timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from config.limits import Limit
from config.settings import CELERY_TIMEZONE, CELERY_WORKER_CONCURRENCY
from torrents.models import IN_PROGRESS, DownloadMedia, DownloadSettings, PreviewViewer

PREVIEW_SHARE = 0.05
VIEWER_TIMEOUT = timedelta(seconds=150)
LEAVE_DELAY = timedelta(seconds=10)
SWEEP_DELAY = timedelta(minutes=1)
MAX_OTHER_DOWNLOADS = 3
MAX_BUSY_WORKERS = CELERY_WORKER_CONCURRENCY - 2
MAX_MEDIAS_PER_DAY = 3
DAY = 24 * 60 * 60


def has_free_worker():
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS).count() < MAX_BUSY_WORKERS


def is_automatic_download_allowed():
    if DownloadSettings.objects.filter(automatic_download=False).exists():
        return False
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS, is_preview=False).count() <= MAX_OTHER_DOWNLOADS


def replace_viewer(user, viewer):
    key = f'preview:viewer:{user.id}'

    def replace(cache):
        if cache.get(f'preview:replaced:{viewer}'):
            return False, None
        previous = cache.get(key)
        cache.set(key, viewer, DAY)
        if previous in (None, viewer):
            return True, None
        cache.set(f'preview:replaced:{previous}', True, DAY)
        return True, previous

    return Limit.run(replace)


def get_medias_key(user):
    return f'preview:medias:{user.id}:{timezone.localdate(timezone=ZoneInfo(CELERY_TIMEZONE))}'


def has_preview_left(user, media):
    medias = Limit.run(lambda cache: cache.get(get_medias_key(user), []))
    return media.id in medias or len(medias) < MAX_MEDIAS_PER_DAY


def count_preview(user, media):
    def add(cache):
        medias = cache.get(get_medias_key(user), [])
        if media.id not in medias:
            cache.set(get_medias_key(user), [*medias, media.id], DAY)

    Limit.run(add)


def is_preview(stream_id):
    return DownloadMedia.objects.filter(id=stream_id, is_preview=True).exists()


def add_viewer(download, viewer):
    PreviewViewer.objects.update_or_create(id=viewer, defaults={'download': download, 'seen_at': timezone.now()})


def join_preview(stream_id, viewer):
    with transaction.atomic():
        download = DownloadMedia.objects.select_for_update().filter(id=stream_id).exclude(is_preview=True, status='error', error=None).first()
        if download is not None and download.is_preview:
            add_viewer(download, viewer)
    return download


def remove_viewer(viewer):
    PreviewViewer.objects.filter(id=viewer).delete()


def leave_preview(viewer):
    PreviewViewer.objects.filter(id=viewer).update(seen_at=timezone.now() - VIEWER_TIMEOUT + LEAVE_DELAY)


def unlock_preview(stream_id, user):
    unlocked = DownloadMedia.objects.filter(id=stream_id, is_preview=True).exclude(status='error').update(
        is_preview=False, requested_by=user, created_at=timezone.now()) == 1
    if unlocked:
        PreviewViewer.objects.filter(download_id=stream_id).delete()
    return unlocked


def get_abandoned_previews():
    return DownloadMedia.objects.filter(is_preview=True).exclude(viewers__seen_at__gte=timezone.now() - VIEWER_TIMEOUT)


def stop_unwanted_preview(stream_id, job, downloaded=False):
    is_kept = downloaded or is_automatic_download_allowed()
    previews = get_abandoned_previews() if is_kept else DownloadMedia.objects.filter(is_preview=True)
    return previews.filter(id=stream_id, job=job, status__in=IN_PROGRESS).update(
        status='error', error=None, active_at=timezone.now()) == 1


def get_stopped_previews():
    return get_abandoned_previews().exclude(status__in=IN_PROGRESS).filter(active_at__lt=timezone.now() - SWEEP_DELAY)
