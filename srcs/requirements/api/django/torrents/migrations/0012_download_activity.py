import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0011_remove_api_key_from_errors'),
    ]

    operations = [
        migrations.AddField(
            model_name='downloadmedia',
            name='active_at',
            field=models.DateTimeField(default=django.utils.timezone.now),
        ),
        migrations.AddField(
            model_name='downloadmedia',
            name='job',
            field=models.CharField(blank=True, default='', max_length=32),
        ),
        migrations.AddField(
            model_name='downloadmedia',
            name='progress',
            field=models.FloatField(default=0),
        ),
    ]
