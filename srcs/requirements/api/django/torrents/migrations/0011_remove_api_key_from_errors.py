from django.db import migrations


def remove_api_key(apps, schema_editor):
    """The errors saved before had the url of the .torrent, with the C411 API key."""
    for name in ('Torrent', 'DownloadMedia'):
        apps.get_model('torrents', name).objects.filter(error__icontains='apikey').update(
            error='The .torrent file could not be downloaded.')


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0010_torrentrequest_season'),
    ]

    operations = [
        migrations.RunPython(remove_api_key, migrations.RunPython.noop),
    ]
