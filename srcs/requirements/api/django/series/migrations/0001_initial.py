import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('medias', '0001_initial'),
    ]

    operations = [
        migrations.CreateModel(
            name='Season',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('season_number', models.IntegerField()),
                ('rating', models.FloatField()),
                ('release_date', models.CharField()),
                ('poster_url', models.URLField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('fetched_at', models.DateTimeField(blank=True, null=True)),
                ('serie', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='seasons', to='medias.media')),
            ],
            options={
                'ordering': ['season_number'],
            },
        ),
        migrations.CreateModel(
            name='Episode',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('episode_number', models.IntegerField()),
                ('episode_type', models.CharField(max_length=255)),
                ('runtime', models.IntegerField()),
                ('rating', models.FloatField()),
                ('release_date', models.CharField(blank=True)),
                ('poster_url', models.URLField(blank=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('serie', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='episodes', to='medias.media')),
                ('season', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='episodes', to='series.season')),
            ],
            options={
                'ordering': ['episode_number'],
            },
        ),
        migrations.CreateModel(
            name='SeasonLanguage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField()),
                ('overview', models.CharField()),
                ('lang', models.CharField(max_length=2)),
                ('season', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='languages', to='series.season')),
            ],
        ),
        migrations.CreateModel(
            name='EpisodeLanguage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField()),
                ('overview', models.CharField()),
                ('lang', models.CharField(max_length=2)),
                ('episode', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='languages', to='series.episode')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('episode', 'lang'), name='unique_episode_language')],
            },
        ),
        migrations.AddConstraint(
            model_name='season',
            constraint=models.UniqueConstraint(fields=('serie', 'season_number'), name='unique_serie_season'),
        ),
        migrations.AddConstraint(
            model_name='episode',
            constraint=models.UniqueConstraint(fields=('season', 'episode_number'), name='unique_episode_season'),
        ),
        migrations.AddConstraint(
            model_name='seasonlanguage',
            constraint=models.UniqueConstraint(fields=('season', 'lang'), name='unique_season_language'),
        ),
    ]
