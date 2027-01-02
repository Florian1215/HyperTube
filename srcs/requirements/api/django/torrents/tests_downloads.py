import tempfile
from datetime import timedelta
from pathlib import Path
from unittest.mock import Mock, patch

import requests
from django.core.cache import caches
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from redis.exceptions import RedisError
from rest_framework.test import APIClient

from config.exceptions import InsufficientStorage, external_service
from medias.models import Media
from series.models import Episode, Season
from torrents.models import DownloadMedia, Torrent
from torrents.tasks import TorrentFileError, download_and_transcode, replace_unavailable_torrent
from users.models import User, UserHistory, UserWatchlist

LOCAL = {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}
KEY = 'C411-KEY'
URL = f'https://c411.org/api?t=get&id=1&apikey={KEY}'


def create_torrents(count):
    media = Media.objects.create(type='movies', tmdb_id=1, original_title='Movie', year='2025', release_date='2025-12-31', rating=8,
                                 vote_count=8, status='Released', original_language='en', runtime=110, fetched_at=timezone.now())
    return [Torrent.objects.create(id=f't{i}', media=media, title='Movie', url=URL, size=1, seeders=1, peers=1, quality='1080p',
                                   language='VO', published_at=timezone.now()) for i in range(count)]


@override_settings(NTFY_TOPIC='', CACHES={'default': {**LOCAL, 'LOCATION': 'downloads'}, 'local': LOCAL})
class AnonymousDownloadTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        create_torrents(6)
        self.client = APIClient()
        for name in ('torrents.tasks.download_and_transcode.delay', 'torrents.tasks.ensure_disk_space'):
            patcher = patch(name)
            self.addCleanup(patcher.stop)
            self.disk_space = patcher.start()

    def start(self, number, ip='1.1.1.1'):
        return self.client.post(f'/api/v1/torrents/t{number}/', {}, format='json', headers={'X-Forwarded-For': ip})

    def test_three_downloads_per_hour(self):
        self.assertEqual([self.start(i).status_code for i in range(3)], [201] * 3)
        response = self.start(3)
        self.assertEqual(response.status_code, 429)
        self.assertTrue(3500 < int(response['Retry-After']) <= 3600)
        self.assertFalse(DownloadMedia.objects.filter(id='t3').exists())
        self.assertEqual(self.start(0).status_code, 200)
        self.assertEqual(self.start(3, '2.2.2.2').status_code, 201)

    def test_no_limit_with_an_account(self):
        self.client.force_authenticate(User.objects.create_user('user'))
        self.assertEqual([self.start(i).status_code for i in range(6)], [201] * 6)

    def test_what_is_not_started_does_not_count(self):
        DownloadMedia.objects.create(id='t5', torrent_id='t5', language='en', status='completed')
        self.assertEqual([self.start(5).status_code for _ in range(5)], [200] * 5)
        self.disk_space.side_effect = InsufficientStorage
        self.assertEqual([self.start(0).status_code for _ in range(4)], [507] * 4)
        self.disk_space.side_effect = None
        self.assertEqual([self.start(i).status_code for i in range(4)], [201] * 3 + [429])


@override_settings(NTFY_TOPIC='')
class WatchedPourcentTests(TestCase):
    def setUp(self):
        self.torrents = create_torrents(3)
        self.user = User.objects.create_user('user')
        self.admin = User.objects.create_superuser('admin', password='x')

    def download(self, number, user=None, stream_id=None):
        return DownloadMedia.objects.create(id=stream_id or f't{number}', torrent=self.torrents[number], requested_by=user, status='completed', size=1)

    def watch(self, stream_id, pourcent, user=None):
        client = APIClient()
        client.force_authenticate(user)
        return client.patch(f'/api/v1/downloads/{stream_id}/progress/', {'pourcent': pourcent}, format='json').status_code

    def get_pourcents(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        return {d['id']: d['watched_pourcent'] for d in client.get('/api/v1/admin-panel/downloads/').data['results']}

    def test_visitor(self):
        self.download(0)
        self.download(1, self.user)
        self.assertEqual([self.watch('t0', 42), self.watch('t1', 42), self.watch('t0', 80, self.user)], [204] * 3)
        self.assertEqual([self.watch('t0', 101), self.watch('t0', 'a')], [400] * 2)
        self.assertEqual(self.get_pourcents(), {'t0': 42, 't1': 0})

    def test_user(self):
        media = self.torrents[0].media
        self.download(0, self.user)
        self.download(1, self.admin)
        view = UserHistory.objects.create(user=self.user, media=media, pourcent=100, complete=True,
                                          watched_at=timezone.now() - timedelta(days=30))
        self.assertEqual(self.get_pourcents(), {'t0': 0, 't1': 0})
        UserHistory.objects.create(user=self.user, media=media, pourcent=30)
        self.assertEqual(self.get_pourcents(), {'t0': 30, 't1': 0})
        view.watched_at = timezone.now()
        view.save()
        self.assertEqual(self.get_pourcents(), {'t0': 100, 't1': 0})

    def test_episode_of_a_pack(self):
        media = self.torrents[0].media
        media.type = 'series'
        media.save()
        season = media.seasons.create(season_number=2, rating=8, release_date='2025-01-01')
        episodes = [season.episodes.create(serie=media, episode_number=n, episode_type='standard', runtime=50, rating=8) for n in (1, 2)]
        self.download(0, self.user, 't0/s2e1')
        self.download(0, self.user, 't0/s2e2')
        self.download(1, None, 't1/s2e1')
        UserHistory.objects.create(user=self.user, media=media, episode=episodes[1], pourcent=60)
        self.assertEqual(self.watch('t1/s2e1', 15), 204)
        self.assertEqual(self.get_pourcents(), {'t0/s2e1': 0, 't0/s2e2': 60, 't1/s2e1': 15})


@override_settings(NTFY_TOPIC='')
class ViewsInDownloadsTests(TestCase):
    def setUp(self):
        self.torrents = create_torrents(2)
        self.media = self.torrents[0].media
        self.user = User.objects.create_user('user')
        self.other = User.objects.create_user('other')
        self.client = APIClient()
        self.client.force_authenticate(User.objects.create_superuser('admin', password='x'))
        self.now = timezone.now()

    def download(self, number, hours):
        DownloadMedia.objects.create(id=f't{number}', torrent=self.torrents[number], requested_by=self.user, status='completed', size=1)
        DownloadMedia.objects.filter(id=f't{number}').update(created_at=self.now - timedelta(hours=hours))

    def get(self, query=''):
        response = self.client.get(f'/api/v1/admin-panel/downloads/{query}')
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_order(self):
        self.download(0, 10)
        self.download(1, 2)
        view = UserHistory.objects.create(user=self.other, media=self.media, progress=6000, pourcent=100, complete=True, watched_minutes=[1],
                                          watched_at=self.now - timedelta(hours=5))
        data = self.get()
        self.assertEqual([(row['id'], len(row['views'])) for row in data['results']], [('t1', 0), ('t0', 1)])
        self.assertEqual(data['count'], 2)
        row = data['results'][1]['views'][0]
        self.assertEqual((row['id'], row['user']['username'], row['watched_pourcent']), (view.id, 'other', 100))
        self.assertEqual(row['seen_at'][:16], timezone.localtime(view.watched_at).isoformat()[:16])
        self.assertEqual([self.get(f'?per_page=1&page={page}')['results'][0]['id'] for page in (1, 2)], ['t1', 't0'])
        self.assertEqual(self.get('?imported=1')['count'], 0)

    def watch(self, user, hours, **fields):
        view = UserHistory.objects.create(**{'user': user, 'media': self.media, 'progress': 6000, 'pourcent': 100, 'complete': True, **fields})
        date = self.now - timedelta(hours=hours)
        UserHistory.objects.filter(id=view.id).update(watched_at=date, updated_at=date)
        return view.id

    def get_ids(self):
        return [row['id'] for row in self.get()['results']]

    def get_viewers(self):
        return {row['id']: [view['user']['username'] for view in row['views']] for row in self.get()['results']}

    def test_views_leave_with_the_download(self):
        self.assertEqual((self.watch(self.other, 20), self.get_ids())[1], [])
        self.download(0, 10)
        self.assertEqual(self.get_viewers(), {'t0': []})
        views = [self.watch(self.other, hours) for hours in (3, 2, 1)]
        self.assertEqual([view['id'] for view in self.get()['results'][0]['views']], [views[-1]])
        with tempfile.TemporaryDirectory() as directory, override_settings(STREAM_DIR=Path(directory), TORRENT_DIR=Path(directory)):
            self.assertEqual(self.client.delete('/api/v1/admin-panel/downloads/t0/').status_code, 204)
        self.assertEqual(self.get()['count'], 0)
        self.assertEqual(self.other.history.count(), 4)

    def test_a_view_moves_its_download_to_the_top(self):
        self.download(0, 10)
        self.download(1, 2)
        Torrent.objects.filter(id='t1').update(media=Media.objects.create(
            type='movies', tmdb_id=2, original_title='Other', year='2025', rating=8, vote_count=8, status='Released', original_language='en',
            runtime=110, fetched_at=self.now))
        self.assertEqual(self.get_ids(), ['t1', 't0'])
        self.watch(self.other, 1)
        self.assertEqual((self.get_ids(), self.get_viewers()), (['t0', 't1'], {'t0': ['other'], 't1': []}))

    def test_the_first_view_of_the_requester_does_not_move_the_download(self):
        serie = Media.objects.create(type='series', tmdb_id=2, original_title='Serie', year='2025', rating=8, vote_count=8, status='Released',
                                     original_language='en', runtime=50, fetched_at=self.now)
        season = Season.objects.create(serie=serie, season_number=1, rating=8)
        episode = Episode.objects.create(serie=serie, season=season, episode_number=1, runtime=50, rating=8)
        Torrent.objects.update(media=serie, season_number=1)
        Torrent.objects.filter(id='t0').update(episode_number=1)
        Torrent.objects.filter(id='t1').update(episode_number=2)
        self.download(0, 3)
        self.download(1, 2)
        self.watch(self.user, 1, media=serie, episode=episode)
        self.assertEqual((self.get_ids(), self.get_viewers()), (['t1', 't0'], {'t1': [], 't0': ['user']}))
        self.watch(self.other, 1, media=serie, episode=episode)
        self.assertEqual(self.get_ids(), ['t0', 't1'])

    def test_a_late_view_of_the_requester_moves_the_download(self):
        self.download(0, 100)
        self.download(1, 60)
        DownloadMedia.objects.filter(id='t1').update(requested_by=self.other)
        self.watch(self.user, 90)
        self.assertEqual(self.get_ids(), ['t1', 't0'])
        self.watch(self.user, 1)
        self.assertEqual(self.get_ids(), ['t0', 't1'])

    def test_sort_and_filter(self):
        self.download(0, 10)
        self.download(1, 2)
        serie = Media.objects.create(type='series', tmdb_id=2, original_title='Élite', year='2025', rating=8, vote_count=8, status='Released',
                                     original_language='en', runtime=50, fetched_at=self.now)
        Torrent.objects.filter(id='t1').update(media=serie)
        DownloadMedia.objects.create(id='t2', torrent=Torrent.objects.create(
            id='t2', media=self.media, title='Movie', url=URL, size=1, seeders=1, peers=1, quality='', language='', published_at=self.now),
            status='error', error='x', size=5)
        DownloadMedia.objects.filter(id='t2').update(created_at=self.now - timedelta(hours=20))
        DownloadMedia.objects.filter(id='t1').update(requested_by=self.other, size=3)

        def ids(query):
            return [row['id'] for row in self.get(query)['results']]

        self.assertEqual((ids(''), ids('?sort=date&order=asc'), ids('?sort=unknown')), (['t1', 't0', 't2'], ['t2', 't0', 't1'], ['t1', 't0', 't2']))
        self.assertEqual((ids('?sort=size&order=desc'), ids('?sort=size&order=asc')), (['t2', 't1', 't0'], ['t0', 't1', 't2']))
        self.assertEqual((ids('?sort=user&order=asc'), ids('?sort=user&order=desc')), (['t1', 't0', 't2'], ['t0', 't1', 't2']))
        self.assertEqual((ids('?sort=media&order=asc'), ids('?sort=media&order=desc')), (['t1', 't0', 't2'], ['t0', 't2', 't1']))
        self.assertEqual((ids('?sort=status&order=asc'), ids('?sort=status&order=desc')), (['t1', 't0', 't2'], ['t2', 't1', 't0']))
        self.assertEqual((ids('?type=movies'), ids('?type=series'), self.get('?type=series')['count']), (['t0', 't2'], ['t1'], 1))

    def test_viewers_under_their_download(self):
        self.download(0, 10)
        self.assertIsNone(self.get()['results'][0]['seen_at'])
        self.watch(self.user, 5)
        self.watch(self.user, 2)
        data = self.get()
        self.assertEqual(([row['id'] for row in data['results']], data['count']), (['t0'], 1))
        row = data['results'][0]
        self.assertEqual((row['watched_pourcent'], row['seen_at'][:16]), (100, timezone.localtime(self.now - timedelta(hours=2)).isoformat()[:16]))
        self.watch(self.other, 1)
        self.assertEqual(self.get_viewers(), {'t0': ['other', 'user']})
        self.download(1, 0.5)
        DownloadMedia.objects.filter(id='t1').update(requested_by=self.other)
        self.assertEqual((self.get_ids(), self.get_viewers()), (['t1', 't0'], {'t1': [], 't0': ['other', 'user']}))
        self.watch(self.user, 0.2)
        self.watch(self.other, 0.1)
        self.assertEqual((self.get_ids(), self.get_viewers()), (['t1', 't0'], {'t1': ['other'], 't0': ['user', 'other']}))

    def test_only_what_was_played(self):
        self.download(0, 10)
        DownloadMedia.objects.update(requested_by=None)
        UserHistory.objects.create(user=self.other, media=self.media, pourcent=100, complete=True, watched_at=self.now)
        self.assertEqual(self.get_viewers(), {'t0': []})
        UserHistory.objects.create(user=self.other, media=self.media, progress=400, pourcent=6)
        self.assertEqual([view['watched_pourcent'] for view in self.get()['results'][0]['views']], [6])

    def mark_as_watched(self, view_id):
        return self.client.post(f'/api/v1/admin-panel/views/{view_id}/watched/').status_code

    def test_mark_as_watched(self):
        self.download(0, 10)
        view_id = self.watch(self.other, 2, pourcent=79, complete=False, watched_minutes=[0, 1])
        UserHistory.objects.filter(id=view_id).update(watched_at=None)
        UserWatchlist.objects.create(user=self.other, media=self.media)
        UserWatchlist.objects.create(user=self.user, media=self.media)
        self.assertEqual(self.mark_as_watched(view_id), 204)
        view = UserHistory.objects.get(id=view_id)
        date = self.now - timedelta(hours=2)
        self.assertEqual((view.complete, view.pourcent, view.rewatch, view.watched_at, view.updated_at), (True, 100, False, date, date))
        self.assertEqual(list(UserWatchlist.objects.values_list('user', flat=True)), [self.user.id])
        row = self.get()['results'][0]['views'][0]
        self.assertEqual((row['id'], row['watched_pourcent'], row['is_watching']), (view_id, 100, False))

    def test_mark_a_view_older_than_its_download(self):
        def get_row():
            row = self.get()['results'][0]
            return row['watched_pourcent'], row['started_view'], row['views']

        self.download(0, 10)
        self.watch(self.other, 50, pourcent=30, complete=False)
        self.assertEqual(get_row(), (0, None, []))
        view_id = self.watch(self.user, 50, pourcent=56, complete=False)
        self.assertEqual(get_row(), (56, view_id, []))
        self.assertEqual(self.mark_as_watched(view_id), 204)
        self.assertEqual(get_row(), (0, None, []))
        view = UserHistory.objects.get(id=view_id)
        self.assertEqual((view.complete, view.watched_at), (True, self.now - timedelta(hours=50)))
        DownloadMedia.objects.update(requested_by=None, visitor_pourcent=42)
        self.assertEqual(get_row(), (42, None, []))

    def test_mark_a_second_view_as_watched(self):
        self.watch(self.other, 20)
        view_id = self.watch(self.other, 2, pourcent=79, complete=False)
        self.assertEqual(self.mark_as_watched(view_id), 204)
        self.assertTrue(UserHistory.objects.get(id=view_id).rewatch)

    def test_mark_as_watched_twice_keeps_the_date(self):
        view_id = self.watch(self.other, 2)
        UserHistory.objects.filter(id=view_id).update(updated_at=self.now)
        self.assertEqual(self.mark_as_watched(view_id), 204)
        self.assertEqual(UserHistory.objects.get(id=view_id).watched_at, self.now - timedelta(hours=2))

    def test_mark_as_watched_refused(self):
        view_id = self.watch(self.other, 2, pourcent=79, complete=False)
        self.assertEqual(self.mark_as_watched(view_id + 1), 404)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.mark_as_watched(view_id), 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.mark_as_watched(view_id), 401)
        self.assertFalse(UserHistory.objects.get(id=view_id).complete)

    def clear(self, view_id):
        return self.client.delete(f'/api/v1/admin-panel/views/{view_id}/').status_code

    def test_clear(self):
        self.download(0, 10)
        watched = self.watch(self.other, 20)
        started = self.watch(self.other, 2, pourcent=99, complete=False)
        kept = self.watch(self.user, 2, pourcent=50, complete=False)
        self.assertEqual((self.clear(started), self.clear(started), self.clear(watched)), (204, 404, 404))
        self.assertEqual(set(UserHistory.objects.values_list('id', flat=True)), {watched, kept})
        self.assertEqual(self.get_viewers(), {'t0': ['user']})

    def test_clear_refused(self):
        view_id = self.watch(self.other, 2, pourcent=99, complete=False)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.clear(view_id), 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.clear(view_id), 401)
        self.assertTrue(UserHistory.objects.filter(id=view_id).exists())

    def test_episode(self):
        self.media.type = 'series'
        self.media.save()
        season = self.media.seasons.create(season_number=2, rating=8, release_date='2025-01-01')
        episodes = [season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=50, rating=8) for n in (3, 4)]
        for episode in episodes:
            UserHistory.objects.create(user=self.other, media=self.media, episode=episode, progress=400, pourcent=20)
        self.assertEqual(self.get()['count'], 0)
        DownloadMedia.objects.create(id='t0/s2e3', torrent=self.torrents[0], requested_by=self.user, status='completed', size=1)
        DownloadMedia.objects.update(created_at=self.now - timedelta(hours=1))
        self.assertEqual([(row['season_number'], row['episode_number'], len(row['views'])) for row in self.get()['results']], [(2, 3, 1)])


@override_settings(NTFY_TOPIC='', CACHES={'default': {**LOCAL, 'LOCATION': 'viewing'}, 'local': LOCAL})
class ViewingInProgressTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        self.torrent = create_torrents(1)[0]
        self.user, self.other = User.objects.create_user('user'), User.objects.create_user('other')
        self.admin = User.objects.create_superuser('admin', password='x')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        (Path(directory.name) / 't0').mkdir()
        for name in ('stream.m3u8', 'data_0.ts'):
            (Path(directory.name) / 't0' / name).write_text('x')
        patcher = patch('torrents.views.settings.STREAM_DIR', Path(directory.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        DownloadMedia.objects.create(id='t0', torrent=self.torrent, requested_by=self.user, status='completed', size=1)

    def load(self, filename):
        response = self.client.get(f'/api/v1/stream/t0/{filename}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(b''.join(response.streaming_content), b'x')

    def save_progress(self, user, seconds_ago=0):
        view, _ = UserHistory.objects.get_or_create(user=user, media=self.torrent.media, defaults={'progress': 400, 'pourcent': 6})
        UserHistory.objects.filter(id=view.id).update(updated_at=timezone.now() - timedelta(seconds=seconds_ago))

    def get_watching(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        rows = client.get('/api/v1/admin-panel/downloads/').data['results']
        views = {view['user']['username']: view['is_watching'] for row in rows for view in row['views']}
        return {**views, **{row['requested_by']['username']: row['is_watching'] for row in rows}}

    def test_video_being_loaded(self):
        self.load('stream.m3u8')
        self.load('data_0.ts?preview=1')
        self.assertEqual(self.get_watching(), {'user': False})
        self.load('data_0.ts')
        self.assertEqual(self.get_watching(), {'user': True})

    def test_progress_of_the_requester(self):
        self.save_progress(self.user)
        self.assertEqual(self.get_watching(), {'user': True})
        self.save_progress(self.user, 120)
        self.assertEqual(self.get_watching(), {'user': False})

    def test_playback_reported(self):
        client = APIClient()
        for user, watching in ((self.other, False), (self.user, True)):
            client.force_authenticate(user)
            self.assertEqual(client.patch('/api/v1/downloads/t0/progress/', {'played_seconds': 1}, format='json').status_code, 204)
            self.assertEqual(self.get_watching(), {'user': watching})

    def test_someone_else_is_watching(self):
        self.load('data_0.ts')
        self.save_progress(self.other)
        self.assertEqual(self.get_watching(), {'user': False, 'other': True})
        self.save_progress(self.user)
        self.assertEqual(self.get_watching(), {'user': True, 'other': True})

    def test_redis_down(self):
        with patch('torrents.viewing.cache') as cache:
            cache.set.side_effect = cache.get_many.side_effect = RedisError
            self.load('data_0.ts')
            self.assertEqual(self.get_watching(), {'user': False})


@override_settings(NTFY_TOPIC='', CACHES={'default': {**LOCAL, 'LOCATION': 'launch'}, 'local': LOCAL})
class LaunchTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        create_torrents(2)
        self.admin = User.objects.create_superuser('admin', password='x')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        for setting in (override_settings(STREAM_DIR=self.directory), patch('torrents.tasks.STREAM_DIR', self.directory),
                        patch('torrents.views.settings.STREAM_DIR', self.directory),
                        patch('torrents.tasks.download_and_transcode.delay'), patch('torrents.tasks.ensure_disk_space')):
            setting.__enter__()
            self.addCleanup(setting.__exit__, None, None, None)
        self.client.post('/api/v1/torrents/t0/')

    def get_launch(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        return {d['id']: d['launch'] for d in client.get('/api/v1/admin-panel/downloads/').data['results']}['t0']

    def wait(self, seconds_ago=0):
        self.assertEqual(self.client.get('/api/v1/torrents/t0/').status_code, 200)
        if seconds_ago:
            DownloadMedia.objects.filter(id='t0').update(waited_at=timezone.now() - timedelta(seconds=seconds_ago))

    def load(self, filename):
        (self.directory / 't0').mkdir(exist_ok=True)
        for name in ('stream.m3u8', 'track_0.m3u8'):
            (self.directory / 't0' / name).write_text('#EXTM3U')
        response = self.client.get(f'/api/v1/stream/t0/{filename}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(b''.join(response.streaming_content), b'#EXTM3U')

    def test_downloaded_in_advance(self):
        self.assertIsNone(self.get_launch())

    def test_launched(self):
        self.wait()
        self.assertEqual(self.get_launch(), 'waiting')
        self.load('stream.m3u8')
        self.assertEqual(self.get_launch(), 'launched')
        self.wait(3600)
        self.assertEqual(self.get_launch(), 'launched')

    def test_left_before_the_launch(self):
        self.wait(3600)
        self.assertEqual(self.get_launch(), 'left')
        self.load('stream.m3u8?preview=1')
        self.load('track_0.m3u8')
        self.assertEqual(self.get_launch(), 'left')
        self.wait()
        self.assertEqual(self.get_launch(), 'waiting')

    def play(self, seconds, user=None):
        client = APIClient()
        client.force_authenticate(user)
        return client.patch('/api/v1/downloads/t0/progress/', {'played_seconds': seconds}, format='json').status_code

    def test_player_reporting_the_playback(self):
        self.wait()
        self.load('stream.m3u8?reports_playback=1')
        self.assertEqual(self.get_launch(), 'waiting')
        self.wait(3600)
        self.assertEqual(self.get_launch(), 'left')
        self.assertEqual(self.play(1, self.admin), 204)
        self.assertEqual(self.get_launch(), 'left')
        self.assertEqual([self.play(1), self.play(16), self.play(2)], [204] * 3)
        self.assertEqual(self.get_launch(), 'launched')
        self.assertEqual(DownloadMedia.objects.get(id='t0').played_seconds, 16)
        self.assertEqual([self.play(0), self.play(None)], [400] * 2)

    def test_player_not_reporting_the_playback(self):
        self.wait()
        self.load('stream.m3u8')
        self.assertEqual(self.get_launch(), 'launched')
        self.assertIsNone(DownloadMedia.objects.get(id='t0').played_seconds)

    def test_left_before_the_torrent_is_replaced(self):
        self.wait(3600)
        old = Torrent.objects.get(id='t0')
        with patch('torrents.tasks.find_replacement', return_value=Torrent.objects.get(id='t1')), patch('torrents.tasks.drop_unavailable_torrent'):
            replace_unavailable_torrent(old, 't0', self.directory, 'en', None, None, 0)
        self.assertEqual(DownloadMedia.objects.get(id='t1').launch, 'left')

    def test_time_waited(self):
        def left_after():
            return DownloadMedia.objects.get(id='t0').left_after

        now = timezone.now()
        DownloadMedia.objects.filter(id='t0').update(asked_at=now - timedelta(seconds=3684))
        self.wait()
        self.assertIsNone(left_after())
        self.wait(3600)
        self.assertEqual(left_after(), 84)
        self.client.post('/api/v1/torrents/t0/')
        self.assertEqual(left_after(), 84)
        self.wait()
        waiting_since = DownloadMedia.objects.get(id='t0').waiting_since
        self.assertLess(timezone.now() - waiting_since, timedelta(seconds=30))
        self.load('stream.m3u8')
        self.wait(3600)
        self.assertIsNone(left_after())

    def test_error(self):
        self.wait(3600)
        DownloadMedia.objects.filter(id='t0').update(status='error')
        self.assertEqual(self.get_launch(), 'left')
        self.wait()
        self.assertIsNone(self.get_launch())
        DownloadMedia.objects.filter(id='t0').update(waited_at=timezone.now(), launched_at=timezone.now())
        self.assertEqual(self.client.post('/api/v1/torrents/t0/').status_code, 201)
        self.assertIsNone(self.get_launch())


@override_settings(NTFY_TOPIC='topic', C411_API_KEY=KEY, CACHES={'default': {**LOCAL, 'LOCATION': 'errors'}, 'local': LOCAL})
class ApiKeyTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        create_torrents(1)
        DownloadMedia.objects.create(id='t0', torrent_id='t0', language='en')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)

    def get_error(self, exception, **request):
        with patch('torrents.tasks.requests.get', **request), patch('config.notify.send') as send, \
                patch('torrents.tasks.TORRENT_DIR', self.directory):
            with self.assertRaises(exception) as context:
                download_and_transcode('t0', 'en')
        self.assertNotIn(KEY, repr(context.exception))
        self.assertNotIn(KEY, str(context.exception.__context__))
        self.assertNotIn(KEY, str(send.call_args_list))
        for model in (Torrent, DownloadMedia):
            self.assertNotIn(KEY, model.objects.get().error)
        response = self.client.get('/api/v1/torrents/t0/')
        self.assertNotIn(KEY, response.content.decode())
        return response.json()['error'], send.call_count

    @staticmethod
    def answer(status_code):
        response = requests.Response()
        response.status_code, response.url, response.reason = status_code, URL, 'Error'
        return response

    def test_c411_error(self):
        self.assertEqual(self.get_error(TorrentFileError, return_value=self.answer(500)), ('The .torrent file could not be downloaded.', 0))

    def test_c411_refuses_the_key(self):
        error, alerts = self.get_error(TorrentFileError, return_value=self.answer(401))
        self.assertEqual(error, 'The .torrent file could not be downloaded.')
        self.assertEqual(alerts, 1)

    def test_c411_unreachable(self):
        self.get_error(TorrentFileError, side_effect=requests.ConnectionError(f'Max retries exceeded with url: {URL}'))

    def test_unexpected_error(self):
        response = Mock(status_code=200, content=b'')
        with patch('torrents.tasks.lt.torrent_info', side_effect=OSError('/stream/torrents/t0')):
            self.assertEqual(self.get_error(OSError, return_value=response)[0], 'The download failed.')

    def test_logs(self):
        with self.assertLogs('config.exceptions') as logs, self.assertRaises(Exception):
            with external_service('C411', ''):
                raise requests.ConnectionError(f'Max retries exceeded with url: {URL}')
        self.assertNotIn(KEY, str(logs.output))


class ErrorsMigrationTests(TransactionTestCase):
    def test_saved_keys_are_removed(self):
        create_torrents(2)
        Torrent.objects.filter(id='t0').update(error=f'500 Server Error for url: {URL}')
        Torrent.objects.filter(id='t1').update(error='File not found')
        DownloadMedia.objects.create(id='t0', torrent_id='t0', language='en', error=f'500 Server Error for url: {URL}')
        executor = MigrationExecutor(connection)
        executor.migrate([('torrents', '0010_torrentrequest_season')])
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        self.assertEqual(set(Torrent.objects.values_list('error', flat=True)), {'The .torrent file could not be downloaded.', 'File not found'})
        self.assertEqual(DownloadMedia.objects.get().error, 'The .torrent file could not be downloaded.')
