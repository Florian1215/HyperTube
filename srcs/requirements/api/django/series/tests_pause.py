from datetime import date, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from medias.models import Media
from torrents.models import TorrentRequest
from users.models import PausedSerie, User, UserHistory, UserWatchlist


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class PauseTests(TestCase):
    def setUp(self):
        self.user, self.other = User.objects.create_user('user', password='x'), User.objects.create_user('other', password='x')
        self.client = APIClient(headers={'Accept-Language': 'en'})
        self.client.force_authenticate(self.user)
        now = timezone.now()
        self.media = Media.objects.create(
            type='series', tmdb_id=5, original_title='Series', year='2026', release_date='2026-01-01', rating=7, vote_count=1,
            status='Returning Series', original_language='en', in_production=True, number_of_seasons=1, number_of_episodes=3, fetched_at=now)
        self.media.languages.create(lang='en', title='Series', summary='')
        released, coming = [(date.today() + timedelta(days=days)).isoformat() for days in (-10, 10)]
        self.season = self.media.seasons.create(season_number=1, rating=7, release_date=released)
        self.season.languages.create(lang='en', name='', overview='')
        self.episodes = [self.season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=50, rating=7, release_date=day)
                         for n, day in ((1, released), (2, released), (3, coming))]
        for user in (self.user, self.other):
            UserHistory.objects.create(user=user, media=self.media, episode=self.episodes[0], complete=True, pourcent=100)

    def lists(self, user=None):
        """The episodes of "Continue watching" and of "Coming soon"."""
        user = user or self.user
        self.client.force_authenticate(user)
        res = [[media['episode']['episode_number'] for media in self.client.get(f'/api/v1/users/{user.id}/{name}/').data['results']]
               for name in ('continue-watching', 'coming-soon')]
        self.client.force_authenticate(self.user)
        return res

    def state(self):
        return self.client.get('/api/v1/series/5/').data['watch_state']

    def save(self, **data):
        response = self.client.patch('/api/v1/series/5/progress/', {'season_number': 1, 'episode_number': 2, 'progress': 60, 'pourcent': 5, **data}, format='json')
        self.assertEqual(response.status_code, 200)

    def pause(self):
        self.assertEqual(self.client.post('/api/v1/series/5/pause/').data, {'watch_state': 'paused'})

    def test_pause_and_resume(self):
        UserWatchlist.objects.create(user=self.user, media=self.media)
        self.assertEqual((self.lists(), self.state()), ([[2], [3]], 'watching'))
        for _ in range(2):
            self.pause()
        self.assertEqual((self.lists(), self.state()), ([[], []], 'paused'))
        self.assertEqual(self.lists(self.other), [[2], [3]])
        self.assertEqual(self.client.get('/api/v1/series/upcoming/').data['results'], [])
        self.assertEqual(self.client.get('/api/v1/series/continue-watching/').data['results'], [])
        self.assertEqual(self.client.delete('/api/v1/series/5/pause/').data, {'watch_state': 'watching'})
        self.assertEqual(self.lists(), [[2], [3]])

    def test_watching_an_episode_resumes(self):
        self.pause()
        self.save()
        self.assertEqual((self.lists(), self.state()), ([[2], [3]], 'watching'))

    def test_marked_or_logged_episode_does_not_resume(self):
        self.pause()
        self.save(complete=True, watched_at=None)
        self.save(complete=True, watched_at='2026-01-02T20:00:00Z')
        self.assertEqual((self.lists(), self.state()), ([[], []], 'paused'))

    def test_other_users_do_not_resume(self):
        PausedSerie.objects.create(user=self.other, media=self.media)
        self.save()
        self.assertTrue(PausedSerie.objects.filter(user=self.other).exists())

    def test_requested_season(self):
        TorrentRequest.objects.create(user=self.user, media=self.media, season=self.season, available_at=timezone.now())
        self.pause()
        self.assertEqual(self.lists()[0], [])
        self.client.post('/api/v1/series/5/torrents/request/?season_number=1')
        self.assertFalse(PausedSerie.objects.exists())

    def test_state_in_the_lists(self):
        self.assertEqual(self.client.get(f'/api/v1/users/{self.user.id}/continue-watching/').data['results'][0]['watch_state'], 'watching')
        self.pause()
        self.assertEqual(self.client.get(f'/api/v1/users/{self.user.id}/library/history/').data['results'][0]['watch_state'], 'paused')

    def test_nothing_to_pause(self):
        """Entirely watched: only while other episodes can come."""
        for episode in self.episodes[1:]:
            UserHistory.objects.create(user=self.user, media=self.media, episode=episode, complete=True)
        self.assertEqual(self.state(), 'watching')
        Media.objects.update(in_production=False)
        self.assertIsNone(self.state())
        UserHistory.objects.all().delete()
        self.assertIsNone(self.state())

    def test_signed_out(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.post('/api/v1/series/5/pause/').status_code, (401, 403))
        self.assertIsNone(self.state())
