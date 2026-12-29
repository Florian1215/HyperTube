import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='Genre',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('genre_id', models.IntegerField()),
            ],
        ),
        migrations.CreateModel(
            name='Media',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('tmdb_id', models.IntegerField()),
                ('original_title', models.CharField()),
                ('year', models.CharField(max_length=4)),
                ('poster_url', models.URLField()),
                ('backdrop_url', models.URLField()),
                ('original_language', models.CharField(max_length=2)),
                ('rating', models.FloatField()),
                ('vote_count', models.IntegerField()),
                ('status', models.CharField()),
                ('release_date', models.CharField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('feature', models.BooleanField(default=False)),
                ('feature_at', models.DateTimeField(blank=True, null=True)),
                ('fetched_at', models.DateTimeField(blank=True, null=True)),
                ('backdrop_custom', models.BooleanField(default=False)),
                ('type', models.CharField(choices=[('movie', 'Movie'), ('series', 'Series')], max_length=10)),
                ('budget', models.BigIntegerField(default=None, null=True)),
                ('revenue', models.BigIntegerField(default=None, null=True)),
                ('production_countries', models.JSONField(blank=True, default=list)),
                ('production_companies', models.JSONField(blank=True, default=list)),
                ('runtime', models.IntegerField(default=None, null=True)),
                ('collection_id', models.IntegerField(default=None, null=True)),
                ('in_production', models.BooleanField(default=None, null=True)),
                ('end_date', models.CharField(default=None, null=True)),
                ('number_of_seasons', models.IntegerField(default=None, null=True)),
                ('number_of_episodes', models.IntegerField(default=None, null=True)),
                ('genres', models.ManyToManyField(blank=True, related_name='medias', to='medias.genre')),
            ],
            options={
                'permissions': [('can_recommend_medias', 'Can recommend movies or series')],
            },
        ),
        migrations.CreateModel(
            name='Crew',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('crew_id', models.IntegerField()),
                ('name', models.CharField()),
                ('picture', models.URLField()),
                ('job', models.CharField(default=None, null=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='crew', to='medias.media')),
            ],
        ),
        migrations.CreateModel(
            name='Cast',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('cast_id', models.IntegerField()),
                ('name', models.CharField()),
                ('picture', models.URLField()),
                ('character', models.CharField(default=None, null=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='cast', to='medias.media')),
            ],
        ),
        migrations.CreateModel(
            name='BackdropUrl',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('url', models.URLField()),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='backdrops_url', to='medias.media')),
            ],
        ),
        migrations.CreateModel(
            name='MediaLanguage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField()),
                ('summary', models.CharField()),
                ('lang', models.CharField(max_length=2)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='languages', to='medias.media')),
            ],
        ),
        migrations.AddConstraint(
            model_name='media',
            constraint=models.UniqueConstraint(fields=('tmdb_id', 'type'), name='unique_media'),
        ),
        migrations.AddConstraint(
            model_name='medialanguage',
            constraint=models.UniqueConstraint(fields=('media', 'lang'), name='unique_media_language'),
        ),
    ]
