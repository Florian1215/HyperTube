from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0020_user_preload_videos'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='user',
            name='preload_videos',
        ),
    ]
