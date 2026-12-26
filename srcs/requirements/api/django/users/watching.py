from copy import copy
from datetime import date, datetime, timezone

from django.db.models import Q
from rest_framework.exceptions import APIException

from config.cache import is_released
from medias.fetch import get_or_fetch_media
from medias.models import Media
from medias.next_episode import FOLLOWING, find_next_episode, get_last_dated_view, get_started_view
from series.models import Episode
from series.fetch import get_or_fetch_season
from torrents.models import TorrentRequest
from users.models import PausedSerie, UserHistory


def get_next_released_episode(request, serie, views):
    """The rule of the page of the series (medias/next_episode.py), once its seasons are up to date."""
    try:
        serie = get_or_fetch_media(request, serie.tmdb_id, 'series')
        # the episodes released since are in the season of the last one watched, or in the next one
        last = get_last_dated_view(views) or max(
            (view for view in views if view.complete), default=None,
            key=lambda view: (view.episode.season.season_number, view.episode.episode_number))
        if last is None:
            return None
        fetched = {last.episode.season.season_number}
        get_or_fetch_season(request, serie, last.episode.season.season_number)
        while (following := find_next_episode(serie, views)).reason == FOLLOWING and following.season_number not in fetched:
            fetched.add(following.season_number)
            get_or_fetch_season(request, serie, following.season_number)
    except APIException:
        return None
    if following.reason != FOLLOWING or following.episode is None or not is_released(following.episode.release_date):
        return None
    return following


def get_continue_watching(request, user_id):
    paused = PausedSerie.objects.filter(user=user_id).values('media')
    histories = {}
    for history in UserHistory.objects.filter(user=user_id).exclude(media__in=paused).select_related(
            'media', 'episode__season').order_by('-updated_at'):
        histories.setdefault(history.media_id, []).append(history)
    items = []
    for views in histories.values():
        history = views[0]
        date = history.updated_at
        if history.media.type == 'series':
            serie = history.media
            views = [view for view in views if view.episode_id]
            history = get_started_view(views, get_last_dated_view(views))
            if history is None:
                following = get_next_released_episode(request, serie, views)
                if following is None:
                    continue
                released_at = datetime.fromisoformat(following.episode.release_date[:10]).replace(tzinfo=timezone.utc)
                date = max(date, released_at)
                history = following.view or UserHistory(user_id=user_id, media=serie, episode=following.episode)
        elif history.complete or history.progress <= 0:
            continue
        history.rewatch = False
        history.requested = False
        items.append((date, history))
    watching = {history.media_id for _, history in items}
    requests = TorrentRequest.objects.filter(user=user_id, available_at__isnull=False).exclude(media__in=paused)
    for torrent_request in requests.select_related('user', 'media', 'season').order_by('-available_at'):
        if torrent_request.media_id in watching:
            continue
        episode = torrent_request.get_next_episode() if torrent_request.season else None
        if torrent_request.season and episode is None:
            # the user already watched every released episode
            continue
        watching.add(torrent_request.media_id)
        history = UserHistory(user_id=user_id, media=torrent_request.media, episode=episode)
        history.rewatch = False
        # only the user who asked can hide it
        history.requested = request.user.id == user_id
        items.append((torrent_request.available_at, history))
    items.sort(key=lambda item: item[0], reverse=True)
    return [history for _, history in items]


def get_coming_soon(request, user_id):
    today = date.today().isoformat()
    followed = Media.objects.filter(Q(watchlist__user=user_id) | Q(type='series', history__user=user_id)).exclude(paused__user=user_id).distinct()
    items = []
    for media in followed:
        if media.type == 'movies' and media.release_date and media.release_date <= today:
            continue
        if media.type == 'series' and media.in_production is False:
            continue
        try:
            media = get_or_fetch_media(request, media.tmdb_id, media.type)
            if media.type == 'series' and media.number_of_seasons:
                get_or_fetch_season(request, media, media.number_of_seasons)
        except APIException:
            pass
        if media.type == 'series':
            episodes = Episode.objects.filter(serie=media, release_date__gt=today, season__season_number__gte=1)
            for episode in episodes.select_related('season').order_by('season__season_number', 'episode_number'):
                item = copy(media)
                item.coming_episode, item.coming_date = episode, episode.release_date
                items.append(item)
        elif media.release_date > today:
            media.coming_episode, media.coming_date = None, media.release_date
            items.append(media)
    items.sort(key=lambda media: media.coming_date)
    return items
