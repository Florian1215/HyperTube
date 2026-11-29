from django.db import migrations

import users.models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0004_user_block'),
    ]

    operations = [
        migrations.AlterModelManagers(
            name='user',
            managers=[
                ('objects', users.models.UserManager()),
            ],
        ),
    ]
