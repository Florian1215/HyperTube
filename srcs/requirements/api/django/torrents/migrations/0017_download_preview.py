import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0016_mark_old_launches'),
    ]

    operations = [
        migrations.AddField(
            model_name='downloadmedia',
            name='is_preview',
            field=models.BooleanField(default=False),
        ),
        migrations.CreateModel(
            name='PreviewViewer',
            fields=[
                ('id', models.CharField(max_length=64, primary_key=True, serialize=False)),
                ('seen_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('download', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='viewers', to='torrents.downloadmedia')),
            ],
        ),
    ]
