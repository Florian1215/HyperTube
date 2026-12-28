"""When a video counts as watched: its minutes were really played, one by one. Reaching the end by moving in the video is not enough.

The players send every minute played since they were opened, the view keeps the ones of all the sessions (UserHistory.watched_minutes)."""
from django.utils import timezone

# the credits: at most this long in seconds, and this share of the video
MOVIE_CREDITS = 15 * 60
EPISODE_CREDITS = 3 * 60
CREDITS_SHARE = 0.15
# the share of the minutes before the credits to watch: an intro or a scene can be skipped
WATCHED_SHARE = 0.9
# a video already watched is watched again from this number of minutes, before it only was reopened (to see the credits, a scene...)
REWATCH_MINUTES = 5
# an episode is really started from this number of minutes: the one before is deleted (torrents.tasks.delete_previous_episode)
STARTED_MINUTES = 5


def count_main_minutes(duration, is_episode):
    """The minutes before the credits."""
    credits_duration = min(EPISODE_CREDITS if is_episode else MOVIE_CREDITS, duration * CREDITS_SHARE)
    return max(1, int((duration - credits_duration) // 60))


def is_entirely_watched(minutes, duration, is_episode):
    count = count_main_minutes(duration, is_episode)
    main = {minute for minute in minutes if minute < count}
    # the last one too: someone still in the middle of the last scenes didn't finish
    return count - 1 in main and len(main) >= count * WATCHED_SHARE


def is_just_started(before, after):
    """Whether these minutes are the ones that make the difference between a video opened and one really being watched."""
    return len(before) < STARTED_MINUTES <= len(after)


def is_rewatch(last_view, minutes, duration, is_episode):
    """last_view: the finished one. The minutes can also be the ones of this view, sent again late: more than the time since then allows."""
    count = count_main_minutes(duration, is_episode)
    watched = len({minute for minute in minutes if minute < count})
    elapsed = (timezone.now() - last_view.updated_at).total_seconds() / 60
    # some players can play at twice the speed
    return min(REWATCH_MINUTES, count) <= watched <= 2 * elapsed + 1
