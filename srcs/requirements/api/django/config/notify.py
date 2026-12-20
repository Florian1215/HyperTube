"""Alerts sent to ntfy (https://ntfy.sh), only for what has to be fixed: a bug (unhandled exception, unexpected answer
of a service), a refused API key, a failing transcode server, files that can't be deleted, a full disk.
What happens without a bug (torrent not found, service down for a moment, no seeders...) is only logged.

Enabled by the NTFY_TOPIC environment variable (NTFY_URL to use another server than ntfy.sh)."""
import hashlib
import logging
import re
import sys
import threading
import traceback

import requests
from django.conf import settings
from django.core.cache import caches
from django.core.signals import got_request_exception
from django.dispatch import receiver
from django.http import UnreadablePostError
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

# the same alert is sent once in this time: a service down would otherwise send one per request
THROTTLE_SECONDS = 6 * 60 * 60
# ntfy keeps 4096 bytes: the end of an ffmpeg output says what went wrong, it's kept
MAX_MESSAGE_LENGTH = 3500
SECRET_PARAM_RE = re.compile(r'((?:api_?key|passkey|token|key)=)[^&\s\'"]+', re.IGNORECASE)


def redact(text):
    """The API keys are in the C411 urls: they must never leave the server."""
    text = SECRET_PARAM_RE.sub(r'\1***', text)
    for secret in (settings.C411_API_KEY, settings.TMDB_API_KEY):
        if secret:
            text = text.replace(secret, '***')
    return text


def shorten(text):
    if len(text) <= MAX_MESSAGE_LENGTH:
        return text
    return f'{text[:500]}\n[...]\n{text[-(MAX_MESSAGE_LENGTH - 500):]}'


def send(payload):
    try:
        requests.post(settings.NTFY_URL, json=payload, timeout=10).raise_for_status()
    except requests.RequestException as exc:
        logger.warning('ntfy notification failed: %s', exc)


def is_first(key, seconds):
    """Shared by every process of the API and of the worker; each one counts alone while Redis is down."""
    try:
        return caches['default'].add(key, True, seconds)
    except RedisError:
        return caches['local'].add(key, True, seconds)


def notify(title, message, throttle_key=None, priority=4, tags=('warning',), throttle_seconds=THROTTLE_SECONDS):
    """Sends the alert in the background: the request or the task that failed isn't slowed down.
    The same alert (same throttle_key, or same title and message) is sent once in throttle_seconds."""
    if not settings.NTFY_TOPIC:
        return
    key = hashlib.sha256((throttle_key or f'{title}\n{message}').encode()).hexdigest()
    if not is_first(f'ntfy:{key}', throttle_seconds):
        return
    payload = {
        'topic': settings.NTFY_TOPIC,
        'title': redact(title),
        'message': shorten(redact(message)),
        'priority': priority,
        'tags': list(tags),
    }
    threading.Thread(target=send, args=(payload,), daemon=True).start()


def notify_bug(where, exc):
    """An exception nobody handled: one alert per line of code that raises it."""
    frames = traceback.extract_tb(exc.__traceback__)
    # the last line of the project's own code, rather than the one of the library it called
    frame = next((f for f in reversed(frames) if f.filename.startswith(str(settings.BASE_DIR))), frames[-1] if frames else None)
    location = f'{frame.filename}:{frame.lineno} ({frame.name})' if frame else 'unknown location'
    # the first line only: the next ones of a database error hold the values of the row
    message = (str(exc).splitlines() or [''])[0]
    notify(f'Bug: {type(exc).__name__}', f'{where}\n{message}\n{location}', throttle_key=f'bug:{type(exc).__name__}:{location}')


@receiver(got_request_exception)
def notify_request_bug(sender, request=None, **kwargs):
    """Sent by Django for the errors 500 only."""
    exc = sys.exc_info()[1]
    # the client closed the connection: not a bug
    if exc is None or isinstance(exc, UnreadablePostError):
        return
    notify_bug(f'{request.method} {request.path}' if request is not None else 'API', exc)
