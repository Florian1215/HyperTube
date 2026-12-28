from django.utils import timezone
from rest_framework import serializers

from config.tmdb_media import format_tmdb_image
from series.serializers import SmallEpisodeSerializer
from torrents.models import DownloadMedia, Torrent
from medias.fetch import get_or_fetch_media_lang
from medias.models import Media, Cast, Crew
from medias.next_episode import get_next_episode
from medias.progress import count_watched_serie_episodes, get_views, get_watched_by, MediaProgressMixin, MediaWatchlistMixin, \
    is_to_log_on_letterboxd, remove_watched_from_watchlist
from medias.watched_minutes import is_entirely_watched
from users.models import LETTERBOXD_OPINIONS, UserHistory, UserRating
from users.serializers import UserSerializer


class MediaTitleMixin(serializers.Serializer):
    id = serializers.CharField(source='tmdb_id')
    title = serializers.SerializerMethodField()
    summary = serializers.SerializerMethodField()

    def get_title(self, obj):
        return get_or_fetch_media_lang(obj, self.context['lang']).title

    def get_summary(self, obj):
        return get_or_fetch_media_lang(obj, self.context['lang']).summary


SMALL_MEDIA_FIELDS = [
    'id',
    'title',
    'year',
    'backdrop_url',
    'progress',
    'complete',
    'pourcent',
    'watched_at',
    'in_watchlist',
    'liked',
    'watch_state',
    'type'
]


class SmallMediaSerializer(MediaTitleMixin, MediaProgressMixin, MediaWatchlistMixin, serializers.ModelSerializer):
    class Meta:
        model = Media
        fields = SMALL_MEDIA_FIELDS


class MediaLibrarySerializer(SmallMediaSerializer):
    genres = serializers.SerializerMethodField()
    # the dates of the views of the user of the list, the last one first: null when it's unknown
    views = serializers.SerializerMethodField()
    # of the user of the list, null for a movie
    watched_episodes = serializers.SerializerMethodField()
    listed_at = serializers.DateTimeField(read_only=True)
    viewer_watched = serializers.BooleanField(read_only=True)
    # the stars given by the viewer, then the ones given by the user of the list
    user_rating = serializers.SerializerMethodField()
    owner_rating = serializers.SerializerMethodField()

    class Meta(SmallMediaSerializer.Meta):
        fields = SMALL_MEDIA_FIELDS + ['genres', 'rating', 'views', 'watched_episodes', 'number_of_episodes', 'listed_at', 'viewer_watched',
                                       'user_rating', 'owner_rating']

    @staticmethod
    def get_user_rating(obj):
        return obj.viewer_half_stars and obj.viewer_half_stars / 2

    @staticmethod
    def get_owner_rating(obj):
        return obj.owner_half_stars and obj.owner_half_stars / 2

    def get_views(self, obj):
        user = self.context['user_history']
        if not obj.history.filter(user=user, complete=True).exists():
            return []
        return get_views(obj, user)

    def get_watched_episodes(self, obj):
        return count_watched_serie_episodes(obj, self.context['user_history']) if obj.type == 'series' else None

    @staticmethod
    def get_genres(obj):
        return [g.genre_id for g in obj.genres.all()]


class MediaDirectStreamSerializer(SmallMediaSerializer):
    last_watched_at = serializers.DateTimeField(read_only=True)

    class Meta(SmallMediaSerializer.Meta):
        fields = SMALL_MEDIA_FIELDS + ['last_watched_at']


class MediaComingSoonSerializer(SmallMediaSerializer):
    release_date = serializers.CharField(source='coming_date')
    episode = SmallEpisodeSerializer(source='coming_episode')

    class Meta(SmallMediaSerializer.Meta):
        fields = SMALL_MEDIA_FIELDS + ['release_date', 'episode']


class MediaSerializer(MediaProgressMixin, MediaWatchlistMixin, serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    year = serializers.SerializerMethodField()
    poster_url = serializers.SerializerMethodField()
    backdrop_url = serializers.SerializerMethodField()
    genres = serializers.ListField(child=serializers.IntegerField(), source='genre_ids')
    rating = serializers.FloatField(source='vote_average')
    release_date = serializers.CharField()
    vote_count = serializers.IntegerField()
    type = serializers.SerializerMethodField()

    @staticmethod
    def get_year(obj):
        return obj['release_date'][:4]

    @staticmethod
    def get_poster_url(obj):
        return format_tmdb_image(obj['poster_path'], 'original')

    @staticmethod
    def get_backdrop_url(obj):
        return obj.get('backdrop_url') or format_tmdb_image(obj['backdrop_path'], 'original')

    @staticmethod
    def get_type(obj):
        if 'first_air_date' in obj:
            return 'series'
        return 'movies'


class CollectionPartSerializer(MediaSerializer):
    summary = serializers.CharField(source='overview')


class CastSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source='cast_id')

    class Meta:
        model = Cast
        fields = ['id', 'name', 'picture', 'character']


class CrewSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source='crew_id')

    class Meta:
        model = Crew
        fields = ['id', 'name', 'picture', 'job']


class MediaDetailSerializer(MediaTitleMixin, MediaProgressMixin, MediaWatchlistMixin, serializers.ModelSerializer):
    cast = CastSerializer(many=True)
    crew = CrewSerializer(many=True)
    genres = serializers.SerializerMethodField()
    backdrops_url = serializers.SerializerMethodField()
    next_episode = serializers.SerializerMethodField()
    watched_by = serializers.SerializerMethodField()
    to_log_on_letterboxd = serializers.SerializerMethodField()
    user_rating = serializers.SerializerMethodField()

    class Meta:
        model = Media
        fields = [
            'id',
            'title',
            'original_title',
            'original_language',
            'budget',
            'revenue',
            'production_countries',
            'production_companies',
            'year',
            'poster_url',
            'backdrop_url',
            'backdrops_url',
            'rating',
            'vote_count',
            'summary',
            'status',
            'release_date',
            'feature',
            'feature_at',
            'cast',
            'crew',
            'genres',
            'progress',
            'complete',
            'pourcent',
            'watched_at',
            'watched_by',
            'to_log_on_letterboxd',
            'in_watchlist',
            'liked',
            'user_rating',
            'watch_state',
            'type',

            'runtime',

            'in_production',
            'end_date',
            'number_of_seasons',
            'number_of_episodes',
            'next_episode'
        ]

    @staticmethod
    def get_genres(obj):
        return [g.genre_id for g in obj.genres.all()]

    @staticmethod
    def get_backdrops_url(obj):
        return [g.url for g in obj.backdrops_url.all()]

    def get_next_episode(self, obj):
        if obj.type != 'series':
            return None
        return get_next_episode(obj, self.context.get('user_history'))

    def get_watched_by(self, obj):
        if obj.type == 'series':
            return []
        return get_watched_by(self.context['request'].user, obj)

    def get_to_log_on_letterboxd(self, obj):
        return is_to_log_on_letterboxd(self.context['request'].user, obj)

    def get_user_rating(self, obj):
        user = self.context['request'].user
        rating = UserRating.objects.filter(user=user, media=obj, **LETTERBOXD_OPINIONS).first() if user.is_authenticated else None
        return rating and rating.half_stars / 2


class MediaFeatureSerializer(serializers.ModelSerializer):
    class Meta:
        model = Media
        fields = [
            'backdrop_url',
            'feature'
        ]

    def update(self, instance, validated_data):
        if 'feature' in validated_data:
            validated_data['feature_at'] = timezone.now()
        if validated_data.get('backdrop_url', instance.backdrop_url) != instance.backdrop_url:
            validated_data['backdrop_custom'] = True
        return super().update(instance, validated_data)


class MediaProgressSerializer(serializers.ModelSerializer):
    progress = serializers.IntegerField(min_value=0)
    pourcent = serializers.IntegerField(min_value=0, max_value=100)
    season_number = serializers.IntegerField(min_value=0, required=False)
    episode_number = serializers.IntegerField(min_value=0, required=False)
    rewatch = serializers.BooleanField(required=False)
    # sent by the players: every minute played since they were opened, and the length of the video in seconds
    watched_minutes = serializers.ListField(child=serializers.IntegerField(min_value=0, max_value=1439), max_length=1440, required=False, write_only=True)
    duration = serializers.IntegerField(min_value=1, required=False, write_only=True)

    class Meta:
        model = UserHistory
        fields = [
            'watched_minutes',
            'duration',
            'progress',
            'complete',
            'pourcent',
            'season_number',
            'episode_number',
            'watched_at',
            'rewatch'
        ]
        read_only_fields = [
            'season_number',
            'episode_number'
        ]

    def validate(self, attrs):
        if ('watched_minutes' in attrs) != ('duration' in attrs):
            raise serializers.ValidationError('watched_minutes and duration go together.')
        return attrs

    def update(self, instance, validated_data):
        rewatch = validated_data.pop('rewatch', False)
        duration = validated_data.pop('duration', None)
        if duration is not None:
            minutes = sorted({*instance.watched_minutes, *validated_data['watched_minutes']})
            validated_data['watched_minutes'] = minutes
            # the player says what was played, not whether it's enough
            validated_data['complete'] = is_entirely_watched(minutes, duration, instance.episode_id is not None)
            validated_data['pourcent'] = min(99, validated_data.get('pourcent', instance.pourcent))
        if validated_data.get('complete'):
            validated_data['pourcent'] = 100
            if 'watched_at' not in validated_data:
                validated_data['watched_at'] = timezone.now()
            if not instance.complete:
                validated_data['rewatch'] = rewatch or instance.has_been_watched_before()
        instance = super().update(instance, validated_data)
        if instance.complete:
            remove_watched_from_watchlist(instance.user, instance.media)
        return instance


class MediaHistorySerializer(MediaWatchlistMixin, serializers.ModelSerializer):
    id = serializers.IntegerField(source='media.tmdb_id')
    title = serializers.SerializerMethodField()
    year = serializers.CharField(source='media.year')
    backdrop_url = serializers.CharField(source='media.backdrop_url')
    episode = SmallEpisodeSerializer()
    type = serializers.CharField(source='media.type')
    rewatch = serializers.BooleanField()

    class Meta:
        model = UserHistory
        fields = SMALL_MEDIA_FIELDS + ['episode', 'rewatch']

    def get_title(self, obj):
        return get_or_fetch_media_lang(obj.media, self.context['lang']).title


class MediaContinueWatchingSerializer(MediaHistorySerializer):
    # there because its torrent was requested, not because it was started: it can be hidden
    requested = serializers.BooleanField()

    class Meta(MediaHistorySerializer.Meta):
        fields = MediaHistorySerializer.Meta.fields + ['requested']


class MediaActivitySerializer(MediaHistorySerializer):
    user = UserSerializer()
    progress = serializers.SerializerMethodField()
    complete = serializers.SerializerMethodField()
    pourcent = serializers.SerializerMethodField()
    has_comment = serializers.BooleanField(read_only=True, default=False)
    has_like = serializers.BooleanField(read_only=True, default=False)
    stars = serializers.SerializerMethodField()

    class Meta(MediaHistorySerializer.Meta):
        fields = MediaHistorySerializer.Meta.fields + ['user', 'has_comment', 'has_like', 'stars']

    @staticmethod
    def get_stars(obj):
        return obj.half_stars and obj.half_stars / 2

    def get_viewer_progress(self, obj, field, default):
        return MediaProgressMixin(context=self.context).get_progress_field(obj.media, field, default)

    def get_progress(self, obj):
        return self.get_viewer_progress(obj, 'progress', 0)

    def get_complete(self, obj):
        return self.get_viewer_progress(obj, 'complete', False)

    def get_pourcent(self, obj):
        return self.get_viewer_progress(obj, 'pourcent', 0)


class MediaTorrentSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    # a whole series pack is streamed like a season pack: one episode at a time
    is_season_pack = serializers.SerializerMethodField()
    is_complete_pack = serializers.BooleanField(read_only=True)
    # chosen by an admin
    is_default = serializers.SerializerMethodField()
    # the one to play unless the user picks another one: the choice of the admin, or the automatic one
    is_selected = serializers.SerializerMethodField()

    class Meta:
        model = Torrent
        fields = [
            'id',
            'title',
            'status',
            'size',
            'seeders',
            'peers',
            'quality',
            'language',
            'published_at',
            'is_season_pack',
            'is_complete_pack',
            'is_default',
            'is_selected',
        ]

    def get_is_default(self, obj):
        return obj.id == self.context.get('default_torrent_id')

    def get_is_selected(self, obj):
        return obj.id == self.context.get('selected_torrent_id')

    def get_is_season_pack(self, obj):
        return obj.is_season_pack or obj.is_complete_pack

    def get_status(self, obj):
        params = self.context['request'].query_params
        season_number, episode_number = params.get('season_number'), params.get('episode_number')
        if self.get_is_season_pack(obj) and (episode_number is None or (obj.is_complete_pack and season_number is None)):
            return 'not-downloaded'
        if 'downloads' not in self.context:
            self.context['downloads'] = dict(DownloadMedia.objects.filter(torrent__media=obj.media_id).values_list('id', 'status'))
        if self.get_is_season_pack(obj):
            season_number, episode_number = int(season_number) if obj.is_complete_pack else None, int(episode_number)
        return self.context['downloads'].get(obj.get_stream_id(episode_number, season_number), 'not-downloaded')
