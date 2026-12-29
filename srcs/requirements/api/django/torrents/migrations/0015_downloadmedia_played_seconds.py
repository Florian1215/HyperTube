from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0014_downloadmedia_launch'),
    ]

    operations = [
        migrations.AddField(
            model_name='downloadmedia',
            name='played_seconds',
            field=models.IntegerField(blank=True, null=True),
        ),
    ]
