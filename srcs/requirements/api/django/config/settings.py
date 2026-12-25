from datetime import timedelta
from os import environ

from celery.schedules import crontab
from pathlib import Path
from urllib.parse import urlsplit

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path('/stream/').resolve()
TORRENT_DIR = DATA_DIR / 'torrents'
STREAM_DIR = DATA_DIR / 'streams'


# Quick-start development settings - unsuitable for production
# See https://docs.djangoproject.com/en/6.1/howto/deployment/checklist/
MEDIA_ROOT = BASE_DIR / 'media'
MEDIA_URL = '/api/v1/media/'
SECRET_KEY = environ['SECRET_KEY']
TMDB_API_KEY = environ['TMDB_API_KEY']
TMDB_BASE_URL = 'https://api.themoviedb.org/3'
TMDB_MEDIAS_URL = 'https://image.tmdb.org/t/p'
LETTERBOXD_URL = 'https://letterboxd.com'
WIKIDATA_URL = 'https://query.wikidata.org/sparql'
C411_BASE_URL = 'https://c411.org/api'
C411_API_KEY = environ['C411_API_KEY']
CELERY_BROKER_URL = environ.get('CELERY_BROKER_URL', 'redis://localhost:6379/0')
CELERY_RESULT_BACKEND = environ.get('CELERY_RESULT_BACKEND', 'redis://localhost:6379/1')
# the hours below are the ones of the host, whose cron fixes the permissions of the medias at 2:00
CELERY_TIMEZONE = environ.get('TZ', 'Europe/Paris')
CELERY_BEAT_SCHEDULE = {
    'delete-expired-downloads': {
        'task': 'torrents.tasks.delete_expired_downloads',
        'schedule': crontab(hour=3, minute=0),
    },
    'expire-inactive-downloads': {
        'task': 'torrents.tasks.expire_inactive_downloads',
        'schedule': crontab(minute='*/5'),
    },
    # after the expired ones: nothing else is deleted when they were enough
    'free-disk-space': {
        'task': 'torrents.tasks.free_disk_space',
        'schedule': crontab(hour=3, minute=15),
    },
    'delete-old-sessions': {
        'task': 'users.tasks.delete_old_sessions',
        'schedule': crontab(hour=4, minute=0),
    },
    'check-requested-torrents': {
        'task': 'torrents.tasks.check_requested_torrents',
        'schedule': crontab(hour=5, minute=0),
    },
    'sync-letterboxd-accounts': {
        'task': 'users.tasks.sync_letterboxd_accounts',
        'schedule': crontab(minute='*/15'),
    },
    'rotate-featured-medias': {
        'task': 'medias.tasks.rotate_featured_medias',
        'schedule': crontab(hour=6, minute=0),
    },
}

# shared by the processes of the API and of the worker (database 0 is the Celery broker, 1 its results)
CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': urlsplit(CELERY_BROKER_URL)._replace(path='/2').geturl(),
    },
    'local': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'},
}

DOWNLOAD_RETENTION = timedelta(days=30)
TRANSCODE_PORT = environ.get('TRANSCODE_PORT', 5024)

TRANSCODE_URL = f"http://{environ.get('TRANSCODE_HOST', 'host.docker.internal')}:{TRANSCODE_PORT}"

# alerts for what has to be fixed (config/notify.py): disabled without a topic
NTFY_URL = environ.get('NTFY_URL', 'https://ntfy.sh')
NTFY_TOPIC = environ.get('NTFY_TOPIC', '')
# sent by the monitoring to check the services (config/health.py): disabled without a token
HEALTH_TOKEN = environ.get('HEALTH_TOKEN', '')

DEBUG = environ.get('DEBUG', 'False').lower() == 'true'
APPEND_SLASH = False
PER_PAGE = 18


def env_list(name, default=''):
    return [value.strip() for value in environ.get(name, default).split(',') if value.strip()]


SERVER_URLS = [urlsplit(value) for value in env_list('SERVER_NAME')]
# api: the Next.js server, that asks the API for the link previews of the pages
ALLOWED_HOSTS = ['api', 'localhost', '127.0.0.1', '192.168.1.30', '192.168.1.65', '10.0.2.2', *(url.hostname if url.scheme else url.path for url in SERVER_URLS)]
CSRF_TRUSTED_ORIGINS = [f'{url.scheme}://{url.netloc}' for url in SERVER_URLS if url.scheme]
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
CORS_ALLOWED_ORIGINS = env_list('CORS_ALLOWED_ORIGINS')

AUTH_USER_MODEL = 'users.User'

# Application definition

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'django_filters',
    'corsheaders',
    'rest_framework',
    'rest_framework_simplejwt',
    'celery',
    'redis',
    'comments',
    'medias',
    'people',
    'series',
    'torrents',
    'users',
    'updates',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': environ['POSTGRES_DB'],
        'USER': environ['POSTGRES_USER'],
        'PASSWORD': environ['POSTGRES_PASSWORD'],
        'HOST': environ['POSTGRES_HOST'],
        'PORT': '5432',
    }
}


# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = 'en-us'

TIME_ZONE = 'UTC'

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = 'static/'
STATIC_ROOT = environ.get('STATIC_ROOT', BASE_DIR / 'staticfiles')


# Email
# https://docs.djangoproject.com/en/6.1/topics/email/#topic-email-configuration

MAILERS = {
    'default': {
        'BACKEND': 'django.core.mail.backends.console.EmailBackend',
    },
}

# Logging
# Django only logs to the console when DEBUG is true by default, so 500
# tracebacks are lost in production without this.
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    },
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}

# Rest framework
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'users.authentication.SessionAuthentication',
    ),
    'DEFAULT_FILTER_BACKENDS': [
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ],
    'DEFAULT_PAGINATION_CLASS': 'config.pagination.CustomPagination',
    # nginx: the address it adds at the end of X-Forwarded-For is the one of the visitor (config/limits.py)
    'NUM_PROXIES': 1,
}


SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=15),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=30),
    'ROTATE_REFRESH_TOKENS': True,
    # a token is refused with its session, never for having been renewed (users/authentication.py)
    'BLACKLIST_AFTER_ROTATION': False,
    # the login with a username and a password sets last_login, like the Django admin login
    'UPDATE_LAST_LOGIN': True,
}
