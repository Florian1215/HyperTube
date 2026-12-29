import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('medias', '0001_initial'),
        ('series', '0001_initial'),
    ]

    operations = [
        migrations.CreateModel(
            name='Torrent',
            fields=[
                ('id', models.CharField(primary_key=True, serialize=False)),
                ('season_number', models.IntegerField(default=None, null=True)),
                ('episode_number', models.IntegerField(default=None, null=True)),
                ('title', models.CharField()),
                ('url', models.URLField()),
                ('size', models.FloatField()),
                ('seeders', models.IntegerField()),
                ('peers', models.IntegerField()),
                ('quality', models.CharField()),
                ('language', models.CharField()),
                ('published_at', models.DateTimeField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('magnet', models.TextField(blank=True, null=True)),
                ('status', models.CharField(choices=[('not-downloaded', 'Not downloaded'), ('downloading', 'Downloading'), ('transcoding', 'Transcoding'), ('completed', 'Completed'), ('error', 'Error')], default='not-downloaded', max_length=20)),
                ('progress', models.FloatField(default=0)),
                ('output_file', models.CharField(blank=True, max_length=1000, null=True)),
                ('error', models.TextField(blank=True, null=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='torrents', to='medias.media')),
            ],
        ),
        migrations.CreateModel(
            name='DownloadMedia',
            fields=[
                ('id', models.CharField(primary_key=True, serialize=False)),
                ('language', models.CharField(default='', max_length=2)),
                ('status', models.CharField(choices=[('not-downloaded', 'Not downloaded'), ('downloading', 'Downloading'), ('transcoding', 'Transcoding'), ('completed', 'Completed'), ('error', 'Error')], default='downloading', max_length=20)),
                ('error', models.TextField(blank=True, null=True)),
                ('size', models.BigIntegerField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('last_watched_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('torrent', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='downloaded', to='torrents.torrent')),
            ],
        ),
        migrations.CreateModel(
            name='TorrentRequest',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('available_at', models.DateTimeField(blank=True, null=True)),
                ('episode', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='torrent_requests', to='series.episode')),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='torrent_requests', to='medias.media')),
            ],
        ),
    ]
