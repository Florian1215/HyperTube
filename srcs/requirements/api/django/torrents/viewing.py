from datetime import timedelta

from django.core.cache import cache
from redis.exceptions import RedisError

VIEWING_TIMEOUT = timedelta(seconds=60)


def get_viewing_key(stream_id):
    return f'viewing:{stream_id}'


def mark_as_viewed(stream_id):
    try:
        cache.set(get_viewing_key(stream_id), True, VIEWING_TIMEOUT.total_seconds())
    except RedisError:
        pass


def get_viewed_streams(stream_ids):
    keys = {get_viewing_key(stream_id): stream_id for stream_id in stream_ids}
    try:
        return {keys[key] for key in cache.get_many(keys)}
    except RedisError:
        return set()
