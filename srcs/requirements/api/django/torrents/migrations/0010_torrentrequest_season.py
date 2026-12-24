import django.db.models.deletion
from django.db import migrations, models


def episodes_to_seasons(apps, schema_editor):
    """The episodes a user asked for become one request of their season: it's still waiting if one of them is."""
    TorrentRequest = apps.get_model('torrents', 'TorrentRequest')
    kept = {}
    for request in TorrentRequest.objects.filter(episode__isnull=False).select_related('episode').order_by('created_at', 'id'):
        key = (request.user_id, request.episode.season_id)
        first = kept.get(key)
        if first is None:
            kept[key] = request
            request.season_id = request.episode.season_id
            request.save(update_fields=['season'])
            continue
        if first.available_at is not None and (request.available_at is None or request.available_at > first.available_at):
            first.available_at = request.available_at
            first.save(update_fields=['available_at'])
        request.delete()


def seasons_to_episodes(apps, schema_editor):
    TorrentRequest = apps.get_model('torrents', 'TorrentRequest')
    Episode = apps.get_model('series', 'Episode')
    for request in TorrentRequest.objects.filter(season__isnull=False):
        request.episode = Episode.objects.filter(season=request.season_id).order_by('episode_number').first()
        if request.episode is None:
            request.delete()
        else:
            request.save(update_fields=['episode'])


class Migration(migrations.Migration):
    # PostgreSQL refuses to alter a table whose rows were changed in the same transaction
    atomic = False

    dependencies = [
        ('series', '0001_initial'),
        ('torrents', '0009_streamsubtitle'),
    ]

    operations = [
        migrations.AddField(
            model_name='torrentrequest',
            name='season',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='torrent_requests', to='series.season'),
        ),
        migrations.RunPython(episodes_to_seasons, seasons_to_episodes, atomic=True),
        migrations.RemoveField(
            model_name='torrentrequest',
            name='episode',
        ),
    ]
