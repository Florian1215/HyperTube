import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('medias', '0001_initial'),
        ('users', '0006_letterboxd'),
    ]

    operations = [
        migrations.AddField(
            model_name='letterboxdaccount',
            name='watched_known_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='letterboxdaccount',
            name='watchlist_known_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name='LetterboxdFilm',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('watched', models.BooleanField(default=False)),
                ('in_watchlist', models.BooleanField(default=False)),
                ('log_done_at', models.DateTimeField(blank=True, null=True)),
                ('account', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='films', to='users.letterboxdaccount')),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='letterboxd_films', to='medias.media')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('account', 'media'), name='unique_letterboxd_film')],
            },
        ),
    ]
