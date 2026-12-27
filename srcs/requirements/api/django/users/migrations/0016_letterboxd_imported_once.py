from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0015_letterboxd_ratings'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='letterboxdaccount',
            name='opinions_known_at',
        ),
    ]
