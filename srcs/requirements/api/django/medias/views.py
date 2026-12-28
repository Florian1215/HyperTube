from collections.abc import Mapping

from django.db import transaction
from django.db.models import Max
from django.utils.translation import get_language_from_request
from kombu.exceptions import OperationalError
from rest_framework import generics, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from config.errors import MEDIA_NOT_FOUND, PROGRESS_NOT_FOUND, TORRENT_NOT_FOUND
from medias.context import LangHistoryContext
from medias.fetch import get_media_collection, get_or_fetch_media, fetch_search, filter_obscure_movies, \
    set_custom_backdrops
from medias.models import Media
from medias.pagination import TMDBPagination
from medias.permissions import CanRecommendMedia, CanSetDefaultTorrent
from medias.serializers import MediaDetailSerializer, MediaSerializer, MediaFeatureSerializer, MediaProgressSerializer, \
    MediaTorrentSerializer, MediaDirectStreamSerializer, CollectionPartSerializer
from medias.watched_minutes import is_just_started, is_rewatch
from series.fetch import get_or_fetch_season
from series.models import Episode
from torrents.fetch import get_or_fetch_torrent, to_int
from torrents.models import DefaultTorrent, Torrent, TorrentRequest
from torrents.pack_seasons import remember_season
from torrents.selection import get_best_torrent
from torrents.tasks import delete_previous_episode, expire_inactive_downloads
from users.models import PausedSerie, UserHistory, UserWatchlist


class MediaApiView(LangHistoryContext, generics.RetrieveAPIView):
    serializer_class = MediaDetailSerializer

    def get_object(self):
        media = get_or_fetch_media(self.request, **self.kwargs)
        return media


class MediasListView(LangHistoryContext, generics.ListAPIView):
    serializer_class = MediaSerializer
    pagination_class = TMDBPagination
    filter_backends = []

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.tmdb_request = None

    def get_queryset(self):
        if '/top-rated/' in self.request.path:
            query = 'top_rated'
        else:
            query = self.request.query_params.get('search', 'popular')
        language = get_language_from_request(self.request)
        page = self.request.query_params.get('page', 1)
        try:
            page = int(page)
        except ValueError:
            page = 1
        self.tmdb_request = fetch_search(self.kwargs['type'], query, language, page)
        results = set_custom_backdrops(self.tmdb_request['results'], self.kwargs['type'])
        if self.kwargs['type'] == 'movies':
            results = self.tmdb_request['results'] = filter_obscure_movies(results)
        return results


class MediaFeatureApiView(generics.UpdateAPIView):
    serializer_class = MediaFeatureSerializer
    permission_classes = [CanRecommendMedia]

    def get_object(self):
        return get_or_fetch_media(self.request, self.kwargs['media_id'], self.kwargs['type'])


class MediasFeatureApiView(LangHistoryContext, generics.ListAPIView):
    serializer_class = MediaDetailSerializer

    def get_queryset(self):
        return Media.objects.filter(feature=True, type=self.kwargs['type']).order_by('-feature_at')


class MediaProgressApiView(generics.ListAPIView, generics.UpdateAPIView, generics.DestroyAPIView):
    serializer_class = MediaProgressSerializer

    def get_target(self):
        media = get_or_fetch_media(self.request, self.kwargs['media_id'], self.kwargs['type'])
        args = {
            'user': self.request.user,
            'media': media,
        }
        if media.type == 'series':
            data = self.request.data
            if not isinstance(data, Mapping) or data.get('season_number') is None or data.get('episode_number') is None:
                raise ValidationError()
            season = get_or_fetch_season(self.request, media, data['season_number'])
            try:
                args['episode'] = season.episodes.get(episode_number=data['episode_number'])
            except (Episode.DoesNotExist, ValueError):
                raise NotFound(MEDIA_NOT_FOUND.format(type='episode'))
        return args

    def get_object(self):
        # a media watched several times has one entry per view: the last one is the one displayed (MediaProgressMixin)
        obj = UserHistory.objects.filter(**self.get_target()).order_by('-updated_at').first()
        if obj is None:
            raise NotFound(PROGRESS_NOT_FOUND)
        return obj

    def update(self, request, *args, partial=False, **kwargs):
        # can call TMDB: before the transaction, that locks the view
        target = self.get_target()
        data = request.data
        if not isinstance(data, Mapping) or not (data.get('progress') or data.get('complete') or data.get('pourcent')):
            raise ValidationError()
        with transaction.atomic():
            # two saves at the same time (two devices, the end of the video): the second one waits for the first one
            obj = UserHistory.objects.select_for_update().filter(**target, complete=False).first()
            if obj is None and 'watched_minutes' in data:
                last_view = self.get_view_reopened(target, data, partial)
                if last_view is not None:
                    return Response({**self.get_serializer(last_view).data, 'finished': False})
            if obj is None:
                obj, _ = UserHistory.objects.select_for_update().get_or_create(**target, complete=False)
            minutes_before = obj.watched_minutes
            serializer = self.get_serializer(obj, data=data, partial=partial)
            serializer.is_valid(raise_exception=True)
            serializer.save()
        # an episode is being watched: a paused series is resumed. Not when it's marked as watched (null) or logged (a date)
        if target['media'].type == 'series' and 'watched_at' not in data:
            PausedSerie.objects.filter(user=request.user, media=target['media']).delete()
        if 'episode' in target and is_just_started(minutes_before, serializer.instance.watched_minutes):
            try:
                delete_previous_episode.delay(request.user.id, target['episode'].id)
            except OperationalError:
                # Redis is down: the episode is deleted later, like the other ones
                pass
        # finished: by this save, the player has nothing else to send
        return Response({**serializer.data, 'finished': serializer.instance.complete})

    def get_view_reopened(self, target, data, partial):
        """The last view when it's already finished and the video is not being watched again: nothing to save, it would be a duplicate."""
        last_view = UserHistory.objects.filter(**target, complete=True).order_by('-updated_at').first()
        if last_view is None:
            return None
        serializer = self.get_serializer(last_view, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        minutes, duration = serializer.validated_data['watched_minutes'], serializer.validated_data['duration']
        return None if is_rewatch(last_view, minutes, duration, 'episode' in target) else last_view

    def get_queryset(self):
        media = get_or_fetch_media(self.request, self.kwargs['media_id'], self.kwargs['type'])
        return UserHistory.objects.filter(user=self.request.user, media=media)


class MediaWatchlistApiView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        media = get_or_fetch_media(request, kwargs['media_id'], kwargs['type'])
        UserWatchlist.objects.get_or_create(user=request.user, media=media)
        return Response({'in_watchlist': True})

    def delete(self, request, *args, **kwargs):
        UserWatchlist.objects.filter(user=request.user, media__tmdb_id=kwargs['media_id'],
                                     media__type=kwargs['type']).delete()
        return Response({'in_watchlist': False})


def get_default_target(media, params):
    """A movie has one default torrent, a series one per episode."""
    if media.type != 'series':
        return {'media': media, 'season_number': None, 'episode_number': None}
    return {'media': media, 'season_number': to_int(params.get('season_number')),
            'episode_number': to_int(params.get('episode_number'))}


class MediaTorrentsApiView(generics.ListAPIView):
    serializer_class = MediaTorrentSerializer

    # the torrent to play, known once the list is
    selected = None

    def get_queryset(self):
        params = self.request.query_params
        torrents = get_or_fetch_torrent(self.request, **self.kwargs, season_number=params.get('season_number'),
                                        episode_number=params.get('episode_number'))
        # a whole season has no torrent to play: each episode has its own
        if torrents and (self.kwargs['type'] != 'series' or params.get('episode_number') is not None):
            target = get_default_target(torrents[0].media, params)
            if self.kwargs['type'] == 'series':
                remember_season(self.request, torrents, target['season_number'], target['episode_number'])
            # a stuck download would be chosen for being already started
            expire_inactive_downloads()
            self.selected = get_best_torrent(torrents, **target, excluded=params.get('exclude', '').split(','))
        return torrents

    def get_serializer_context(self):
        context = super().get_serializer_context()
        media = Media.objects.filter(tmdb_id=self.kwargs['media_id'], type=self.kwargs['type']).first()
        default = None
        if media is not None and (media.type != 'series' or self.request.query_params.get('episode_number') is not None):
            default = DefaultTorrent.objects.filter(**get_default_target(media, self.request.query_params)).first()
        context['default_torrent_id'] = default.torrent_id if default else None
        context['selected_torrent_id'] = self.selected.id if self.selected else None
        return context


class MediaDefaultTorrentApiView(generics.GenericAPIView):
    # the superusers have every permission
    permission_classes = [CanSetDefaultTorrent]

    def get_target(self):
        media = get_or_fetch_media(self.request, self.kwargs['media_id'], self.kwargs['type'])
        return get_default_target(media, self.request.query_params)

    def put(self, request, *args, **kwargs):
        target = self.get_target()
        torrent = Torrent.objects.filter(id=request.data.get('torrent_id'), media=target['media']).first()
        if torrent is None:
            raise NotFound(TORRENT_NOT_FOUND)
        DefaultTorrent.objects.update_or_create(**target, defaults={'torrent': torrent})
        return Response({'torrent_id': torrent.id, 'selected_id': torrent.id})

    def delete(self, request, *args, **kwargs):
        target = self.get_target()
        DefaultTorrent.objects.filter(**target).delete()
        torrents = get_or_fetch_torrent(request, **self.kwargs, season_number=target['season_number'], episode_number=target['episode_number'])
        # the automatic choice is back
        selected = get_best_torrent(torrents, **target)
        return Response({'torrent_id': None, 'selected_id': selected.id if selected else None})


class MediaTorrentRequestApiView(generics.GenericAPIView):
    """Asks for a movie or for a whole season of a series."""
    permission_classes = [IsAuthenticated]

    def get_target(self):
        media = get_or_fetch_media(self.request, self.kwargs['media_id'], self.kwargs['type'])
        season = None
        if media.type == 'series':
            season = get_or_fetch_season(self.request, media, to_int(self.request.query_params.get('season_number')))
        return {'user': self.request.user, 'media': media, 'season': season}

    def get(self, request, *args, **kwargs):
        # a request already made available is done: what is missing since then can be requested again
        return Response({'requested': TorrentRequest.objects.filter(**self.get_target(), available_at__isnull=True).exists()})

    def post(self, request, *args, **kwargs):
        target = self.get_target()
        if not TorrentRequest.objects.filter(**target).update(available_at=None):
            TorrentRequest.objects.create(**target)
        # it has to show up in "Continue watching" once available
        PausedSerie.objects.filter(user=request.user, media=target['media']).delete()
        return Response({'requested': True})

    def delete(self, request, *args, **kwargs):
        TorrentRequest.objects.filter(**self.get_target()).delete()
        return Response({'requested': False})


class MediaContinueWatchingApiView(generics.GenericAPIView):
    """Hides a requested media from "Continue watching": its requests are done, every season at once.
    The ones still waiting for a torrent are kept."""
    permission_classes = [IsAuthenticated]

    def delete(self, request, *args, **kwargs):
        TorrentRequest.objects.filter(user=request.user, media__tmdb_id=kwargs['media_id'], media__type=kwargs['type'],
                                      available_at__isnull=False).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MediaCollectionApiView(LangHistoryContext, generics.GenericAPIView):
    serializer_class = CollectionPartSerializer

    def get(self, request, *args, **kwargs):
        media = get_or_fetch_media(request, **kwargs)
        collection = get_media_collection(request, media)
        collection['parts'] = self.get_serializer(collection['parts'], many=True).data
        return Response(collection)


class MediasDirectStreamApiView(LangHistoryContext, generics.ListAPIView):
    serializer_class = MediaDirectStreamSerializer

    def get_queryset(self):
        return Media.objects.filter(type=self.kwargs['type'], torrents__downloaded__status='completed').annotate(
            last_watched_at=Max('torrents__downloaded__last_watched_at')).order_by('-last_watched_at')
