from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0019_previewviewer_user'),
    ]

    operations = [
        migrations.DeleteModel(
            name='DownloadSettings',
        ),
    ]
