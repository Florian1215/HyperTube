from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0007_letterboxd_films'),
    ]

    operations = [
        migrations.AddField(
            model_name='letterboxdaccount',
            name='matches',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
