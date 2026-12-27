from django.db import migrations, models


def forget_opinions(apps, schema_editor):
    """The accounts imported before the ratings were read don't have them: their export has to be sent again."""
    apps.get_model('users', 'LetterboxdAccount').objects.update(opinions_known_at=None)


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0014_user_rating'),
    ]

    operations = [
        migrations.AddField(
            model_name='letterboxdaccount',
            name='seen_ratings',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name='userrating',
            name='from_letterboxd',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(forget_opinions, migrations.RunPython.noop),
    ]
