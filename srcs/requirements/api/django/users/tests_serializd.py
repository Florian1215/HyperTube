import json
from datetime import datetime, timezone as tz
from unittest.mock import patch

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.test import APIClient

from medias.models import Media
from users.models import User, UserHistory, UserWatchlist
from users.serializd import import_serializd_export

URL = '/api/v1/users/serializd/import/'
DARK = {'showId': 70523, 'showName': 'Dark'}


def at(day, month=5, year=2024):
    return datetime(year, month, day, 20, tzinfo=tz.utc)


def log(season, episode, day):
    return {**DARK, 'id': season * 100 + episode, 'seasonId': season * 10, 'seasonNumber': season, 'episodeNumber': episode,
            'episodeLog': {'dateAdded': at(day).isoformat().replace('+00:00', 'Z')}}


def diary(season_id, episode, day, rewatch=False, **fields):
    return {**DARK, 'seasonId': season_id, 'episodeNumber': episode, 'isRewatch': rewatch, 'isLog': True, 'backdate': at(day).isoformat(),
            'dateAdded': at(28).isoformat(), 'showSeasons': [{'id': 10, 'seasonNumber': 1}, {'id': 20, 'seasonNumber': 2}], **fields}


@override_settings(CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class SerializdTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_superuser('user', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        cache.clear()
        self.serie = Media.objects.create(type='series', tmdb_id=70523, original_title='Dark', year='2017', release_date='2017-12-01', rating=8,
                                          vote_count=1, status='Ended', original_language='de', fetched_at=timezone.now(), in_production=False,
                                          number_of_seasons=2, number_of_episodes=5)
        for number, count in ((1, 3), (2, 2)):
            season = self.serie.seasons.create(season_number=number, rating=8, release_date='2017-12-01', fetched_at=timezone.now())
            season.languages.create(lang='fr', name='', overview='')
            for episode in range(1, count + 1):
                season.episodes.create(serie=self.serie, episode_number=episode, episode_type='standard', runtime=50, rating=8,
                                       release_date='2017-12-01')

    def post(self, **files):
        return self.client.post(URL, {'file': [SimpleUploadedFile(f'{name}.json', json.dumps(items).encode()) for name, items in files.items()]})

    def run_import(self, **files):
        with patch('users.serializd.import_serializd_export.delay', side_effect=import_serializd_export):
            response = self.post(**files)
        self.assertEqual((response.status_code, response.data['status']), (200, 'done'))
        return response.data

    def views(self):
        views = UserHistory.objects.filter(user=self.user, complete=True).order_by('episode__season__season_number', 'episode__episode_number', 'id')
        return [(view.episode.season.season_number, view.episode.episode_number, view.watched_at, view.rewatch) for view in views]

    def test_episodes(self):
        files = {'episode_logs': [log(1, 1, 3), log(1, 2, 4)]}
        for _ in range(2):
            self.run_import(**files)
            self.assertEqual(self.views(), [(1, 1, at(3), False), (1, 2, at(4), False)])
        self.assertEqual(list(UserHistory.objects.order_by('id').values_list('updated_at', flat=True)), [at(3), at(4)])

    def test_season_watched(self):
        """The episodes without a log have no date."""
        watched = [{**DARK, 'seasonIds': [10, 20], 'dateAdded': at(9).isoformat()}]
        with patch('users.serializd.fetch_season_numbers', return_value={10: 1, 20: 2}) as fetch:
            self.run_import(episode_logs=[log(1, 1, 3)], watched=watched)
        fetch.assert_called_once_with(70523)
        self.assertEqual(self.views(), [(1, 1, at(3), False)] + [(s, e, None, False) for s, e in ((1, 2), (1, 3), (2, 1), (2, 2))])
        self.assertEqual(UserHistory.objects.get(watched_at=None, episode__season__season_number=1, episode__episode_number=2).updated_at, at(9))

    def test_diary(self):
        entries = [diary(10, 1, 1), diary(10, 1, 20, rewatch=True), diary(10, 2, 2, isLog=False), diary(20, None, 10)]
        for _ in range(2):
            self.run_import(episode_logs=[log(1, 1, 3)], diary=entries)
            self.assertEqual(self.views(), [(1, 1, at(1), False), (1, 1, at(20), True), (2, 1, at(10), False), (2, 2, at(10), False)])

    def test_already_on_hypertube(self):
        first, second = self.serie.episodes.order_by('season__season_number', 'episode_number')[:2]
        UserHistory.objects.create(user=self.user, media=self.serie, episode=first, complete=True, pourcent=100, watched_at=at(8))
        started = UserHistory.objects.create(user=self.user, media=self.serie, episode=second, progress=60, pourcent=2)
        UserHistory.objects.filter(id=started.id).update(updated_at=at(4))
        self.run_import(episode_logs=[log(1, 1, 3), log(1, 2, 4)])
        self.assertEqual(self.views(), [(1, 1, at(8), False), (1, 2, at(4), False)])
        self.assertEqual(UserHistory.objects.count(), 2)

    def test_watchlist(self):
        self.run_import(watchlist=[{**DARK, 'dateAdded': at(2).isoformat()}])
        self.assertEqual(UserWatchlist.objects.get().created_at, at(2))

    def test_problems(self):
        """A series with a problem doesn't stop the import."""
        files = {'episode_logs': [log(1, 9, 3), log(1, 1, 3), {**log(1, 1, 3), 'showId': 1, 'showName': 'Alone'}, {**log(1, 1, 3), 'showId': 71446}]}
        with patch('users.letterboxd.fetch_new_media', side_effect=NotFound('unknown')):
            data = self.run_import(**files)
        self.assertEqual((data['done'], data['total'], data['views'], len(self.views())), (3, 3, 1, 1))
        problems = '\n'.join(data['problems'])
        for text in ('S1E9', 'Alone : non importée', 'saisons différentes'):
            self.assertIn(text, problems)

    def test_refused(self):
        for files in ({}, {'profile': []}, {'watched': []}, {'watched': [{'name': 'Dark'}]}, {'watched': {'message': 'x'}}):
            self.assertEqual(self.post(**files).status_code, 400)
        with patch('users.serializd.import_serializd_export.delay') as delay:
            self.assertEqual(self.post(episode_logs=[log(1, 1, 3)]).data['status'], 'importing')
            self.assertEqual(self.post(episode_logs=[log(1, 1, 3)]).status_code, 400)
        delay.assert_called_once()

    def test_only_the_admin(self):
        self.client.force_authenticate(User.objects.create_user('other', password='x'))
        self.assertEqual((self.client.get(URL).status_code, self.post(episode_logs=[]).status_code), (403, 403))
