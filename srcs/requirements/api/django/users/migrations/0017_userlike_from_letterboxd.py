from django.db import migrations, models
from django.db.models.functions import TruncSecond


def mark_imported(apps, schema_editor):
    apps.get_model('users', 'UserLike').objects.filter(created_at__minute=0, created_at__second=0,
                                                       created_at=TruncSecond('created_at')).update(from_letterboxd=True)
    apps.get_model('users', 'LetterboxdAccount').objects.update(seen_likes=[], seen_ratings=[])


class Migration(migrations.Migration):
    dependencies = [
        ('users', '0016_letterboxd_imported_once'),
    ]

    operations = [
        migrations.AddField(
            model_name='userlike',
            name='from_letterboxd',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(mark_imported, migrations.RunPython.noop),
    ]
