"""Alerts sent to ntfy (https://ntfy.sh) when an external service fails: TMDB, C411 or the transcode server.

Enabled by the NTFY_TOPIC environment variable (NTFY_URL to use another server than ntfy.sh)."""
import hashlib
import logging
import re
import threading

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

# the same alert is sent once in this time: a service down would otherwise send one per request
THROTTLE_SECONDS = 10 * 60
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


def notify(title, message, throttle_key=None, priority=4, tags=('warning',), throttle_seconds=THROTTLE_SECONDS):
    """Sends the alert in the background: the request or the task that failed isn't slowed down.
    The same alert (same throttle_key, or same title and message) is sent once in throttle_seconds."""
    if not settings.NTFY_TOPIC:
        return
    key = throttle_key or hashlib.sha256(f'{title}\n{message}'.encode()).hexdigest()
    if not cache.add(f'ntfy:{key}', True, throttle_seconds):
        return
    payload = {
        'topic': settings.NTFY_TOPIC,
        'title': redact(title),
        'message': shorten(redact(message)),
        'priority': priority,
        'tags': list(tags),
    }
    threading.Thread(target=send, args=(payload,), daemon=True).start()
