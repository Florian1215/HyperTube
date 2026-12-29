import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('medias', '0001_initial'),
        ('users', '0012_paused_serie'),
    ]

    operations = [
        migrations.AddField(
            model_name='letterboxdaccount',
            name='opinions_known_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='letterboxdaccount',
            name='seen_likes',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name='letterboxdaccount',
            name='seen_reviews',
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.CreateModel(
            name='UserLike',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='likes', to='medias.media')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='likes', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('user', 'media'), name='unique_user_like')],
            },
        ),
    ]
