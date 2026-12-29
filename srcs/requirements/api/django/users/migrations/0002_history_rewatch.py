from django.db import migrations, models
from django.db.models import Exists, OuterRef, Q


def set_rewatch(apps, schema_editor):
    UserHistory = apps.get_model('users', 'UserHistory')
    earlier = UserHistory.objects.filter(
        Q(episode=OuterRef('episode')) | Q(episode__isnull=True),
        user=OuterRef('user'), media=OuterRef('media'), complete=True, id__lt=OuterRef('id'),
    )
    rewatches = UserHistory.objects.filter(complete=True).filter(Exists(earlier))
    UserHistory.objects.filter(id__in=rewatches.values('id')).update(rewatch=True)


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='userhistory',
            name='rewatch',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(set_rewatch, migrations.RunPython.noop),
    ]
