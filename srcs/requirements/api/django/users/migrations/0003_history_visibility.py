from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0002_history_rewatch'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='history_visibility',
            field=models.CharField(choices=[('public', 'Everyone'), ('friends', 'Friends: users following each other'), ('private', 'Only the user')], default='public', max_length=10),
        ),
    ]
