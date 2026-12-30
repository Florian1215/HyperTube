from django.utils import timezone

MOVIE_CREDITS = 15 * 60
EPISODE_CREDITS = 3 * 60
CREDITS_SHARE = 0.15
WATCHED_SHARE = 0.9
REWATCH_MINUTES = 5
STARTED_MINUTES = 5
STARTED_SHARE = 0.2


def count_main_minutes(duration, is_episode):
    credits_duration = min(EPISODE_CREDITS if is_episode else MOVIE_CREDITS, duration * CREDITS_SHARE)
    return max(1, int((duration - credits_duration) // 60))


def is_entirely_watched(minutes, duration, is_episode):
    count = count_main_minutes(duration, is_episode)
    main = {minute for minute in minutes if minute < count}
    return count - 1 in main and len(main) >= count * WATCHED_SHARE


def count_started_minutes(duration):
    return max(1, min(STARTED_MINUTES, int(duration * STARTED_SHARE // 60)))


def is_just_started(before, after, duration):
    return len(before) < count_started_minutes(duration) <= len(after)


def is_rewatch(last_view, minutes, duration, is_episode):
    count = count_main_minutes(duration, is_episode)
    watched = len({minute for minute in minutes if minute < count})
    elapsed = (timezone.now() - last_view.updated_at).total_seconds() / 60
    return min(REWATCH_MINUTES, count) <= watched <= 2 * elapsed + 1
