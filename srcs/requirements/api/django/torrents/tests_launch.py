import tempfile
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import requests
from django.core.cache import caches
from django.test import TestCase, override_settings
from django.utils import timezone
from kombu.exceptions import OperationalError
from rest_framework.test import APIClient

from medias.models import Media
from torrents.models import DefaultTorrent, DownloadMedia, Torrent
from torrents.tasks import INACTIVE_TIMEOUT, STALL_TIMEOUT, download_and_transcode
from users.models import User

LOCAL = {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}
SETTINGS = {'NTFY_TOPIC': '', 'CACHES': {'default': {**LOCAL, 'LOCATION': 'launch'}, 'local': LOCAL}}


def create_media(type='movies', tmdb_id=1):
    media = Media.objects.create(type=type, tmdb_id=tmdb_id, original_title='Title', year='2020', release_date='2020-01-01', rating=8, vote_count=8,
                                status='Released', original_language='en', runtime=110, number_of_seasons=2, fetched_at=timezone.now())
    media.languages.create(lang='en', title='Title', summary='')
    return media


def create_torrent(media, id, size=2.5, **fields):
    values = {'title': id, 'url': 'https://c411.org/x', 'seeders': 10, 'peers': 1, 'quality': '1080p', 'language': 'MULTI', 'published_at': timezone.now()}
    return Torrent.objects.create(id=id, media=media, size=size, **{**values, **fields})


@override_settings(**SETTINGS)
class SelectedTorrentTests(TestCase):
    def setUp(self):
        self.media = create_media()
        self.client = APIClient()

    def get_torrents(self, **params):
        return self.client.get('/api/v1/movies/1/torrents/', params).json()['results']

    def get_selected(self, **params):
        return [t['id'] for t in self.get_torrents(**params) if t['is_selected']]

    def test_one_torrent_is_selected_among_all(self):
        for id, size in (('ideal', 2.5), ('big', 30), ('small', 0.4)):
            create_torrent(self.media, id, size)
        self.assertEqual(len(self.get_torrents()), 3)
        self.assertEqual(self.get_selected(), ['ideal'])

    def test_page_opened_in_a_browser(self):
        create_torrent(self.media, 'a')
        response = self.client.get('/api/v1/movies/1/torrents/', headers={'Accept': 'text/html'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(self.get_torrents(ordering='size')), 1)

    def test_selected_among_more_than_a_page(self):
        for number in range(30):
            create_torrent(self.media, f'big-{number}', 30)
        create_torrent(self.media, 'ideal')
        self.assertEqual(len(self.get_torrents()), 31)
        self.assertEqual(self.get_selected(), ['ideal'])

    def test_nothing_the_installed_apps_read_is_removed(self):
        create_torrent(self.media, 'a')
        self.assertLessEqual({'id', 'title', 'status', 'quality', 'size', 'language', 'seeders', 'peers', 'is_season_pack', 'is_complete_pack', 'is_default'},
                             set(self.get_torrents()[0]))

    def test_choice_of_an_admin(self):
        create_torrent(self.media, 'ideal')
        DefaultTorrent.objects.create(media=self.media, torrent=create_torrent(self.media, 'chosen', 18, quality='480p'))
        self.assertEqual(self.get_selected(), ['chosen'])
        self.assertEqual(self.get_selected(exclude='chosen'), ['ideal'])
        self.assertEqual(self.get_selected(exclude='chosen,ideal'), ['chosen'])
        self.client.force_authenticate(User.objects.create_superuser('admin'))
        self.assertEqual(self.client.delete('/api/v1/movies/1/torrents/default/').json(), {'torrent_id': None, 'selected_id': 'ideal'})
        response = self.client.put('/api/v1/movies/1/torrents/default/', {'torrent_id': 'chosen'}, format='json')
        self.assertEqual(response.json(), {'torrent_id': 'chosen', 'selected_id': 'chosen'})

    def test_downloads_count(self):
        create_torrent(self.media, 'ideal')
        other = create_torrent(self.media, 'other', 3.4, quality='720p')
        download = DownloadMedia.objects.create(id='other', torrent=other, status='completed')
        self.assertEqual(self.get_selected(), ['other'])
        DownloadMedia.objects.filter(id=download.id).update(status='downloading', active_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(self.get_selected(), ['ideal'])


@override_settings(**SETTINGS)
class CompletePackTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        self.media = create_media('series')
        for number in (1, 2):
            season = self.media.seasons.create(season_number=number, rating=7, release_date='2020-01-01', fetched_at=timezone.now())
            season.languages.create(lang='en', name='', overview='')
            season.episodes.create(serie=self.media, episode_number=3, episode_type='standard', runtime=50, rating=7, release_date='2020-01-01')
        create_torrent(self.media, 'pack', 80)
        self.client = APIClient()
        for name in ('torrents.tasks.download_and_transcode.delay', 'torrents.tasks.ensure_disk_space', 'torrents.fetch.fetch_torrents'):
            patcher = patch(name)
            patcher.start()
            self.addCleanup(patcher.stop)

    def open_episode(self, season, ip='1.1.1.1'):
        response = self.client.get('/api/v1/series/1/torrents/', {'season_number': season, 'episode_number': 3}, headers={'X-Forwarded-For': ip})
        self.assertTrue(response.json()['results'][0]['is_selected'])

    def start(self, ip='1.1.1.1', **body):
        return self.client.post('/api/v1/torrents/pack/', {'episode_number': 3, **body}, format='json', headers={'X-Forwarded-For': ip})

    def test_season_of_the_episode_just_opened(self):
        self.open_episode(1)
        self.open_episode(2)
        self.assertEqual(self.start().json()['stream'], 'stream/pack/s2e3/stream.m3u8')
        status = self.client.get('/api/v1/torrents/pack/', {'episode_number': 3}, headers={'X-Forwarded-For': '1.1.1.1'}).json()
        self.assertEqual((status['stream'], status['status']), ('stream/pack/s2e3/stream.m3u8', 'downloading'))

    def test_season_sent_by_the_new_apps(self):
        self.open_episode(2)
        self.assertEqual(self.start(season_number=1).json()['stream'], 'stream/pack/s1e3/stream.m3u8')

    def test_season_of_someone_else_is_not_used(self):
        self.open_episode(2)
        self.assertEqual(self.start('2.2.2.2').status_code, 400)


@override_settings(**SETTINGS)
class LaunchTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        self.torrent = create_torrent(create_media(), 't')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        for name in ('torrents.tasks.STREAM_DIR', 'torrents.views.settings.STREAM_DIR', 'torrents.tasks.TORRENT_DIR'):
            patcher = patch(name, self.directory)
            patcher.start()
            self.addCleanup(patcher.stop)
        for name in ('torrents.tasks.download_and_transcode.delay', 'torrents.tasks.ensure_disk_space'):
            patcher = patch(name)
            self.delay = patcher.start() if 'delay' in name else patcher.start() and self.delay
            self.addCleanup(patcher.stop)
        self.client = APIClient()
        self.client.force_authenticate(User.objects.create_user('user'))

    def start(self):
        return self.client.post('/api/v1/torrents/t/', {}, format='json')

    def get_status(self):
        return self.client.get('/api/v1/torrents/t/').json()

    @staticmethod
    def age(seconds, **fields):
        DownloadMedia.objects.update(active_at=timezone.now() - timedelta(seconds=seconds), **fields)

    def test_progress_and_ready(self):
        self.assertFalse(self.start().json()['ready'])
        self.age(0, progress=12.34)
        self.assertEqual((self.get_status()['progress'], self.get_status()['ready']), (12.3, False))
        (self.directory / 't').mkdir()
        (self.directory / 't' / 'stream.m3u8').write_text('')
        self.assertTrue(self.get_status()['ready'])

    def test_lost_download_ends(self):
        self.start()
        self.age(STALL_TIMEOUT)
        self.assertEqual(self.get_status()['status'], 'downloading')
        self.age(INACTIVE_TIMEOUT + 1)
        status = self.get_status()
        self.assertEqual(status['status'], 'error')
        self.assertIn('interrupted', status['error'])
        self.assertEqual(self.start().status_code, 201)
        old, new = [call.args for call in self.delay.call_args_list]
        with patch('torrents.tasks.fetch_torrent_file', side_effect=ValueError) as run:
            download_and_transcode(*old)
            run.assert_not_called()
            with self.assertRaises(ValueError):
                download_and_transcode(*new)
        self.assertEqual(self.get_status()['error'], 'The download failed.')

    def test_completed_download_is_kept(self):
        self.start()
        self.age(INACTIVE_TIMEOUT * 100, status='completed')
        self.assertEqual(self.get_status()['status'], 'completed')

    def test_redis_down(self):
        self.delay.side_effect = OperationalError
        self.assertEqual(self.start().status_code, 503)
        self.assertEqual(self.get_status()['status'], 'error')
        self.delay.side_effect = None
        self.assertEqual(self.start().status_code, 201)

    def test_frozen_transcode_server(self):
        self.start()
        with patch('torrents.tasks.fetch_torrent_file', return_value=b''), patch('torrents.tasks.lt'), patch('torrents.tasks.notify'), \
                patch('torrents.tasks.get_torrent_files', return_value=[(0, 'video.mkv', 1)]), \
                patch('torrents.tasks.requests.post', side_effect=requests.ReadTimeout) as post:
            with self.assertRaises(Exception):
                download_and_transcode(*self.delay.call_args.args)
        self.assertEqual(post.call_args.kwargs['timeout'], (STALL_TIMEOUT, STALL_TIMEOUT))
        self.assertEqual(self.get_status()['error_code'], 'transcode_unreachable')
