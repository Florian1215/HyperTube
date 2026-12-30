from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0019_user_show_own_activity'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='preload_videos',
            field=models.BooleanField(default=True),
        ),
    ]
