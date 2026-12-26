import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('medias', '0001_initial'),
        ('users', '0011_user_sessions'),
    ]

    operations = [
        migrations.CreateModel(
            name='PausedSerie',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('media', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='paused', to='medias.media')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='paused_series', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('user', 'media'), name='unique_paused_serie')],
            },
        ),
    ]
