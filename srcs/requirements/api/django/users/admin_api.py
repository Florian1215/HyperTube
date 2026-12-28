"""Admin pages of the site (downloads, requests and users), the equivalent of the Django admin lists."""
import math
import re
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Count, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils.translation import get_language_from_request
from rest_framework import generics, serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from config.cache import old_release_cutoff
from config.errors import MEDIA_NOT_FOUND, SUBTITLE_FILE_REQUIRED, SUBTITLE_FILE_TOO_LARGE, SUBTITLE_LANGUAGE_INVALID, SUBTITLE_NOT_FOUND, \
    SUBTITLE_OFFSET_INVALID, TORRENT_FILE_REQUIRED, TORRENT_FILE_TOO_LARGE, TORRENT_REQUEST_NOT_FOUND, USER_NOT_FOUND, USER_REQUIRED
from config.exceptions import external_service
from medias.models import Media
from medias.services.tmdb import TMDBService
from torrents.imports import import_torrent
from torrents.models import STREAM_EPISODE_RE, DownloadMedia, FileDeletionError, StreamSubtitle, TorrentRequest
from torrents.subtitles import convert_to_vtt, get_subtitles
from users.models import User, UserFollow, UserHistory, UserWatchlist
from users.permissions import IsSiteAdmin
from users.serializers import UserSerializer


def media_title(media, lang):
    """The title in the asked language when it is already stored (no TMDB call for a whole list), else the original one."""
    for language in media.languages.all():
        if language.lang == lang:
            return language.title
    return media.original_title


class AdminMediaSerializer(serializers.Serializer):
    def to_representation(self, media):
        return {
            'id': media.tmdb_id,
            'type': media.type,
            'title': media_title(media, self.context['lang']),
            'year': media.year,
            'backdrop_url': media.backdrop_url,
        }


def get_video(download):
    """The (media, season, episode) of a download, like the ones of the views."""
    return download.torrent.media_id, *(download.get_episode_numbers() if download.torrent.media.type == 'series' else (None, None))


def get_requester_views(downloads):
    """{download id: (% watched by who started it, when they watched it or None)}, in one query for the whole page."""
    downloads = list(downloads)
    views = {}
    for view in UserHistory.objects.filter(user__in={d.requested_by_id for d in downloads if d.requested_by_id},
                                           media__in={d.torrent.media_id for d in downloads}) \
            .order_by('updated_at').values_list('user_id', 'media_id', 'episode__season__season_number', 'episode__episode_number',
                                                'complete', 'pourcent', Coalesce('watched_at', 'updated_at')):
        views.setdefault(view[:4], []).append(view[4:])
    requester_views = {}
    for download in downloads:
        if download.requested_by_id is None:
            requester_views[download.id] = download.visitor_pourcent, None
            continue
        # like torrents/storage.py: a media finished before was downloaded to be watched again
        since = download.created_at - timedelta(days=1)
        watched = [(100 if complete else pourcent, seen_at if seen_at >= download.created_at else None)
                   for complete, pourcent, seen_at in views.get((download.requested_by_id, *get_video(download)), []) if not complete or seen_at >= since]
        requester_views[download.id] = watched[-1] if watched else (0, None)
    return requester_views


class AdminDownloadSerializer(serializers.ModelSerializer):
    kind = serializers.ReadOnlyField(default='download')
    media = AdminMediaSerializer(source='torrent.media')
    torrent_title = serializers.CharField(source='torrent.title')
    quality = serializers.CharField(source='torrent.quality')
    progress = serializers.FloatField(source='torrent.progress')
    requested_by = UserSerializer()
    season_number = serializers.SerializerMethodField()
    episode_number = serializers.SerializerMethodField()
    size = serializers.SerializerMethodField()
    # annotated: reading the .torrent of every row would be slow
    is_imported = serializers.BooleanField()
    watched_pourcent = serializers.SerializerMethodField()
    seen_at = serializers.SerializerMethodField()
    left_after = serializers.IntegerField()

    class Meta:
        model = DownloadMedia
        fields = ['kind', 'id', 'media', 'torrent_title', 'quality', 'season_number', 'episode_number', 'requested_by', 'language',
                  'status', 'progress', 'error', 'size', 'created_at', 'last_watched_at', 'is_imported', 'watched_pourcent', 'seen_at',
                  'launch', 'left_after']

    def get_watched_pourcent(self, obj):
        return self.context['watched'][obj.id][0]

    def get_seen_at(self, obj):
        seen_at = self.context['watched'][obj.id][1]
        return seen_at and serializers.DateTimeField().to_representation(seen_at)

    @staticmethod
    def get_episode_match(obj):
        return STREAM_EPISODE_RE.search(obj.id)

    def get_season_number(self, obj):
        match = self.get_episode_match(obj)
        if not match:
            return None
        return int(match.group(1)) if match.group(1) else obj.torrent.season_number

    def get_episode_number(self, obj):
        match = self.get_episode_match(obj)
        return int(match.group(2)) if match else None

    @staticmethod
    def get_size(obj):
        # same as the Django admin: computed from the files once, then stored for completed downloads
        if obj.size is not None:
            return obj.size
        try:
            size = obj.compute_size()
        except OSError:
            return None
        if obj.status == 'completed':
            DownloadMedia.objects.filter(id=obj.id).update(size=size)
        return size


class AdminViewSerializer(serializers.ModelSerializer):
    """Someone else than who started the download and watched its video, in the list of the downloads."""
    kind = serializers.ReadOnlyField(default='view')
    # not the one of a download
    id = serializers.SerializerMethodField()
    media = AdminMediaSerializer()
    user = UserSerializer()
    season_number = serializers.IntegerField(source='episode.season.season_number', default=None)
    episode_number = serializers.IntegerField(source='episode.episode_number', default=None)
    watched_pourcent = serializers.SerializerMethodField()
    seen_at = serializers.DateTimeField()

    class Meta:
        model = UserHistory
        fields = ['kind', 'id', 'media', 'user', 'season_number', 'episode_number', 'watched_pourcent', 'seen_at']

    @staticmethod
    def get_id(obj):
        return f'view-{obj.id}'

    @staticmethod
    def get_watched_pourcent(obj):
        return 100 if obj.complete else obj.pourcent


def get_played_views():
    """The views of the players only: the ones marked as watched, logged or imported have neither a position nor minutes."""
    return UserHistory.objects.exclude(progress=0, watched_minutes=[]).annotate(seen_at=Coalesce('watched_at', 'updated_at'))


def get_download_views():
    """[(date, id)] of the views of the videos still downloaded, since their download: they leave the list with it.
    Without the ones of who started it: they are on the line of the download."""
    downloads = {}
    for download in DownloadMedia.objects.select_related('torrent__media').defer('torrent__file'):
        downloads.setdefault(get_video(download), []).append(download)
    views = get_played_views().filter(media__in={media_id for media_id, *_ in downloads}).values_list(
        'id', 'user_id', 'seen_at', 'updated_at', 'media_id', 'episode__season__season_number', 'episode__episode_number')
    res = []
    for view_id, user_id, seen_at, updated_at, *video in views:
        same_video = downloads.get(tuple(video), [])
        if any(download.requested_by_id == user_id for download in same_video):
            continue
        # the day before: a view linked to a Letterboxd log is saved at noon, maybe before the download of the same evening
        if any(updated_at >= download.created_at and seen_at >= download.created_at - timedelta(days=1) for download in same_video):
            res.append((seen_at, view_id))
    return res


class AdminDownloadsApiView(generics.ListAPIView):
    """Every download, and every time someone else watched its video: the last ones first."""
    permission_classes = [IsSiteAdmin]
    serializer_class = AdminDownloadSerializer
    filter_backends = []

    def get_queryset(self):
        downloads = DownloadMedia.objects.select_related('torrent__media', 'requested_by') \
            .prefetch_related('torrent__media__languages').defer('torrent__file') \
            .annotate(is_imported=Q(torrent__file__isnull=False)).order_by('-created_at')
        if 'imported' in self.request.query_params:
            # only the ones of the .torrent files given to the requests
            downloads = downloads.filter(is_imported=True)
        return downloads

    def get_serializer_context(self):
        return {**super().get_serializer_context(), 'lang': get_language_from_request(self.request)[:2]}

    def get_serializer(self, *args, **kwargs):
        if args:
            kwargs['context'] = {**self.get_serializer_context(), 'watched': get_requester_views(args[0])}
        return super().get_serializer(*args, **kwargs)

    def list(self, request, *args, **kwargs):
        if 'imported' in request.query_params:
            return super().list(request, *args, **kwargs)
        # only the ids and the dates of both are sorted together, then the rows of the page are read
        lines = [(date, 'download', key) for date, key in DownloadMedia.objects.values_list('created_at', 'id')]
        lines += [(date, 'view', str(key)) for date, key in get_download_views()]
        page = self.paginate_queryset(sorted(lines, reverse=True))
        keys = {kind: [key for _, line_kind, key in page if line_kind == kind] for kind in ('download', 'view')}
        played = get_played_views().filter(id__in=keys['view']).select_related('media', 'user', 'episode__season') \
            .prefetch_related('media__languages')
        rows = self.get_serializer(self.get_queryset().filter(id__in=keys['download']), many=True).data
        rows += AdminViewSerializer(played, many=True, context=self.get_serializer_context()).data
        # one deleted since the first query is missing
        found = {(row['kind'], row['id'].removeprefix('view-') if row['kind'] == 'view' else row['id']): row for row in rows}
        return self.get_paginated_response([found[kind, key] for _, kind, key in page if (kind, key) in found])


class AdminDownloadDeleteApiView(generics.DestroyAPIView):
    """Deletes a download and its files, like the Django admin.

    The delete signal raises inside the transaction when the files cannot be removed: the row is then kept.
    """
    permission_classes = [IsSiteAdmin]
    queryset = DownloadMedia.objects.all()

    def destroy(self, request, *args, **kwargs):
        try:
            with transaction.atomic():
                return super().destroy(request, *args, **kwargs)
        except FileDeletionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)


class AdminDownloadImdbApiView(APIView):
    """The IMDb id of a downloaded movie, to search its subtitles on other sites: unlike the one of TMDB, it can't be the id of a series too."""
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def get(request, pk):
        media = Media.objects.filter(torrents__downloaded=pk).first()
        if media is None or media.type != 'movies':
            raise NotFound()
        with external_service('TMDB', MEDIA_NOT_FOUND.format(type=media.type)):
            media_data = TMDBService(None).get_media(media.type, media.tmdb_id, False)
        return Response({'imdb_id': media_data.get('imdb_id') or None})


class AdminSubtitlesView(APIView):
    """The subtitles of a download, with their delay: the same for everyone who watches it."""
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def get_download(pk):
        download = DownloadMedia.objects.filter(id=pk).first()
        if download is None:
            raise NotFound()
        return download

    @staticmethod
    def get_directory(download):
        return (settings.STREAM_DIR / download.id).resolve()

    def get_response(self, download, code=status.HTTP_200_OK):
        return Response([{
            'file': track['file'],
            'language': track['language'],
            'title': track['title'],
            'forced': track.get('forced', False),
            'is_added': subtitle is not None and subtitle.is_added,
            'offset': subtitle.offset if subtitle else 0,
        } for track, subtitle in get_subtitles(self.get_directory(download))], status=code)


class AdminSubtitlesApiView(AdminSubtitlesView):
    MAX_FILE_SIZE = 5 * 1024 * 1024
    LANGUAGE_RE = re.compile(r'[a-z]{2,3}')

    def get(self, request, pk):
        return self.get_response(self.get_download(pk))

    def post(self, request, pk):
        """Adds a .srt or .vtt file."""
        download = self.get_download(pk)
        file = request.FILES.get('file')
        if file is None:
            raise ValidationError({'detail': SUBTITLE_FILE_REQUIRED})
        if file.size > self.MAX_FILE_SIZE:
            raise ValidationError({'detail': SUBTITLE_FILE_TOO_LARGE})
        language = str(request.data.get('language', ''))
        if not self.LANGUAGE_RE.fullmatch(language):
            raise ValidationError({'detail': SUBTITLE_LANGUAGE_INVALID})
        StreamSubtitle.objects.create(torrent_id=download.torrent_id, stream_id=download.id, file=f'added_{uuid.uuid4().hex}.vtt',
                                      language=language, content=convert_to_vtt(file.read()), is_added=True)
        return self.get_response(download, status.HTTP_201_CREATED)


class AdminSubtitleApiView(AdminSubtitlesView):
    MAX_OFFSET = 60 * 60

    def patch(self, request, pk, file):
        """Synchronizes a subtitle: its offset in seconds, displayed later when it's positive."""
        download = self.get_download(pk)
        try:
            offset = float(request.data.get('offset'))
        except (TypeError, ValueError):
            offset = math.nan
        if not abs(offset) <= self.MAX_OFFSET:
            raise ValidationError({'detail': SUBTITLE_OFFSET_INVALID})
        track = next((track for track, _ in get_subtitles(self.get_directory(download)) if track['file'] == file), None)
        if track is None:
            raise NotFound(SUBTITLE_NOT_FOUND)
        StreamSubtitle.objects.update_or_create(stream_id=download.id, file=file, defaults={'offset': round(offset, 3)}, create_defaults={
            'torrent_id': download.torrent_id, 'language': '', 'offset': round(offset, 3)})
        return self.get_response(download)

    def delete(self, request, pk, file):
        """Removes an added subtitle, the ones of the video can't be."""
        download = self.get_download(pk)
        if not StreamSubtitle.objects.filter(stream_id=download.id, file=file, is_added=True).delete()[0]:
            raise NotFound(SUBTITLE_NOT_FOUND)
        return self.get_response(download)


class AdminRequestUserSerializer(UserSerializer):
    # only the request of an admin can be given to someone else
    is_admin = serializers.SerializerMethodField()

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ['is_admin']

    @staticmethod
    def get_is_admin(obj):
        return obj.perm == 'admin'


class AdminRequestSerializer(serializers.ModelSerializer):
    """A requested movie or season, with every user who asked for it."""
    media = AdminMediaSerializer()
    season_number = serializers.IntegerField(source='season.season_number', default=None)
    users = serializers.SerializerMethodField()

    class Meta:
        model = TorrentRequest
        fields = ['id', 'media', 'season_number', 'users', 'created_at']

    def get_users(self, obj):
        requests = [r for r in obj.media.torrent_requests.all() if r.season_id == obj.season_id and r.available_at is None]
        return AdminRequestUserSerializer([r.user for r in sorted(requests, key=lambda r: r.created_at)], many=True, context=self.context).data


class AdminRequestsApiView(generics.ListAPIView):
    """The old movies and seasons the users asked for: the recent ones are searched on C411 every night."""
    permission_classes = [IsSiteAdmin]
    serializer_class = AdminRequestSerializer
    filter_backends = []

    def get_queryset(self):
        cutoff = old_release_cutoff()
        # an unknown release date is an empty string
        old = Q(season__isnull=True, media__release_date__gt='', media__release_date__lt=cutoff) \
            | Q(season__release_date__gt='', season__release_date__lt=cutoff)
        # one row for each movie or season: its first request
        first = TorrentRequest.objects.filter(old, available_at__isnull=True) \
            .order_by('media_id', 'season_id', 'created_at').distinct('media_id', 'season_id')
        return TorrentRequest.objects.filter(id__in=first.values('id')).select_related('media', 'season') \
            .prefetch_related('media__languages', 'media__torrent_requests__user').order_by('-created_at')

    def get_serializer_context(self):
        return {**super().get_serializer_context(), 'lang': get_language_from_request(self.request)[:2]}


class AdminRequestImportApiView(APIView):
    """Gives a .torrent file to a request."""
    permission_classes = [IsSiteAdmin]
    MAX_FILE_SIZE = 10 * 1024 * 1024

    def post(self, request, pk):
        torrent_request = TorrentRequest.objects.select_related('media', 'season') \
            .filter(pk=pk, available_at__isnull=True).first()
        if torrent_request is None:
            raise NotFound(TORRENT_REQUEST_NOT_FOUND)
        file = request.FILES.get('file')
        if file is None:
            raise ValidationError({'detail': TORRENT_FILE_REQUIRED})
        if file.size > self.MAX_FILE_SIZE:
            raise ValidationError({'detail': TORRENT_FILE_TOO_LARGE})
        download = import_torrent(torrent_request, file.read())
        download.refresh_from_db()
        download.is_imported = True
        context = {'request': request, 'lang': get_language_from_request(request)[:2],
                   'watched': get_requester_views([download])}
        return Response(AdminDownloadSerializer(download, context=context).data, status=status.HTTP_201_CREATED)


class AdminRequestUserApiView(APIView):
    """Gives the request of an admin to the user it was made for: they have it in "Continue watching" once available."""
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def get_user(data, field):
        try:
            return User.objects.get(id=int(data.get(field)), is_active=True)
        except (TypeError, ValueError):
            raise ValidationError({'detail': USER_REQUIRED})
        except User.DoesNotExist:
            raise NotFound(USER_NOT_FOUND)

    def patch(self, request, pk):
        user, new_user = self.get_user(request.data, 'user'), self.get_user(request.data, 'new_user')
        with transaction.atomic():
            # the id is the one of the row: its first request, maybe of someone else
            row = TorrentRequest.objects.filter(pk=pk, available_at__isnull=True).first()
            requests = TorrentRequest.objects.filter(media=row.media_id, season=row.season_id) if row else TorrentRequest.objects.none()
            torrent_request = requests.select_for_update().filter(user=user, available_at__isnull=True).first()
            if torrent_request is None or user.perm != 'admin':
                raise NotFound(TORRENT_REQUEST_NOT_FOUND)
            if new_user != user:
                # they may have asked for it too: only one request is kept
                requests.filter(user=new_user).delete()
                torrent_request.user = new_user
                torrent_request.save(update_fields=['user'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminUserSerializer(UserSerializer):
    email = serializers.EmailField()
    is_active = serializers.BooleanField()
    is_admin = serializers.SerializerMethodField()
    can_feature = serializers.SerializerMethodField()
    can_set_default_torrent = serializers.SerializerMethodField()
    last_login = serializers.DateTimeField()
    movies_watched = serializers.IntegerField()
    episodes_watched = serializers.IntegerField()
    watchlist_count = serializers.IntegerField()
    following_count = serializers.IntegerField()
    followers_count = serializers.IntegerField()
    downloads_count = serializers.IntegerField()
    last_activity = serializers.SerializerMethodField()
    letterboxd_username = serializers.CharField(source='letterboxd.username', default=None)

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ['email', 'is_active', 'is_admin', 'can_feature', 'can_set_default_torrent', 'last_login', 'movies_watched',
                                               'episodes_watched', 'watchlist_count', 'following_count',
                                               'followers_count', 'downloads_count', 'last_activity', 'letterboxd_username']

    @staticmethod
    def get_is_admin(obj):
        return obj.perm == 'admin'

    @staticmethod
    def get_can_feature(obj):
        """Can put a media forward on the home page (the admins can too)."""
        return obj.is_active and obj.has_perm('medias.can_recommend_medias')

    @staticmethod
    def get_can_set_default_torrent(obj):
        """Can choose the torrent played by default (the admins can too)."""
        return obj.is_active and obj.has_perm('torrents.can_set_default_torrent')

    def get_last_activity(self, obj):
        history = self.context['last_activity'].get(obj.id)
        if history is None:
            return None
        episode = history.episode
        return {
            'date': history.updated_at,
            'complete': history.complete,
            'pourcent': history.pourcent,
            'media': AdminMediaSerializer(history.media, context=self.context).data,
            'season_number': episode.season.season_number if episode else None,
            'episode_number': episode.episode_number if episode else None,
        }


def count(model, user_field, **filters):
    """The rows of each user, counted apart: joined in a single query, the lists multiply each other,
    millions of rows for a user with a long history."""
    rows = model.objects.filter(**{user_field: OuterRef('pk')}, **filters).order_by().values(user_field)
    return Coalesce(Subquery(rows.annotate(total=Count('pk')).values('total')), 0)


class AdminUsersApiView(generics.ListAPIView):
    permission_classes = [IsSiteAdmin]
    serializer_class = AdminUserSerializer
    filter_backends = []

    def get_queryset(self):
        last_activity = UserHistory.objects.filter(user=OuterRef('pk')).order_by('-updated_at')
        search = self.request.query_params.get('search', '').strip()
        return User.objects.filter(username__icontains=search).annotate(
            movies_watched=count(UserHistory, 'user', complete=True, episode__isnull=True),
            episodes_watched=count(UserHistory, 'user', complete=True, episode__isnull=False),
            watchlist_count=count(UserWatchlist, 'user'),
            following_count=count(UserFollow, 'follower'),
            followers_count=count(UserFollow, 'followed'),
            downloads_count=count(DownloadMedia, 'requested_by'),
            last_activity_id=Subquery(last_activity.values('id')[:1]),
            last_activity_at=Subquery(last_activity.values('updated_at')[:1]),
        ).order_by('-is_active', '-last_activity_at', '-created_at').select_related('letterboxd').prefetch_related('user_permissions', 'groups')

    def get_serializer_context(self):
        context = {**super().get_serializer_context(), 'lang': get_language_from_request(self.request)[:2], 'last_activity': {}}
        return context

    def get_serializer(self, *args, **kwargs):
        # the last activity of the users of the page, fetched in one query
        if args:
            ids = [user.last_activity_id for user in args[0] if user.last_activity_id]
            histories = UserHistory.objects.filter(id__in=ids) \
                .select_related('media', 'episode__season').prefetch_related('media__languages')
            kwargs['context'] = {**self.get_serializer_context(), 'last_activity': {h.user_id: h for h in histories}}
        return super().get_serializer(*args, **kwargs)
