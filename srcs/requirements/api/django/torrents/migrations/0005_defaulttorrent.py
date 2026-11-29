import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('medias', '0001_initial'),
        ('torrents', '0004_delete_disc_image_torrents'),
    ]

    operations = [
        migrations.CreateModel(
            name='DefaultTorrent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('season_number', models.IntegerField(default=None, null=True)),
                ('episode_number', models.IntegerField(default=None, null=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='default_torrents', to='medias.media')),
                ('torrent', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='defaults', to='torrents.torrent')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('media', 'season_number', 'episode_number'), name='unique_default_torrent', nulls_distinct=False)],
            },
        ),
    ]
