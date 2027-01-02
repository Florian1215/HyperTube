import math
import re
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Count, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.translation import get_language_from_request
from rest_framework import generics, serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from config.cache import old_release_cutoff
from config.errors import MEDIA_NOT_FOUND, PROGRESS_NOT_FOUND, SUBTITLE_FILE_REQUIRED, SUBTITLE_FILE_TOO_LARGE, SUBTITLE_LANGUAGE_INVALID, \
    SUBTITLE_NOT_FOUND, SUBTITLE_OFFSET_INVALID, TORRENT_FILE_REQUIRED, TORRENT_FILE_TOO_LARGE, TORRENT_REQUEST_NOT_FOUND, USER_NOT_FOUND, USER_REQUIRED
from config.exceptions import external_service
from medias.models import Media
from medias.progress import remove_watched_from_watchlist
from medias.services.tmdb import TMDBService
from torrents.imports import import_torrent
from torrents.models import STREAM_EPISODE_RE, DownloadMedia, FileDeletionError, StreamSubtitle, Torrent, TorrentRequest
from torrents.subtitles import convert_to_vtt, get_subtitles
from torrents.viewing import VIEWING_TIMEOUT, get_viewed_streams
from users.library import remove_accents
from users.models import User, UserFollow, UserHistory, UserWatchlist
from users.permissions import IsSiteAdmin
from users.serializers import UserSerializer


def media_title(media, lang):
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
    return download.torrent.media_id, *(download.get_episode_numbers() if download.torrent.media.type == 'series' else (None, None))


def get_requester_views(downloads):
    downloads = list(downloads)
    views = {}
    for view in UserHistory.objects.filter(user__in={d.requested_by_id for d in downloads if d.requested_by_id},
                                           media__in={d.torrent.media_id for d in downloads}) \
            .order_by('updated_at').values_list('user_id', 'media_id', 'episode__season__season_number', 'episode__episode_number',
                                                'complete', 'pourcent', Coalesce('watched_at', 'updated_at'), 'id'):
        views.setdefault(view[:4], []).append(view[4:])
    requester_views = {}
    for download in downloads:
        if download.requested_by_id is None:
            requester_views[download.id] = download.visitor_pourcent, None, None
            continue
        since = download.created_at - timedelta(days=1)
        watched = [(100 if complete else pourcent, seen_at if seen_at >= download.created_at else None, None if complete else view_id)
                   for complete, pourcent, seen_at, view_id in views.get((download.requested_by_id, *get_video(download)), []) if not complete or seen_at >= since]
        requester_views[download.id] = watched[-1] if watched else (0, None, None)
    return requester_views


def is_view_in_progress(view):
    return view.updated_at >= timezone.now() - VIEWING_TIMEOUT


def get_downloads_being_watched(downloads):
    downloads = list(downloads)
    viewers = {}
    recent_views = get_played_views().filter(media__in={d.torrent.media_id for d in downloads}, updated_at__gte=timezone.now() - VIEWING_TIMEOUT)
    for user_id, *video in recent_views.values_list('user_id', 'media_id', 'episode__season__season_number', 'episode__episode_number'):
        viewers.setdefault(tuple(video), set()).add(user_id)
    viewed_streams = get_viewed_streams([d.id for d in downloads])
    return {d.id for d in downloads if d.requested_by_id in viewers.get(get_video(d), ())
            or (d.id in viewed_streams and get_video(d) not in viewers)}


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
    is_imported = serializers.BooleanField()
    watched_pourcent = serializers.SerializerMethodField()
    seen_at = serializers.SerializerMethodField()
    started_view = serializers.SerializerMethodField()
    left_after = serializers.IntegerField()
    is_watching = serializers.SerializerMethodField()

    class Meta:
        model = DownloadMedia
        fields = ['kind', 'id', 'media', 'torrent_title', 'quality', 'season_number', 'episode_number', 'requested_by', 'language',
                  'status', 'progress', 'error', 'size', 'created_at', 'last_watched_at', 'is_imported', 'watched_pourcent', 'seen_at',
                  'started_view', 'launch', 'left_after', 'played_seconds', 'is_watching', 'is_preview']

    def get_is_watching(self, obj):
        return obj.id in self.context['watching']

    def get_watched_pourcent(self, obj):
        return self.context['watched'][obj.id][0]

    def get_seen_at(self, obj):
        seen_at = self.context['watched'][obj.id][1]
        return seen_at and serializers.DateTimeField().to_representation(seen_at)

    def get_started_view(self, obj):
        return self.context['watched'][obj.id][2]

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
    user = UserSerializer()
    watched_pourcent = serializers.SerializerMethodField()
    seen_at = serializers.DateTimeField()
    is_watching = serializers.SerializerMethodField()

    class Meta:
        model = UserHistory
        fields = ['id', 'user', 'watched_pourcent', 'seen_at', 'is_watching']

    @staticmethod
    def get_is_watching(obj):
        return is_view_in_progress(obj)

    @staticmethod
    def get_watched_pourcent(obj):
        return 100 if obj.complete else obj.pourcent


def get_played_views():
    return UserHistory.objects.exclude(progress=0, watched_minutes=[]).annotate(seen_at=Coalesce('watched_at', 'updated_at'))


def find_viewed_download(downloads, user_id, seen_at, updated_at):
    available = [d for d in downloads if updated_at >= d.created_at and seen_at >= d.created_at - timedelta(days=1)]
    return max(available, key=lambda d: (d.requested_by_id == user_id, d.status != 'error', d.created_at <= seen_at, d.created_at), default=None)


def get_download_views():
    downloads = {}
    for download in DownloadMedia.objects.filter(is_preview=False).select_related('torrent__media').defer('torrent__file'):
        downloads.setdefault(get_video(download), []).append(download)
    views = get_played_views().filter(media__in={media_id for media_id, *_ in downloads}).order_by('-seen_at', '-id').values_list(
        'id', 'user_id', 'seen_at', 'updated_at', 'media_id', 'episode__season__season_number', 'episode__episode_number')
    res = {}
    for view_id, user_id, seen_at, updated_at, *video in views:
        download = find_viewed_download(downloads.get(tuple(video), []), user_id, seen_at, updated_at)
        if download is not None:
            res.setdefault(download.id, {}).setdefault(user_id, (seen_at, view_id))
    return {download_id: [(user_id, *view) for user_id, view in viewers.items()] for download_id, viewers in res.items()}


REQUESTER_FIRST_VIEW_DELAY = timedelta(days=2)


def get_last_activity(download, views):
    first_view_end = download.created_at + REQUESTER_FIRST_VIEW_DELAY
    return max([download.created_at, *(seen_at for user_id, seen_at, _ in views
                                       if user_id != download.requested_by_id or seen_at > first_view_end)])


def get_visible_downloads():
    return DownloadMedia.objects.exclude(is_preview=True, status='error', error=None)


STATUS_ORDER = [value for value, _ in Torrent.STATUS_CHOICES]


def sort_by_media(download, lang):
    return remove_accents(media_title(download.torrent.media, lang)).casefold(), *(number or 0 for number in download.get_episode_numbers())


def sort_by_user(download, lang):
    return remove_accents(download.requested_by.username).casefold() if download.requested_by and not download.is_preview else None


def sort_by_size(download, lang):
    return AdminDownloadSerializer.get_size(download)


def sort_by_status(download, lang):
    return STATUS_ORDER.index(download.status)


DOWNLOAD_SORTS = {'media': sort_by_media, 'user': sort_by_user, 'size': sort_by_size, 'status': sort_by_status}


def sort_downloads(downloads, get_value, descending):
    values = {download.id: get_value(download) for download in downloads}
    known = [download for download in downloads if values[download.id] is not None]
    unknown = [download for download in downloads if values[download.id] is None]
    return sorted(known, key=lambda download: values[download.id], reverse=descending) + unknown


class AdminDownloadsApiView(generics.ListAPIView):
    permission_classes = [IsSiteAdmin]
    serializer_class = AdminDownloadSerializer
    filter_backends = []

    def get_queryset(self):
        downloads = get_visible_downloads().select_related('torrent__media', 'requested_by') \
            .prefetch_related('torrent__media__languages').defer('torrent__file') \
            .annotate(is_imported=Q(torrent__file__isnull=False)).order_by('-created_at')
        if 'imported' in self.request.query_params:
            downloads = downloads.filter(is_imported=True, is_preview=False)
        return downloads

    def get_serializer_context(self):
        return {**super().get_serializer_context(), 'lang': get_language_from_request(self.request)[:2]}

    def get_serializer(self, *args, **kwargs):
        if args:
            kwargs['context'] = {**self.get_serializer_context(), 'watched': get_requester_views(args[0]),
                                 'watching': get_downloads_being_watched(args[0])}
        return super().get_serializer(*args, **kwargs)

    def list(self, request, *args, **kwargs):
        if 'imported' in request.query_params:
            return super().list(request, *args, **kwargs)
        params = request.query_params
        views = get_download_views()
        downloads = self.get_queryset()
        if params.get('type') in ('movies', 'series'):
            downloads = downloads.filter(torrent__media__type=params['type'])
        descending = params.get('order') != 'asc'
        get_value = DOWNLOAD_SORTS.get(params.get('sort'))
        lang = self.get_serializer_context()['lang']
        downloads = sort_downloads(downloads, lambda d: get_last_activity(d, views.get(d.id, [])), descending or get_value is not None)
        if get_value is not None:
            downloads = sort_downloads(downloads, lambda d: get_value(d, lang), descending)
        page = self.paginate_queryset(downloads)
        view_ids = {d.id: [view_id for *_, view_id in views.get(d.id, [])] for d in page}
        played = get_played_views().filter(id__in=[view_id for ids in view_ids.values() for view_id in ids]).select_related('user')
        viewers = {row['id']: row for row in AdminViewSerializer(played, many=True, context=self.get_serializer_context()).data}
        return self.get_paginated_response([
            {**row, 'views': [viewers[view_id] for view_id in view_ids[row['id']] if view_id in viewers]}
            for row in self.get_serializer(page, many=True).data])


class AdminViewWatchedApiView(APIView):
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def post(request, pk):
        with transaction.atomic():
            view = UserHistory.objects.select_for_update().filter(pk=pk).first()
            if view is None:
                raise NotFound(PROGRESS_NOT_FOUND)
            if not view.complete:
                UserHistory.objects.filter(pk=pk).update(complete=True, pourcent=100, watched_at=view.updated_at, rewatch=view.has_been_watched_before())
                remove_watched_from_watchlist(view.user, view.media)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminViewClearApiView(APIView):
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def delete(request, pk):
        if not UserHistory.objects.filter(pk=pk, complete=False).delete()[0]:
            raise NotFound(PROGRESS_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminDownloadDeleteApiView(generics.DestroyAPIView):
    permission_classes = [IsSiteAdmin]
    queryset = DownloadMedia.objects.all()

    def destroy(self, request, *args, **kwargs):
        try:
            with transaction.atomic():
                return super().destroy(request, *args, **kwargs)
        except FileDeletionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)


class AdminDownloadImdbApiView(APIView):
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
        download = self.get_download(pk)
        if not StreamSubtitle.objects.filter(stream_id=download.id, file=file, is_added=True).delete()[0]:
            raise NotFound(SUBTITLE_NOT_FOUND)
        return self.get_response(download)


class AdminRequestUserSerializer(UserSerializer):
    is_admin = serializers.SerializerMethodField()

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ['is_admin']

    @staticmethod
    def get_is_admin(obj):
        return obj.perm == 'admin'


class AdminRequestSerializer(serializers.ModelSerializer):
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
    permission_classes = [IsSiteAdmin]
    serializer_class = AdminRequestSerializer
    filter_backends = []

    def get_queryset(self):
        cutoff = old_release_cutoff()
        old = Q(season__isnull=True, media__release_date__gt='', media__release_date__lt=cutoff) \
            | Q(season__release_date__gt='', season__release_date__lt=cutoff)
        first = TorrentRequest.objects.filter(old, available_at__isnull=True) \
            .order_by('media_id', 'season_id', 'created_at').distinct('media_id', 'season_id')
        return TorrentRequest.objects.filter(id__in=first.values('id')).select_related('media', 'season') \
            .prefetch_related('media__languages', 'media__torrent_requests__user').order_by('-created_at')

    def get_serializer_context(self):
        return {**super().get_serializer_context(), 'lang': get_language_from_request(self.request)[:2]}


class AdminRequestDeleteApiView(APIView):
    permission_classes = [IsSiteAdmin]

    @staticmethod
    def delete(request, pk):
        pending = TorrentRequest.objects.filter(available_at__isnull=True)
        torrent_request = pending.filter(pk=pk).first()
        if torrent_request is None:
            raise NotFound(TORRENT_REQUEST_NOT_FOUND)
        pending.filter(media=torrent_request.media_id, season=torrent_request.season_id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminRequestImportApiView(APIView):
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
                   'watched': get_requester_views([download]), 'watching': get_downloads_being_watched([download])}
        return Response(AdminDownloadSerializer(download, context=context).data, status=status.HTTP_201_CREATED)


class AdminRequestUserApiView(APIView):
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
            row = TorrentRequest.objects.filter(pk=pk, available_at__isnull=True).first()
            requests = TorrentRequest.objects.filter(media=row.media_id, season=row.season_id) if row else TorrentRequest.objects.none()
            torrent_request = requests.select_for_update().filter(user=user, available_at__isnull=True).first()
            if torrent_request is None or user.perm != 'admin':
                raise NotFound(TORRENT_REQUEST_NOT_FOUND)
            if new_user != user:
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
        return obj.is_active and obj.has_perm('medias.can_recommend_medias')

    @staticmethod
    def get_can_set_default_torrent(obj):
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
        if args:
            ids = [user.last_activity_id for user in args[0] if user.last_activity_id]
            histories = UserHistory.objects.filter(id__in=ids) \
                .select_related('media', 'episode__season').prefetch_related('media__languages')
            kwargs['context'] = {**self.get_serializer_context(), 'last_activity': {h.user_id: h for h in histories}}
        return super().get_serializer(*args, **kwargs)
