import logging

import redis
import requests
from django.conf import settings
from django.db import DatabaseError, connection
from django.utils.crypto import constant_time_compare
from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from config.notify import redact
from medias.services.tmdb import TMDBService
from torrents.services.c411 import C411Client
from torrents.storage import GB, get_free_space

logger = logging.getLogger(__name__)


def check_database():
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')


def check_redis():
    redis.from_url(settings.CELERY_BROKER_URL, socket_connect_timeout=5, socket_timeout=5).ping()


def check_transcode():
    requests.get(f'{settings.TRANSCODE_URL}/health', timeout=5).raise_for_status()


def get_error(name, check):
    try:
        check()
    except requests.HTTPError as exc:
        error = f'HTTP {exc.response.status_code}'
    except (requests.Timeout, redis.TimeoutError):
        error = 'timeout'
    except (requests.ConnectionError, redis.ConnectionError, DatabaseError):
        error = 'unreachable'
    except Exception as exc:
        logger.warning('Health check %s: %s', name, redact(repr(exc)))
        error = 'unexpected response'
    else:
        return None
    logger.warning('Health check %s failed: %s', name, error)
    return error


class HealthApiView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        checks = {'database': get_error('database', check_database), 'redis': get_error('redis', check_redis)}
        failed = any(checks.values())
        return Response(checks, status=status.HTTP_503_SERVICE_UNAVAILABLE if failed else status.HTTP_200_OK)


class ServicesHealthApiView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        token = request.headers.get('X-Health-Token', '')
        if not settings.HEALTH_TOKEN or not constant_time_compare(token, settings.HEALTH_TOKEN):
            raise NotFound()
        return Response({
            'transcode': get_error('transcode', check_transcode),
            'c411': get_error('C411', C411Client.ping),
            'tmdb': get_error('TMDB', TMDBService('en').ping),
            'free_gb': round(get_free_space() / GB, 1),
        })
