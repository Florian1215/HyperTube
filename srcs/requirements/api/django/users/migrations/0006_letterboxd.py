import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0005_user_case_insensitive_manager'),
    ]

    operations = [
        migrations.AddField(
            model_name='userhistory',
            name='letterboxd_date',
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='userhistory',
            name='letterboxd_id',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.CreateModel(
            name='LetterboxdAccount',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('username', models.CharField(max_length=32)),
                ('seen_ids', models.JSONField(blank=True, default=list)),
                ('synced_at', models.DateTimeField(blank=True, null=True)),
                ('status', models.CharField(choices=[('idle', 'Idle'), ('importing', 'Importing'), ('error', 'Error')], default='idle', max_length=10)),
                ('done', models.IntegerField(default=0)),
                ('total', models.IntegerField(default=0)),
                ('not_found', models.JSONField(blank=True, default=list)),
                ('imported_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='letterboxd', to=settings.AUTH_USER_MODEL)),
            ],
        ),
    ]
