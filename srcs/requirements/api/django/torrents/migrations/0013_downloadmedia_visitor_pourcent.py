from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0012_download_activity'),
    ]

    operations = [
        migrations.AddField(
            model_name='downloadmedia',
            name='visitor_pourcent',
            field=models.IntegerField(default=0),
        ),
    ]
