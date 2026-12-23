import re
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from django.utils.translation import get_language_from_request
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from config.errors import LETTERBOXD_FILE_INVALID, LETTERBOXD_IMPORTING, LETTERBOXD_NOT_CONNECTED, LETTERBOXD_USERNAME_INVALID
from medias.models import Media
from users.letterboxd import fetch_feed, get_differences, parse_export, save_film
from users.models import LetterboxdAccount
from users.tasks import import_letterboxd_export, sync_letterboxd_account

# without any film imported for this long, the worker was restarted: the import can be started again
IMPORT_TIMEOUT = timedelta(minutes=10)


class LetterboxdSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()

    class Meta:
        model = LetterboxdAccount
        fields = ['username', 'synced_at', 'status', 'done', 'total', 'not_found', 'imported_at']

    @staticmethod
    def get_status(obj):
        if obj.status == LetterboxdAccount.IMPORTING and obj.updated_at < timezone.now() - IMPORT_TIMEOUT:
            return LetterboxdAccount.ERROR
        return obj.status


class LetterboxdDoneSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    type = serializers.ChoiceField(choices=['log', 'watchlist'])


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
            account.watched_known_at = account.watchlist_known_at = None
            account.films.all().delete()
            account.save(update_fields=['username', 'seen_ids', 'watched_known_at', 'watchlist_known_at', 'updated_at'])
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


def get_differences_data(account, language):
    if account is None:
        return {'to_log': [], 'to_watchlist': []}

    def get_film(media, **fields):
        titles = {media_lang.lang: media_lang.title for media_lang in media.languages.all()}
        return {'id': media.tmdb_id, 'title': titles.get(language) or media.original_title, 'year': media.year, **fields}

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
