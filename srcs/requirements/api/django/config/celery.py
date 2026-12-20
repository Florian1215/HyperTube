import os

from celery import Celery
from celery.signals import task_failure, worker_ready


os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

app = Celery('config')
app.config_from_object('django.conf:settings', namespace='CELERY')
app.autodiscover_tasks()


@worker_ready.connect
def reset_interrupted_downloads(**kwargs):
    """A download still in progress at startup was cut off by a worker restart: mark it as failed so it can be requested again."""
    from torrents.models import DownloadMedia, Torrent
    from torrents.tasks import IN_PROGRESS

    error = 'Interrupted by a worker restart'
    interrupted = DownloadMedia.objects.filter(status__in=IN_PROGRESS)
    Torrent.objects.filter(downloaded__in=interrupted).update(status='error', error=error)
    count = interrupted.update(status='error', error=error)
    if count:
        print(f'{count} interrupted download(s) marked as error', flush=True)


@task_failure.connect
def notify_task_bug(sender=None, exception=None, **kwargs):
    """The failures a task expects (its own errors, network, API) are handled where they happen."""
    import requests
    from rest_framework.exceptions import APIException

    from config.notify import notify_bug
    from torrents.tasks import DownloadError, TranscodeError

    if not isinstance(exception, (DownloadError, TranscodeError, requests.RequestException, APIException)):
        notify_bug(f'Task {sender.name}', exception)
