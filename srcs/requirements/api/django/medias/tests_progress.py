from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from medias.models import Media
from users.models import User, UserHistory


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class ProgressTests(TransactionTestCase):
    def setUp(self):
        self.user = User.objects.create_user('user')
        self.media = Media.objects.create(type='movies', tmdb_id=1, original_title='Movie', year='2025', release_date='2025-12-31', rating=8,
                                          vote_count=8, status='Released', original_language='en', runtime=110, fetched_at=timezone.now(),
                                          collection_id=0)
        self.media.languages.create(lang='en', title='Movie', summary='')

    def save(self, data):
        client = APIClient()
        client.force_authenticate(self.user)
        try:
            return client.put('/api/v1/movies/1/progress/', data, format='json').status_code
        finally:
            connection.close()

    def save_together(self, *bodies):
        with ThreadPoolExecutor(len(bodies)) as executor:
            return list(executor.map(self.save, bodies))

    def test_saves_at_the_same_time(self):
        for _ in range(15):
            UserHistory.objects.all().delete()
            self.assertEqual(self.save_together(*[{'progress': n, 'pourcent': n} for n in range(1, 6)]), [200] * 5)
            self.assertEqual(UserHistory.objects.count(), 1)

    def test_end_of_the_video(self):
        """The view finished stays finished, whatever the saves at the same time."""
        for _ in range(15):
            UserHistory.objects.all().delete()
            self.save({'progress': 10, 'pourcent': 90})
            codes = self.save_together({'progress': 11, 'pourcent': 100, 'complete': True}, *[{'progress': 10, 'pourcent': 90}] * 3)
            self.assertEqual(codes, [200] * 4)
            self.assertEqual(UserHistory.objects.filter(complete=True).count(), 1)
            self.assertLessEqual(UserHistory.objects.filter(complete=False).count(), 1)

    def test_invalid_save_creates_nothing(self):
        self.assertEqual(self.save({'progress': 10, 'pourcent': 900}), 400)
        self.assertEqual(self.save({}), 400)
        self.assertFalse(UserHistory.objects.exists())

    def test_rewatch(self):
        for _ in range(2):
            self.assertEqual(self.save({'progress': 1, 'pourcent': 100, 'complete': True}), 200)
        self.assertEqual(list(UserHistory.objects.order_by('id').values_list('complete', 'rewatch')), [(True, False), (True, True)])

    def test_migration_keeps_the_last_view_in_progress(self):
        MigrationExecutor(connection).migrate([('users', '0009_letterboxd_shared_matches')])
        views = [UserHistory.objects.create(user=self.user, media=self.media, progress=n) for n in range(3)]
        watched = [UserHistory.objects.create(user=self.user, media=self.media, complete=True) for _ in range(2)]
        UserHistory.objects.filter(id=views[1].id).update(updated_at=timezone.now() + timedelta(minutes=1))
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        self.assertCountEqual(UserHistory.objects.all(), [views[1], *watched])
        with self.assertRaises(IntegrityError), transaction.atomic():
            UserHistory.objects.create(user=self.user, media=self.media)
