from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0018_userhistory_watched_minutes'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='show_own_activity',
            field=models.BooleanField(default=False),
        ),
    ]
