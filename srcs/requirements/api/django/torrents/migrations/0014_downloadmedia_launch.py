from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('torrents', '0013_downloadmedia_visitor_pourcent'),
    ]

    operations = [
        migrations.AddField(
            model_name='downloadmedia',
            name='asked_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='downloadmedia',
            name='launched_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='downloadmedia',
            name='waited_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='downloadmedia',
            name='waiting_since',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
