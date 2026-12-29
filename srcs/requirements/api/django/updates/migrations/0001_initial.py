import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='Update',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('version', models.CharField(max_length=50, unique=True)),
                ('published_at', models.DateTimeField(default=django.utils.timezone.now, help_text='Announced on the site for 7 days from this date.')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['-published_at'],
            },
        ),
        migrations.CreateModel(
            name='UpdateTranslation',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('lang', models.CharField(choices=[('fr', 'Français'), ('en', 'English'), ('de', 'Deutsch')], max_length=2)),
                ('content', models.TextField(help_text='Markdown: images and GIFs can be dropped or pasted in the editor.')),
                ('update', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='translations', to='updates.update')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=('update', 'lang'), name='unique_update_language')],
            },
        ),
    ]
