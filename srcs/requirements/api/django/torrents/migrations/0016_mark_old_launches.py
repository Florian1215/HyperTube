from django.db import migrations


def mark_old_launches(apps, schema_editor):
    apps.get_model('torrents', 'DownloadMedia').objects.filter(
        launched_at__isnull=False, played_seconds__isnull=True).update(played_seconds=0)


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0015_downloadmedia_played_seconds'),
    ]

    operations = [
        migrations.RunPython(mark_old_launches, migrations.RunPython.noop),
    ]
