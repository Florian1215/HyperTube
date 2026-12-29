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

THROTTLE_SECONDS = 6 * 60 * 60
MAX_MESSAGE_LENGTH = 3500
SECRET_PARAM_RE = re.compile(r'((?:api_?key|passkey|token|key)=)[^&\s\'"]+', re.IGNORECASE)


def redact(text):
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
    try:
        return caches['default'].add(key, True, seconds)
    except RedisError:
        return caches['local'].add(key, True, seconds)


def notify(title, message, throttle_key=None, priority=4, tags=('warning',), throttle_seconds=THROTTLE_SECONDS):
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
    frames = traceback.extract_tb(exc.__traceback__)
    frame = next((f for f in reversed(frames) if f.filename.startswith(str(settings.BASE_DIR))), frames[-1] if frames else None)
    location = f'{frame.filename}:{frame.lineno} ({frame.name})' if frame else 'unknown location'
    message = (str(exc).splitlines() or [''])[0]
    notify(f'Bug: {type(exc).__name__}', f'{where}\n{message}\n{location}', throttle_key=f'bug:{type(exc).__name__}:{location}')


@receiver(got_request_exception)
def notify_request_bug(sender, request=None, **kwargs):
    exc = sys.exc_info()[1]
    if exc is None or isinstance(exc, UnreadablePostError):
        return
    notify_bug(f'{request.method} {request.path}' if request is not None else 'API', exc)
