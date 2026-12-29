from dataclasses import dataclass

from config.cache import is_released
from series.models import Episode, Season
from users.models import UserHistory

RESUME = 'resume'
FOLLOWING = 'following'
MISSED = 'missed'
START = 'start'


@dataclass
class NextEpisode:
    reason: str
    season_number: int = 1
    episode_number: int = 1
    episode: Episode | None = None
    view: UserHistory | None = None


def get_series_views(serie, user):
    return list(UserHistory.objects.filter(user=user, media=serie, episode__isnull=False).select_related('episode__season'))


def is_special(episode):
    return episode.season.season_number < 1


def get_last_dated_view(views):
    views = [view for view in views if view.complete and view.watched_at and not is_special(view.episode)]
    return max(views, key=lambda view: (view.watched_at, view.episode.season.season_number, view.episode.episode_number), default=None)


def is_before(view, moment):
    return (view.watched_at or max(view.created_at, view.updated_at)) < moment


def get_started_view(views, last):
    started = max((view for view in views if not view.complete and view.progress > 0), key=lambda view: view.updated_at, default=None)
    if started is None or last and last.watched_at > started.updated_at:
        return None
    finished = [view for view in views if view.complete and view.episode_id == started.episode_id]
    return started if all(is_before(view, started.updated_at) for view in finished) else None


def get_ordered_episodes(serie):
    episodes = [(episode.season.season_number, episode.episode_number, episode)
                for episode in Episode.objects.filter(season__serie=serie, season__season_number__gte=1).select_related('season')]
    fetched = set(Season.objects.filter(serie=serie).values_list('season_number', flat=True))
    episodes += [(number, 1, None) for number in range(1, (serie.number_of_seasons or 0) + 1) if number not in fetched]
    return sorted(episodes, key=lambda episode: episode[:2])


def find_next_episode(serie, views):
    last = get_last_dated_view(views)
    started = get_started_view(views, last)
    if started:
        return NextEpisode(RESUME, started.episode.season.season_number, started.episode.episode_number, started.episode, started)

    episodes = get_ordered_episodes(serie)
    watched, in_progress = {}, {}
    for view in views:
        if view.complete:
            watched.setdefault(view.episode_id, []).append(view)
        else:
            in_progress[view.episode_id] = view

    def is_watched(episode):
        return episode is not None and episode.id in watched

    def choose(reason, item):
        season_number, episode_number, episode = item
        return NextEpisode(reason, season_number, episode_number, episode, in_progress.get(episode.id) if episode else None)

    positions = [index for index, (_, _, episode) in enumerate(episodes)
                 if (episode is not None and episode.id == last.episode_id if last else is_watched(episode))]
    if not positions:
        return choose(START, episodes[0]) if episodes else NextEpisode(START)
    following = episodes[positions[-1] + 1:]

    rewatch = last is not None and (last.rewatch or any(is_before(view, last.watched_at) for view in watched[last.episode_id]))
    for item in following:
        if not is_watched(item[2]) or rewatch and all(is_before(view, last.watched_at) for view in watched[item[2].id]):
            return choose(FOLLOWING, item)
    for item in episodes:
        if item[2] is not None and not is_watched(item[2]) and is_released(item[2].release_date):
            return choose(MISSED, item)
    return choose(START, episodes[0])


def get_next_episode(serie, user):
    if not user:
        return {'season_number': 1, 'episode_number': 1, 'progress': 0}
    following = find_next_episode(serie, get_series_views(serie, user))
    return {
        'season_number': following.season_number,
        'episode_number': following.episode_number,
        'progress': following.view.progress if following.view else 0,
    }
