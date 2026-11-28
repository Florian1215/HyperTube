from django.db import migrations

DISC_IMAGE_REGEX = r'(^|[^A-Za-z0-9])(ISO|BDMV|VIDEO_TS)([^A-Za-z0-9]|$)'


def delete_disc_image_torrents(apps, schema_editor):
    """Disc images hold no streamable video file: their download always fails with 'File not found'."""
    Torrent = apps.get_model('torrents', 'Torrent')
    Torrent.objects.filter(title__iregex=DISC_IMAGE_REGEX).exclude(status__in=['downloading', 'transcoding', 'completed']).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('torrents', '0003_downloadmedia_requested_by'),
    ]

    operations = [
        migrations.RunPython(delete_disc_image_torrents, migrations.RunPython.noop),
    ]
