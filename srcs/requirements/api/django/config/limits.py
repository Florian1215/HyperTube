import hashlib
import ipaddress
import time

from django.core.cache import caches
from redis.exceptions import RedisError
from rest_framework.throttling import BaseThrottle


def get_visitor(request):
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
        digest = hashlib.sha256(key.encode()).hexdigest()
        return [f'limit:{self.name}:{digest}:{i}' for i in range(self.count)]

    @staticmethod
    def run(action):
        try:
            return action(caches['default'])
        except RedisError:
            return action(caches['local'])

    def take(self, key):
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
