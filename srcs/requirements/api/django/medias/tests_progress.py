from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from medias.models import Media
from medias.watched_minutes import count_started_minutes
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

    def play(self, minutes, position=None, duration=110 * 60):
        client = APIClient()
        client.force_authenticate(self.user)
        progress = position if position is not None else (max(minutes) + 1) * 60
        response = client.patch('/api/v1/movies/1/progress/', {
            'progress': progress, 'pourcent': min(100, 100 * progress // duration), 'watched_minutes': list(minutes), 'duration': duration}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    @staticmethod
    def migrate_back(name):
        executor = MigrationExecutor(connection)
        return executor.migrate([('users', name)]).apps.get_model('users', 'UserHistory').objects

    def test_moving_to_the_end_is_not_watching(self):
        data = self.play([50])
        self.assertEqual((data['complete'], data['finished']), (False, False))
        data = self.play([50, 108], position=110 * 60)
        self.assertEqual((data['complete'], data['pourcent']), (False, 99))

    def test_watched_minute_after_minute(self):
        self.assertFalse(self.play(range(94))['finished'])
        self.assertTrue(self.play(range(95))['finished'])
        self.assertEqual(UserHistory.objects.get().complete, True)

    def test_watched_in_several_sessions(self):
        self.play(range(40))
        self.play(range(60, 95))
        self.assertFalse(UserHistory.objects.get().complete)
        self.assertTrue(self.play(range(38, 60))['finished'])

    def test_a_scene_skipped(self):
        self.assertTrue(self.play([*range(40), *range(48, 95)])['finished'])

    def test_short_video(self):
        data = self.play([0], duration=5 * 60)
        self.assertEqual((data['progress'], data['finished']), (60, False))
        self.assertTrue(self.play(range(4), duration=5 * 60)['finished'])

    def test_started_minutes_follow_the_duration(self):
        for duration, minutes in ((1, 1), (5, 1), (10, 2), (20, 4), (25, 5), (40, 5), (110, 5)):
            self.assertEqual(count_started_minutes(duration * 60), minutes)

    def test_reopened_once_watched(self):
        self.play(range(95))
        for minutes in (range(96), range(95, 110), range(90, 94)):
            data = self.play(minutes)
            self.assertEqual((data['complete'], data['finished']), (True, False))
        self.assertEqual(UserHistory.objects.count(), 1)

    def test_watched_again(self):
        self.play(range(95))
        UserHistory.objects.update(updated_at=timezone.now() - timedelta(days=1))
        self.assertFalse(self.play(range(5))['complete'])
        self.assertTrue(self.play(range(95))['finished'])
        self.assertEqual(list(UserHistory.objects.order_by('id').values_list('complete', 'rewatch')), [(True, False), (True, True)])

    def test_minutes_without_duration(self):
        self.play(range(95))
        self.assertEqual(self.save({'progress': 10, 'pourcent': 1, 'watched_minutes': [0]}), 400)
        self.assertEqual(self.save({'progress': 10, 'pourcent': 1, 'watched_minutes': None, 'duration': 6600}), 400)

    def test_migration_deletes_the_false_rewatches(self):
        history = self.migrate_back('0017_userlike_from_letterboxd')
        target = {'user_id': self.user.id, 'media_id': self.media.id}
        now = timezone.now()
        views = [history.create(**target, complete=True, pourcent=100, watched_at=now, **view) for view in (
            {'progress': 5700},
            {'progress': 5700},
            {'progress': 5700},
            {'progress': 0},
            {'progress': 5700, 'letterboxd_date': now.date()},
        )]
        history.filter(id=views[2].id).update(created_at=now - timedelta(minutes=90))
        views.append(history.create(**target, progress=600))
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        self.assertCountEqual(UserHistory.objects.values_list('id', flat=True), [view.id for view in views if view != views[1]])
        self.assertEqual(UserHistory.objects.get(complete=False).watched_minutes, list(range(10)))

    def test_migration_keeps_the_last_view_in_progress(self):
        history = self.migrate_back('0009_letterboxd_shared_matches')
        target = {'user_id': self.user.id, 'media_id': self.media.id}
        views = [history.create(**target, progress=n) for n in range(3)]
        watched = [history.create(**target, complete=True) for _ in range(2)]
        history.filter(id=views[1].id).update(updated_at=timezone.now() + timedelta(minutes=1))
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        self.assertCountEqual(UserHistory.objects.values_list('id', flat=True), [view.id for view in (views[1], *watched)])
        with self.assertRaises(IntegrityError), transaction.atomic():
            UserHistory.objects.create(user=self.user, media=self.media)
