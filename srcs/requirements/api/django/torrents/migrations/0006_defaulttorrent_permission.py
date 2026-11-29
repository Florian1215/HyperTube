from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0005_defaulttorrent'),
    ]

    operations = [
        migrations.AlterModelOptions(
            name='defaulttorrent',
            options={'permissions': [('can_set_default_torrent', 'Can choose the default torrent of a movie or an episode')]},
        ),
    ]
