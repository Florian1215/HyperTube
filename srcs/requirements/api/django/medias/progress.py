from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from comments.models import Comment
from medias.models import Media
from users.models import LetterboxdAccount, PausedSerie, User, UserFollow, UserHistory, UserLike, UserWatchlist
from users.library import watched_by
from users.serializers import UserSerializer
from users.visibility import history_visible

# how long the button to log a finished movie on Letterboxd stays on its page
LETTERBOXD_LOG_DELAY = timedelta(days=7)


def get_progress_ratio(watched, total):
    if total and watched >= total:
        return {'complete': True, 'pourcent': 100}
    return {'complete': False, 'pourcent': int(100 * watched / total) if total else 0}


def count_watched_episodes(user, **filters):
    return UserHistory.objects.filter(user=user, complete=True, **filters).values('episode').distinct().count()


def count_watched_serie_episodes(serie, user):
    """Without the specials, that number_of_episodes doesn't count either."""
    return count_watched_episodes(user, media=serie, episode__season__season_number__gte=1)


def get_views(media, user):
    history = UserHistory.objects.filter(user=user, media=media, complete=True).order_by('id')
    if media.type != 'series':
        return [h.watched_at for h in reversed(history)]
    episodes = {}
    for h in history.filter(episode__season__season_number__gte=1):
        episodes.setdefault(h.episode_id, []).append(h.watched_at)
    if not media.number_of_episodes or len(episodes) < media.number_of_episodes:
        return [max((h.watched_at for h in history if h.watched_at), default=None)]
    count = min(len(dates) for dates in episodes.values())
    views = [max((dates[i] for dates in episodes.values() if dates[i]), default=None) for i in range(count)]
    return views[::-1]


def get_watched_by(viewer, media):
    if not viewer.is_authenticated:
        return []
    users = User.objects.filter(Q(id=viewer.id) | Q(followers__follower=viewer), history_visible(viewer), history__media=media,
                                history__complete=True).distinct().order_by('username')
    commented, liked = get_commenters(media, users), get_likers(media, users)
    res = []
    for watcher in users:
        views = get_views(media, watcher)
        res.append({**UserSerializer(watcher).data, 'watch_count': len(views), 'views': views, 'has_comment': watcher.id in commented,
                    'has_like': watcher.id in liked})
    return res


def get_commenters(media, users):
    """The ids of the users who commented the media (the whole series for an episode), whenever it was."""
    return set(Comment.objects.filter(media=media, user__in=users).values_list('user_id', flat=True))


def get_likers(media, users):
    """The same for the ones who liked it."""
    return set(UserLike.objects.filter(media=media, user__in=users).values_list('user_id', flat=True))


def get_season_watched_by(viewer, season):
    if not viewer.is_authenticated:
        return {}
    followed = UserFollow.objects.filter(follower=viewer).values('followed')
    history = UserHistory.objects.filter(
        Q(user=viewer) | Q(user__in=followed), history_visible(viewer, 'user'), episode__season=season, complete=True
    ).select_related('user').order_by('user__username', '-id')
    views = {}
    for h in history:
        views.setdefault(h.episode_id, {}).setdefault(h.user, []).append(h.watched_at)
    users = {h.user_id for h in history}
    commented, liked = get_commenters(season.serie_id, users), get_likers(season.serie_id, users)
    return {episode_id: [{**UserSerializer(user).data, 'watch_count': len(dates), 'views': dates, 'has_comment': user.id in commented,
                          'has_like': user.id in liked}
                         for user, dates in users.items()] for episode_id, users in views.items()}


def get_season_progress(season, user):
    return get_progress_ratio(count_watched_episodes(user, episode__season=season), season.episodes.count())


def get_serie_progress(serie, user):
    res = {'progress': 0, 'complete': False, 'pourcent': 0, 'watched_at': None}
    last = UserHistory.objects.filter(user=user, media=serie).order_by('-updated_at').first()
    if last is None:
        return res
    res['progress'] = last.progress
    res['watched_at'] = last.watched_at
    res.update(get_progress_ratio(count_watched_serie_episodes(serie, user), serie.number_of_episodes))
    return res


def is_to_log_on_letterboxd(user, media):
    """The movie was finished these last days, and its view is not on Letterboxd yet."""
    if not user.is_authenticated or media.type != 'movies' or not LetterboxdAccount.objects.filter(user=user).exists():
        return False
    last = UserHistory.objects.filter(user=user, media=media, complete=True, watched_at__isnull=False).order_by('-watched_at').first()
    return last is not None and last.letterboxd_date is None and last.watched_at > timezone.now() - LETTERBOXD_LOG_DELAY


def remove_watched_from_watchlist(user, media):
    if media.type == 'series' and not get_serie_progress(media, user)['complete']:
        return
    UserWatchlist.objects.filter(user=user, media=media).delete()


def has_watched(user, media):
    """At least once, or an episode of the series: what is needed to like it."""
    return UserHistory.objects.filter(user=user, media=media, complete=True).exists()


def get_watch_states(user):
    """{tmdb_id: 'watching' or 'paused'} of the series the user follows. One entirely watched that won't have other episodes has none."""
    started = Media.objects.filter(type='series', history__user=user).annotate(watched=watched_by(user)).exclude(watched=True, in_production=False)
    states = dict.fromkeys(started.values_list('tmdb_id', flat=True), 'watching')
    states.update(dict.fromkeys(PausedSerie.objects.filter(user=user).values_list('media__tmdb_id', flat=True), 'paused'))
    return states


class MediaProgressMixin(serializers.Serializer):
    progress = serializers.SerializerMethodField()
    complete = serializers.SerializerMethodField()
    pourcent = serializers.SerializerMethodField()
    watched_at = serializers.SerializerMethodField()

    @staticmethod
    def get_media_type(obj):
        if type(obj) is dict:
            return 'series' if 'first_air_date' in obj else 'movies'
        return getattr(obj, 'type', None)

    def get_history(self, obj):
        try:
            if self.context['user_history']:
                if type(obj) is dict:
                    res = UserHistory.objects.filter(media__tmdb_id=obj['id'], media__type=self.get_media_type(obj),
                                                     user=self.context['user_history'])
                else:
                    res = obj.history.filter(user=self.context['user_history'])
                return res.order_by('-updated_at').first()
        except UserHistory.DoesNotExist:
            pass
        return None

    def get_progress_field(self, obj, field, default):
        if self.context['user_history'] and self.get_media_type(obj) == 'series':
            if type(obj) is dict:
                obj = Media.objects.filter(tmdb_id=obj['id'], type='series').first()
            if obj is None:
                return default
            return get_serie_progress(obj, self.context['user_history'])[field]
        h = self.get_history(obj)
        return getattr(h, field) if h else default

    def get_progress(self, obj):
        return self.get_progress_field(obj, 'progress', 0)

    def get_complete(self, obj):
        return self.get_progress_field(obj, 'complete', False)

    def get_pourcent(self, obj):
        return self.get_progress_field(obj, 'pourcent', 0)

    def get_watched_at(self, obj):
        return self.get_progress_field(obj, 'watched_at', None)


class MediaWatchlistMixin(serializers.Serializer):
    in_watchlist = serializers.SerializerMethodField()
    liked = serializers.SerializerMethodField()
    seen = serializers.SerializerMethodField()
    # 'watching' or 'paused', null for a movie or a series that the user doesn't follow
    watch_state = serializers.SerializerMethodField()

    def get_watch_state(self, obj):
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return None
        media = obj if type(obj) is dict else getattr(obj, 'media', obj)
        if MediaProgressMixin.get_media_type(media) != 'series':
            return None
        if 'watch_states' not in self.context:
            self.context['watch_states'] = get_watch_states(request.user)
        return self.context['watch_states'].get(media['id'] if type(media) is dict else media.tmdb_id)

    def is_in_list(self, obj, name, model, **filters):
        """name: the key of the context where the medias of the user are kept, for the other ones to serialize."""
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return False
        if name not in self.context:
            self.context[name] = set(model.objects.filter(user=request.user, **filters).values_list('media__type', 'media__tmdb_id'))
        if type(obj) is dict:
            return (MediaProgressMixin.get_media_type(obj), obj['id']) in self.context[name]
        media = getattr(obj, 'media', obj)
        return (media.type, media.tmdb_id) in self.context[name]

    def get_in_watchlist(self, obj):
        return self.is_in_list(obj, 'watchlist', UserWatchlist)

    def get_liked(self, obj):
        return self.is_in_list(obj, 'likes', UserLike)

    def get_seen(self, obj):
        return self.is_in_list(obj, 'watched', UserHistory, complete=True)
