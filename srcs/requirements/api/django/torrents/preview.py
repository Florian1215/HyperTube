import os
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from torrents.models import IN_PROGRESS, DownloadMedia, DownloadSettings, PreviewViewer

PREVIEW_SHARE = 0.05
VIEWER_TIMEOUT = timedelta(seconds=150)
LEAVE_DELAY = timedelta(seconds=10)
SWEEP_DELAY = timedelta(minutes=1)
MAX_OTHER_DOWNLOADS = 1
MAX_BUSY_WORKERS = (os.cpu_count() or 1) // 2


def has_free_worker():
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS).count() < MAX_BUSY_WORKERS


def is_automatic_download_allowed():
    if DownloadSettings.objects.filter(automatic_download=False).exists():
        return False
    return DownloadMedia.objects.filter(status__in=IN_PROGRESS, is_preview=False).count() <= MAX_OTHER_DOWNLOADS


def is_preview(stream_id):
    return DownloadMedia.objects.filter(id=stream_id, is_preview=True).exists()


def add_viewer(download, viewer):
    PreviewViewer.objects.update_or_create(id=viewer, defaults={'download': download, 'seen_at': timezone.now()})


def join_preview(stream_id, viewer):
    with transaction.atomic():
        download = DownloadMedia.objects.select_for_update().filter(id=stream_id).first()
        if download is not None and download.is_preview:
            add_viewer(download, viewer)
    return download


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
