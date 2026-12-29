import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='People',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('tmdb_id', models.IntegerField(unique=True)),
                ('name', models.CharField(max_length=255)),
                ('profile_path', models.CharField(default=None, null=True)),
                ('department', models.CharField(default=None, null=True)),
                ('birthday', models.CharField(default=None, null=True)),
                ('deathday', models.CharField(default=None, null=True)),
                ('place_of_birth', models.CharField(default=None, null=True)),
                ('medias', models.JSONField(blank=True, default=list)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
        ),
        migrations.CreateModel(
            name='PeopleLanguage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('lang', models.CharField(max_length=2)),
                ('biography', models.TextField(blank=True, default='')),
                ('credits', models.JSONField(blank=True, default=dict)),
                ('people', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='languages', to='people.people')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('people', 'lang'), name='unique_people_language')],
            },
        ),
    ]
