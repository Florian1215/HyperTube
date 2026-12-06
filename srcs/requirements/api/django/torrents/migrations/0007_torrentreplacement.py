import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0006_defaulttorrent_permission'),
    ]

    operations = [
        migrations.CreateModel(
            name='TorrentReplacement',
            fields=[
                ('old_stream_id', models.CharField(primary_key=True, serialize=False)),
                ('old_torrent_id', models.CharField(db_index=True)),
                ('season_number', models.IntegerField(default=None, null=True)),
                ('episode_number', models.IntegerField(default=None, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('download', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='replaces', to='torrents.downloadmedia')),
            ],
        ),
    ]
