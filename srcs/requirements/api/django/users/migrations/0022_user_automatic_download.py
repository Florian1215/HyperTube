from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0021_remove_user_preload_videos'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='automatic_download',
            field=models.BooleanField(default=True, help_text='Download the start of a video when this user opens its page.'),
        ),
    ]
