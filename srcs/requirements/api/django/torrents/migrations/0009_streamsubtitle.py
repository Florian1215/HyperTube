import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0008_torrent_file'),
    ]

    operations = [
        migrations.CreateModel(
            name='StreamSubtitle',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('stream_id', models.CharField()),
                ('file', models.CharField()),
                ('language', models.CharField(blank=True, max_length=3)),
                ('content', models.TextField(blank=True)),
                ('is_added', models.BooleanField(default=False)),
                ('offset', models.FloatField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('torrent', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='subtitles', to='torrents.torrent')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('stream_id', 'file'), name='unique_stream_subtitle')],
            },
        ),
    ]
