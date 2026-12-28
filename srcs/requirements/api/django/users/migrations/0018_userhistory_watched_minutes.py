from datetime import timedelta

from django.db import migrations, models


def fill_views_in_progress(apps, schema_editor):
    """What was played before is not known: everything until the position, for the videos started to be finished normally."""
    for view in apps.get_model('users', 'UserHistory').objects.filter(complete=False, progress__gt=0).iterator():
        view.watched_minutes = list(range(min(view.progress // 60, 1440)))
        view.save(update_fields=['watched_minutes'])


def delete_false_rewatches(apps, schema_editor):
    """The views added by reopening a video near its end, once it was already watched: finished in less than half of the time needed
    (the players saved nothing during the first 5 minutes, and finished the view 15 minutes before the end, 3 for an episode).
    The first view is always kept, like the ones without a playback (marked as watched, logged) or linked to Letterboxd."""
    history = apps.get_model('users', 'UserHistory').objects
    duplicates = []
    views = history.filter(complete=True, progress__gt=0, watched_at__isnull=False, letterboxd_date__isnull=True, letterboxd_id='')
    for view in views.select_related('media', 'episode').iterator():
        runtime = (view.episode.runtime if view.episode_id else view.media.runtime) or 0
        needed = timedelta(minutes=runtime - 5 - (3 if view.episode_id else 15))
        if view.watched_at - view.created_at >= needed / 2:
            continue
        if history.filter(user=view.user_id, media=view.media_id, episode=view.episode_id, complete=True, id__lt=view.id).exists():
            duplicates.append(view.id)
    history.filter(id__in=duplicates).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0017_userlike_from_letterboxd'),
        ('medias', '0001_initial'),
        ('series', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='userhistory',
            name='watched_minutes',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.RunPython(fill_views_in_progress, migrations.RunPython.noop),
        migrations.RunPython(delete_false_rewatches, migrations.RunPython.noop),
    ]
