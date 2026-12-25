"""The season of an episode in a pack of the whole series, for the TV apps installed before they sent it.
They ask for the torrents of an episode (with its season) right before they start one of them (without it)."""
from django.core.cache import cache
from redis.exceptions import RedisError

from config.limits import get_visitor

LIFETIME = 24 * 60 * 60


def get_key(request, torrent_id, episode_number):
    viewer = f'user-{request.user.id}' if request.user.is_authenticated else get_visitor(request)
    return f'pack-season:{viewer}:{torrent_id}:{episode_number}'


def remember_season(request, torrents, season_number, episode_number):
    keys = [get_key(request, torrent.id, episode_number) for torrent in torrents if torrent.is_complete_pack]
    if not keys:
        return
    try:
        cache.set_many(dict.fromkeys(keys, season_number), LIFETIME)
    except RedisError:
        # only the old apps need it
        pass


def recall_season(request, torrent_id, episode_number):
    try:
        return cache.get(get_key(request, torrent_id, episode_number))
    except RedisError:
        return None
