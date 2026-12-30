from django.db import migrations, models


def create_settings(apps, schema_editor):
    apps.get_model('torrents', 'DownloadSettings').objects.get_or_create(id=1)


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0017_download_preview'),
    ]

    operations = [
        migrations.CreateModel(
            name='DownloadSettings',
            fields=[
                ('id', models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ('automatic_download', models.BooleanField(default=True, help_text='Download the start of a video when its page is opened.')),
            ],
            options={
                'verbose_name': 'download settings',
                'verbose_name_plural': 'download settings',
            },
        ),
        migrations.RunPython(create_settings, migrations.RunPython.noop),
    ]
