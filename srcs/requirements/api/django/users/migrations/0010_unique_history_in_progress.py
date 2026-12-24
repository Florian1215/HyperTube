from django.db import migrations, models


def delete_duplicates(apps, schema_editor):
    """The views in progress saved twice at the same time: the last one updated is kept."""
    history = apps.get_model('users', 'UserHistory').objects
    seen, duplicates = set(), []
    rows = history.filter(complete=False).order_by('-updated_at', '-id').values_list('id', 'user_id', 'media_id', 'episode_id')
    for history_id, *target in rows:
        if tuple(target) in seen:
            duplicates.append(history_id)
        seen.add(tuple(target))
    history.filter(id__in=duplicates).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0009_letterboxd_shared_matches'),
    ]

    operations = [
        migrations.RunPython(delete_duplicates, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='userhistory',
            constraint=models.UniqueConstraint(condition=models.Q(('complete', False)), fields=('user', 'media', 'episode'),
                                               name='unique_history_in_progress', nulls_distinct=False),
        ),
    ]
