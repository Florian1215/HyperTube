import re
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from django.utils.translation import get_language_from_request
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from config.errors import LETTERBOXD_DATE_INVALID, LETTERBOXD_FILE_INVALID, LETTERBOXD_IMPORTING, LETTERBOXD_NOT_CONNECTED, \
    LETTERBOXD_USERNAME_INVALID, MEDIA_NOT_FOUND
from medias.models import Media
from users.letterboxd import fetch_feed, get_differences, get_film_key, get_media, get_suggestions, get_views_to_log, import_chosen_media, \
    parse_export, read_not_found, remove_not_found, save_film
from users.models import LetterboxdAccount, UserHistory, UserWatchlist
from users.tasks import import_letterboxd_export, sync_letterboxd_account

# without any film imported for this long, the worker was restarted: the import can be started again
IMPORT_TIMEOUT = timedelta(minutes=10)


class LetterboxdSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    not_found = serializers.SerializerMethodField()
    # the whole account was imported, not just some of its files
    imported = serializers.SerializerMethodField()
    # it was, but before the likes, the reviews and the ratings were read
    opinions_missing = serializers.SerializerMethodField()
    watched_count = serializers.SerializerMethodField()
    series_count = serializers.SerializerMethodField()
    watchlist_count = serializers.SerializerMethodField()

    class Meta:
        model = LetterboxdAccount
        fields = ['username', 'synced_at', 'status', 'done', 'total', 'not_found', 'imported_at', 'imported', 'opinions_missing',
                  'watched_count', 'series_count', 'watchlist_count']

    @staticmethod
    def get_not_found(obj):
        return [{'name': film['name'], 'year': film['year'], 'logs': [log['date'] for log in film['logs']],
                 'watched': film['watched'], 'watchlist': film['watchlist'],
                 'liked': bool(film.get('liked')), 'reviewed': bool(film.get('reviews')), 'rated': bool(film.get('rating'))} for film in read_not_found(obj)]

    @staticmethod
    def get_imported(obj):
        return bool(obj.watched_known_at and obj.watchlist_known_at)

    @staticmethod
    def get_opinions_missing(obj):
        return LetterboxdSerializer.get_imported(obj) and obj.opinions_known_at is None

    @staticmethod
    def get_watched_count(obj):
        return obj.films.filter(watched=True, media__type='movies').count()

    @staticmethod
    def get_series_count(obj):
        return obj.films.filter(watched=True, media__type='series').count()

    @staticmethod
    def get_watchlist_count(obj):
        return obj.films.filter(in_watchlist=True).count()

    @staticmethod
    def get_status(obj):
        if obj.status == LetterboxdAccount.IMPORTING and obj.updated_at < timezone.now() - IMPORT_TIMEOUT:
            return LetterboxdAccount.ERROR
        return obj.status


class LetterboxdDoneSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    type = serializers.ChoiceField(choices=['log', 'watchlist'])


class LetterboxdFilmSerializer(serializers.Serializer):
    name = serializers.CharField()
    year = serializers.CharField(allow_blank=True)


class LetterboxdIgnoreSerializer(LetterboxdFilmSerializer):
    # False: only removed from the list, the next import searches it again
    ignore = serializers.BooleanField(default=True)


class LetterboxdFilmsSerializer(serializers.Serializer):
    # each one is several requests to TMDB
    films = LetterboxdFilmSerializer(many=True, max_length=10)


class LetterboxdChoiceSerializer(LetterboxdFilmSerializer):
    type = serializers.ChoiceField(choices=['movies', 'series'])
    id = serializers.IntegerField()
    status = serializers.ChoiceField(choices=['log', 'watched', 'watchlist'])
    # one per log, optional for the others
    dates = serializers.ListField(child=serializers.DateField(), max_length=100)

    def validate(self, attrs):
        # it can already be tomorrow for the user
        if any(day > timezone.localdate() + timedelta(days=1) for day in attrs['dates']) or attrs['status'] == 'log' and not attrs['dates']:
            raise serializers.ValidationError({'dates': LETTERBOXD_DATE_INVALID})
        return attrs


def get_account_data(user):
    account = LetterboxdAccount.objects.filter(user=user).first()
    return LetterboxdSerializer(account).data if account else {'username': None}


def read_username(value):
    """A username, or the link of a profile."""
    value = value.strip() if isinstance(value, str) else ''
    match = re.fullmatch(r'(?:(?:https?://)?(?:www\.)?letterboxd\.com/|@)?([a-zA-Z0-9_]{2,32})/?', value)
    if match is None:
        raise ValidationError({'detail': LETTERBOXD_USERNAME_INVALID})
    return match[1].lower()


class LetterboxdApiView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(get_account_data(request.user))

    def put(self, request):
        username = read_username(request.data.get('username'))
        # the user exists
        fetch_feed(username)
        account, created = LetterboxdAccount.objects.get_or_create(user=request.user, defaults={'username': username})
        if not created and account.username != username:
            account.username, account.seen_ids = username, []
            account.seen_likes, account.seen_reviews, account.seen_ratings = [], [], []
            account.watched_known_at = account.watchlist_known_at = account.opinions_known_at = None
            account.not_found, account.matches = [], {}
            account.films.all().delete()
            account.save(update_fields=['username', 'seen_ids', 'seen_likes', 'seen_reviews', 'seen_ratings', 'watched_known_at',
                                        'watchlist_known_at', 'opinions_known_at', 'not_found', 'matches', 'updated_at'])
        sync_letterboxd_account.delay(account.id, get_language_from_request(request))
        return Response(get_account_data(request.user))

    def delete(self, request):
        """What was imported is kept: it's the history of the user."""
        LetterboxdAccount.objects.filter(user=request.user).delete()
        return Response(get_account_data(request.user))


class LetterboxdImportApiView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        accounts = LetterboxdAccount.objects.filter(user=request.user)
        account = accounts.first()
        if account is None:
            raise ValidationError({'detail': LETTERBOXD_NOT_CONNECTED})
        films, files = parse_export(request.FILES.getlist('file'))
        if not films:
            raise ValidationError({'detail': LETTERBOXD_FILE_INVALID})
        now = timezone.now()
        running = Q(status=LetterboxdAccount.IMPORTING, updated_at__gte=now - IMPORT_TIMEOUT)
        if not accounts.exclude(running).update(status=LetterboxdAccount.IMPORTING, done=0, total=len(films), not_found=[], updated_at=now):
            raise ValidationError({'detail': LETTERBOXD_IMPORTING})
        import_letterboxd_export.delay(account.id, films, get_language_from_request(request), files)
        return Response(get_account_data(request.user))


class LetterboxdNotFoundApiView(APIView):
    """The films not found by the import."""
    permission_classes = [IsAuthenticated]

    def get_film(self, request, serializer_class):
        """(account, film, valid data)"""
        serializer = serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        account = LetterboxdAccount.objects.filter(user=request.user).first()
        if account is None:
            raise ValidationError({'detail': LETTERBOXD_NOT_CONNECTED})
        if LetterboxdSerializer.get_status(account) == LetterboxdAccount.IMPORTING:
            raise ValidationError({'detail': LETTERBOXD_IMPORTING})
        key = get_film_key(serializer.validated_data)
        film = next((film for film in read_not_found(account) if get_film_key(film) == key), None)
        if film is None:
            raise NotFound(MEDIA_NOT_FOUND.format(type='movies'))
        return account, film, serializer.validated_data

    def post(self, request):
        """Imports the media chosen by the user."""
        account, film, data = self.get_film(request, LetterboxdChoiceSerializer)
        language = get_language_from_request(request)
        media = get_media(data['type'], data['id'], language)
        import_chosen_media(account, media, film, data['status'], data['dates'], language)
        remove_not_found(account, get_film_key(film), (data['type'], data['id']))
        return Response(get_account_data(request.user))

    def delete(self, request):
        """Ignores the film, for the next imports too by default."""
        account, film, data = self.get_film(request, LetterboxdIgnoreSerializer)
        remove_not_found(account, get_film_key(film), None, keep=data['ignore'])
        return Response(get_account_data(request.user))


class LetterboxdSuggestionsApiView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        """The medias that can be each film not found, in the same order. Nothing is saved."""
        serializer = LetterboxdFilmsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        films = [(film['name'], film['year']) for film in serializer.validated_data['films']]
        return Response(get_suggestions(films, get_language_from_request(request)))


def get_differences_data(account, language):
    if account is None:
        return {'to_log': [], 'to_watchlist': []}

    def get_film(media, **fields):
        titles = {media_lang.lang: media_lang.title for media_lang in media.languages.all()}
        return {'id': media.tmdb_id, 'title': titles.get(language) or media.original_title, 'year': media.year, 'backdrop_url': media.backdrop_url, **fields}

    to_log, to_watchlist = get_differences(account)
    return {'to_log': [get_film(view.media, watched_at=view.watched_at) for view in to_log],
            'to_watchlist': [get_film(media) for media in to_watchlist]}


class LetterboxdDifferencesApiView(APIView):
    permission_classes = [IsAuthenticated]

    def get_account(self):
        return LetterboxdAccount.objects.filter(user=self.request.user).first()

    def get(self, request):
        return Response(get_differences_data(self.get_account(), get_language_from_request(request)))

    def post(self, request):
        """Marks a film as done on Letterboxd, without waiting for the next sync or import."""
        account = self.get_account()
        if account is None:
            raise ValidationError({'detail': LETTERBOXD_NOT_CONNECTED})
        serializer = LetterboxdDoneSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        media = get_object_or_404(Media, type='movies', tmdb_id=serializer.validated_data['id'])
        if serializer.validated_data['type'] == 'log':
            save_film(account, media, log_done_at=timezone.now())
        else:
            save_film(account, media, in_watchlist=True)
        return Response(get_differences_data(account, get_language_from_request(request)))

    def delete(self, request):
        """Removes a film from HyperTube instead: its views missing on Letterboxd, or its place in the watchlist."""
        account = self.get_account()
        if account is None:
            raise ValidationError({'detail': LETTERBOXD_NOT_CONNECTED})
        serializer = LetterboxdDoneSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        media = get_object_or_404(Media, type='movies', tmdb_id=serializer.validated_data['id'])
        if serializer.validated_data['type'] == 'log':
            # the views that are on Letterboxd are kept
            views = [view.id for view in get_views_to_log(account) if view.media_id == media.id]
            UserHistory.objects.filter(id__in=views).delete()
        else:
            UserWatchlist.objects.filter(user=request.user, media=media).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
