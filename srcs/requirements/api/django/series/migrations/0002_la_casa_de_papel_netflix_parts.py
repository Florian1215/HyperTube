"""La casa de papel goes from the 3 seasons of TMDB to the 5 parts of Netflix (see EPISODE_GROUPS).

The saved episodes are renumbered instead of being deleted: the history and the torrent requests of the users
stay linked to them. TMDB's season 1 (the Spanish cut: parts 1 and 2 in 9 + 6 episodes) does not match
Netflix's parts 1 and 2 (13 + 9 episodes): its episodes are spread over the parts, the first and the last episode
of a part staying the first and the last one. The names, the pictures and the missing episodes are fetched again
from TMDB the next time the seasons are asked."""
from datetime import datetime, timezone
from math import floor

from django.db import migrations

TMDB_ID = 71446
# TMDB season: [(first episode, last episode, Netflix part, episodes in the part)]
PARTS = {
    3: [(1, 10, 5, 10)],
    2: [(1, 8, 3, 8), (9, 16, 4, 8)],
    1: [(1, 9, 1, 13), (10, 15, 2, 9)],
}
OUTDATED = datetime(2000, 1, 1, tzinfo=timezone.utc)


def new_number(number, first, last, size):
    count = last - first + 1
    if count == size:
        return number - first + 1
    return floor((number - first) * (size - 1) / (count - 1)) + 1


def to_netflix_parts(apps, schema_editor):
    Media = apps.get_model('medias', 'Media')
    Season = apps.get_model('series', 'Season')
    SeasonLanguage = apps.get_model('series', 'SeasonLanguage')
    EpisodeLanguage = apps.get_model('series', 'EpisodeLanguage')
    DefaultTorrent = apps.get_model('torrents', 'DefaultTorrent')

    serie = Media.objects.filter(tmdb_id=TMDB_ID, type='series').first()
    if serie is None:
        return
    seasons = {season.season_number: season for season in Season.objects.filter(serie=serie)}
    # from the last season: a new number is never one of a season not moved yet
    for number, parts in sorted(PARTS.items(), reverse=True):
        season = seasons.get(number)
        if season is None:
            continue
        # the season becomes its first part, the other parts are new seasons
        first_part = parts[0][2]
        if first_part != number:
            Season.objects.filter(id=season.id).update(season_number=first_part)
        # with their old numbers: a moved episode is never moved again
        episodes = [(episode.episode_number, episode) for episode in season.episodes.order_by('-episode_number')]
        # from the last part: its episodes leave the season before the first part's ones get bigger numbers
        for first, last, part_number, size in reversed(parts):
            if part_number == first_part:
                part = season
            else:
                part, _ = Season.objects.get_or_create(serie=serie, season_number=part_number, defaults={
                    'rating': season.rating,
                    'release_date': season.release_date,
                    'poster_url': season.poster_url,
                })
            # from the last episode: the new numbers are never smaller, they never meet one not moved yet
            for number_before, episode in episodes:
                if first <= number_before <= last:
                    episode.episode_number = new_number(number_before, first, last, size)
                    episode.season = part
                    episode.save(update_fields=['episode_number', 'season'])

    SeasonLanguage.objects.filter(season__serie=serie).delete()
    EpisodeLanguage.objects.filter(episode__serie=serie).delete()
    Season.objects.filter(serie=serie).update(fetched_at=OUTDATED)
    Media.objects.filter(id=serie.id).update(number_of_seasons=5, number_of_episodes=48, fetched_at=OUTDATED)
    # chosen by the admins for the old numbers
    DefaultTorrent.objects.filter(media=serie, season_number__isnull=False).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('medias', '0001_initial'),
        ('series', '0001_initial'),
        ('torrents', '0008_torrent_file'),
    ]

    operations = [
        migrations.RunPython(to_netflix_parts, migrations.RunPython.noop),
    ]
