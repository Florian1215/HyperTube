"""Limits the attempts of a visitor (sign in, downloads without an account): each one takes a slot, free again after a while."""
import hashlib
import ipaddress
import time

from django.core.cache import caches
from redis.exceptions import RedisError
from rest_framework.throttling import BaseThrottle


def get_visitor(request):
    """The IP address given by nginx (NUM_PROXIES), or the network of an IPv6 one: a visitor has a whole /64."""
    ident = BaseThrottle().get_ident(request) or ''
    try:
        address = ipaddress.ip_address(ident)
    except ValueError:
        return ident
    if address.version == 4:
        return ident
    if address.ipv4_mapped:
        return str(address.ipv4_mapped)
    return str(ipaddress.ip_network((address, 64), strict=False))


class Limit:
    def __init__(self, name, count, seconds):
        self.name, self.count, self.seconds = name, count, seconds

    def get_slots(self, key):
        # hashed: a username can be too long, or hold characters refused in a cache key
        digest = hashlib.sha256(key.encode()).hexdigest()
        return [f'limit:{self.name}:{digest}:{i}' for i in range(self.count)]

    @staticmethod
    def run(action):
        """Shared by every process of the API; each one counts alone while Redis is down."""
        try:
            return action(caches['default'])
        except RedisError:
            return action(caches['local'])

    def take(self, key):
        """(slot, 0), or (None, seconds to wait) when they are all taken. Atomic: simultaneous requests can't share one."""
        slots, now = self.get_slots(key), time.time()

        def take_slot(cache):
            for slot in slots:
                if cache.add(slot, now, self.seconds):
                    return slot, 0
            oldest = min(cache.get_many(slots).values(), default=now)
            return None, max(1, oldest + self.seconds - now)

        return self.run(take_slot)

    def release(self, slot):
        self.run(lambda cache: cache.delete(slot))

    def reset(self, key):
        self.run(lambda cache: cache.delete_many(self.get_slots(key)))
