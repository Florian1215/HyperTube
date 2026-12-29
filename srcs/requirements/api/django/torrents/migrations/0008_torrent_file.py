from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0007_torrentreplacement'),
    ]

    operations = [
        migrations.AddField(
            model_name='torrent',
            name='file',
            field=models.BinaryField(null=True),
        ),
        migrations.AlterField(
            model_name='torrent',
            name='url',
            field=models.URLField(blank=True),
        ),
    ]
