import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def share_choices(apps, schema_editor):
    match_model = apps.get_model('users', 'LetterboxdMatch')
    for account in apps.get_model('users', 'LetterboxdAccount').objects.exclude(matches={}):
        match_model.objects.bulk_create([
            match_model(user_id=account.user_id, film=film, type=match[0], tmdb_id=match[1])
            for film, match in account.matches.items() if match and len(film) <= 300
        ])


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0008_letterboxd_matches'),
    ]

    operations = [
        migrations.CreateModel(
            name='LetterboxdMatch',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('film', models.CharField(max_length=300)),
                ('type', models.CharField(choices=[('movies', 'Movie'), ('series', 'Series')], max_length=10)),
                ('tmdb_id', models.IntegerField()),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='letterboxd_matches', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'verbose_name_plural': 'letterboxd matches',
                'constraints': [models.UniqueConstraint(fields=('film', 'user'), name='unique_letterboxd_match')],
            },
        ),
        migrations.RunPython(share_choices, migrations.RunPython.noop),
    ]
