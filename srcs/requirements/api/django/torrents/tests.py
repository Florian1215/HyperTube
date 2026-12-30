import json
import tempfile
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import Mock, patch

import libtorrent as lt
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.http import HttpRequest
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.test import APIClient

from config import settings as view_settings
from medias.models import Media
from torrents.fetch import get_or_fetch_torrent
from torrents.models import DownloadMedia, StreamSubtitle, Torrent, TorrentRequest
from torrents.tasks import check_requested_torrents, reopen_requests
from users.models import User, UserHistory
from users.watching import get_continue_watching


def create_torrent_file(name, files):
    storage = lt.file_storage()
    for file in files:
        storage.add_file(f'{name}/{file}', 1024)
    torrent = lt.create_torrent(storage, 16 * 1024)
    for piece in range(torrent.num_pieces()):
        torrent.set_hash(piece, b'0' * 20)
    return SimpleUploadedFile('file.torrent', lt.bencode(torrent.generate()))


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class AdminRequestsTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser('admin', password='x')
        self.user = User.objects.create_user('user', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.media = Media.objects.create(
            type='series', tmdb_id=94000, original_title='Vienna Blood', year='2019', release_date='2019-11-18', rating=7, vote_count=1,
            status='Ended', original_language='en', in_production=False, number_of_seasons=4)
        self.media.languages.create(lang='en', title='Vienna Blood', summary='')
        self.season = season = self.media.seasons.create(season_number=4, rating=7, release_date='2024-08-04')
        season.languages.create(lang='en', name='', overview='')
        self.episodes = [season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=90, rating=7,
                                                release_date='2024-08-04') for n in (1, 2)]

    def ask(self, user, **fields):
        return TorrentRequest.objects.create(user=user, media=self.media, season=self.season, **fields)

    def upload(self, torrent_request, *files):
        file = create_torrent_file('Vienna Blood S04', files)
        with patch('torrents.tasks.download_and_transcode.delay') as download, patch('torrents.tasks.ensure_disk_space'):
            response = self.client.post(f'/api/v1/admin-panel/requests/{torrent_request.id}/import/', {'file': file}, format='multipart')
        return response, download

    def give(self, torrent_request, user, new_user):
        return self.client.patch(f'/api/v1/admin-panel/requests/{torrent_request.id}/user/', {'user': user.id, 'new_user': new_user.id}, format='json')

    def test_season_given_a_pack(self):
        requested, other = self.ask(self.user), self.ask(self.admin)
        rows = self.client.get('/api/v1/admin-panel/requests/').data['results']
        self.assertEqual([(row['id'], row['season_number'], len(row['users'])) for row in rows], [(requested.id, 4, 2)])
        response, download = self.upload(requested, 'Vienna Blood S04E01 - pt1.mp4', 'Vienna Blood S04E02 - pt2.mp4', 'info.txt')
        self.assertEqual(response.status_code, 201)
        torrent_id = Torrent.objects.get().id
        self.assertEqual((response.data['id'], response.data['episode_number'], response.data['is_imported']), (f'{torrent_id}/e1', 1, True))
        self.assertEqual(download.call_count, 1)
        for episode in (1, 2):
            torrents = get_or_fetch_torrent(HttpRequest(), 94000, 'series', 4, episode)
            self.assertEqual([t.id for t in torrents], [torrent_id])
        for torrent_request in (requested, other):
            torrent_request.refresh_from_db()
            self.assertIsNotNone(torrent_request.available_at)
        reopen_requests(Torrent.objects.get(), 4)
        self.assertEqual(TorrentRequest.objects.filter(available_at__isnull=True).count(), 2)

    def test_incomplete_season_is_refused(self):
        response, download = self.upload(self.ask(self.user), 'Vienna Blood S04E02.mp4')
        self.assertEqual(response.status_code, 400)
        self.assertIn('missing episodes: 1.', response.data['detail'])
        download.assert_not_called()
        self.assertFalse(Torrent.objects.exists())

    def test_only_video_of_a_season_of_one_episode(self):
        self.episodes[1].delete()
        response, download = self.upload(self.ask(self.user), 'Vienna Blood.mp4')
        self.assertEqual((response.status_code, response.data['id']), (201, Torrent.objects.get().id))
        self.assertEqual(Torrent.objects.get().episode_number, 1)

    def test_request_given_to_a_user(self):
        torrent_request = self.ask(self.admin)
        self.assertEqual(self.give(torrent_request, self.admin, self.user).status_code, 204)
        users = self.client.get('/api/v1/admin-panel/requests/').data['results'][0]['users']
        self.assertEqual([(u['username'], u['is_admin']) for u in users], [('user', False)])

    def test_request_given_to_a_user_who_already_asked(self):
        first, second = self.ask(self.user), self.ask(self.admin)
        self.assertEqual(self.give(first, self.admin, self.user).status_code, 204)
        self.assertEqual(list(TorrentRequest.objects.values_list('id', 'user')), [(second.id, self.user.id)])

    def test_request_of_a_user_is_not_moved(self):
        torrent_request = self.ask(self.user)
        self.assertEqual(self.give(torrent_request, self.user, self.admin).status_code, 404)
        self.assertEqual(TorrentRequest.objects.get().user, self.user)

    def delete(self, torrent_request):
        return self.client.delete(f'/api/v1/admin-panel/requests/{torrent_request.id}/').status_code

    def test_deleted_for_everyone(self):
        torrent_request, _ = self.ask(self.user), self.ask(self.admin)
        available = self.ask(User.objects.create_user('other'), available_at=timezone.now())
        movie = TorrentRequest.objects.create(user=self.user, media=self.media)
        self.assertEqual([self.delete(torrent_request), self.delete(torrent_request), self.delete(available)], [204, 404, 404])
        self.assertEqual(set(TorrentRequest.objects.all()), {available, movie})

    def test_old_release_is_still_searched(self):
        torrent_request = self.ask(self.user)

        def find(media, season_number=None):
            Torrent.objects.create(id='found', media=media, season_number=season_number, title='Vienna Blood S04', size=1, url='https://example.com',
                                   seeders=1, peers=0, quality='', language='', published_at=timezone.now())

        with patch('torrents.fetch.fetch_torrents', side_effect=NotFound) as fetch:
            check_requested_torrents()
        self.assertTrue(fetch.called)
        self.assertEqual(len(self.client.get('/api/v1/admin-panel/requests/').data['results']), 1)
        with patch('torrents.fetch.fetch_torrents', side_effect=find):
            check_requested_torrents()
        torrent_request.refresh_from_db()
        self.assertIsNotNone(torrent_request.available_at)
        self.assertEqual(self.client.get('/api/v1/admin-panel/requests/').data['results'], [])

    def test_searched_after_a_failed_import(self):
        self.ask(self.user)
        Torrent.objects.create(id='failed', media=self.media, season_number=4, title='Vienna Blood S04', size=1, file=b'x', status='error',
                               seeders=0, peers=0, quality='', language='', published_at=timezone.now())
        with patch('torrents.tasks.fetch_torrents', side_effect=NotFound) as fetch:
            check_requested_torrents()
        fetch.assert_called_once_with(self.media, 4)
        self.assertIsNone(TorrentRequest.objects.get().available_at)

    def test_only_for_the_admins(self):
        torrent_request = self.ask(self.admin)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.delete(torrent_request), 403)
        self.assertEqual(self.give(torrent_request, self.admin, self.user).status_code, 403)

    def test_users_search(self):
        response = self.client.get('/api/v1/admin-panel/users/?search=USE')
        self.assertEqual([u['username'] for u in response.data['results']], ['user'])


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class SeasonRequestTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.media = Media.objects.create(
            type='series', tmdb_id=5, original_title='Series', year='2026', release_date='2026-01-01', rating=7, vote_count=1,
            status='Ended', original_language='en', in_production=False, number_of_seasons=1)
        self.media.languages.create(lang='en', title='Series', summary='')
        today = date.today()
        released, coming = (today - timedelta(days=10)).isoformat(), (today + timedelta(days=10)).isoformat()
        self.season = self.media.seasons.create(season_number=1, rating=7, release_date=released)
        self.season.languages.create(lang='en', name='', overview='')
        self.episodes = [self.season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=50, rating=7, release_date=day)
                         for n, day in ((1, released), (2, released), (3, coming))]
        self.url = '/api/v1/series/5/torrents/request/?season_number=1'

    def add_torrent(self, episode_number):
        Torrent.objects.create(id=f't{episode_number}', media=self.media, season_number=1, episode_number=episode_number, title='Series', size=1,
                               url='https://example.com', seeders=1, peers=0, quality='', language='', published_at=timezone.now())

    def watch(self, episode):
        UserHistory.objects.create(user=self.user, media=self.media, episode=self.episodes[episode - 1], complete=True)

    def continue_watching(self):
        return [history.episode.episode_number for history in get_continue_watching(Mock(user=self.user, headers={}, META={}, COOKIES={}), self.user.id)]

    def check(self):
        with patch('torrents.fetch.fetch_torrents', side_effect=NotFound):
            check_requested_torrents()
        return TorrentRequest.objects.get().available_at is not None

    def test_whole_season_is_requested(self):
        self.assertEqual(self.client.post(f'{self.url}&episode_number=2').data, {'requested': True})
        self.assertEqual(self.client.post(self.url).data, {'requested': True})
        self.assertEqual(TorrentRequest.objects.get().season, self.season)
        self.assertEqual(self.client.get(f'{self.url}&episode_number=1').data, {'requested': True})
        self.assertEqual(self.client.delete(self.url).data, {'requested': False})
        self.assertFalse(TorrentRequest.objects.exists())

    def test_season_number_is_required(self):
        self.assertEqual(self.client.post('/api/v1/series/5/torrents/request/').status_code, 400)

    def test_available_with_every_released_episode(self):
        self.client.post(self.url)
        self.assertFalse(self.check())
        self.add_torrent(1)
        self.assertFalse(self.check())
        self.add_torrent(2)
        self.assertTrue(self.check())
        self.assertEqual(self.continue_watching(), [1])
        self.assertEqual(self.client.get(self.url).data, {'requested': False})
        self.client.post(self.url)
        self.assertIsNone(TorrentRequest.objects.get().available_at)

    def test_available_with_a_pack(self):
        self.client.post(self.url)
        self.add_torrent(None)
        self.assertTrue(self.check())

    def test_watched_episode(self):
        self.client.post(self.url)
        self.watch(1)
        self.assertTrue(TorrentRequest.objects.exists())
        TorrentRequest.objects.update(available_at=timezone.now())
        self.watch(2)
        self.assertFalse(TorrentRequest.objects.exists())

    def test_nothing_left_to_watch(self):
        self.watch(1)
        self.watch(2)
        TorrentRequest.objects.create(user=self.user, media=self.media, season=self.season, available_at=timezone.now())
        self.assertEqual(self.continue_watching(), [])


class SeasonRequestMigrationTests(TransactionTestCase):
    def migrate(self, name):
        executor = MigrationExecutor(connection)
        executor.migrate([('torrents', name)])
        return executor.loader.project_state([('torrents', name)]).apps

    def test_episodes_become_their_season(self):
        latest = MigrationExecutor(connection).loader.graph.leaf_nodes('torrents')[0][1]
        self.addCleanup(self.migrate, latest)
        user, other = [User.objects.create_user(name, password='x').id for name in ('user', 'other')]
        media = HideRequestedMediaTests.create_movie(1)
        season = media.seasons.create(season_number=1, rating=7, release_date='2019-11-18')
        episodes = [season.episodes.create(serie=media, episode_number=n, episode_type='standard', runtime=1, rating=7, release_date='').id for n in (1, 2)]
        old = self.migrate('0009_streamsubtitle').get_model('torrents', 'TorrentRequest')
        now = timezone.now()
        old.objects.create(user_id=user, media_id=media.id, episode_id=episodes[0], available_at=now)
        old.objects.create(user_id=user, media_id=media.id, episode_id=episodes[1])
        old.objects.create(user_id=other, media_id=media.id, episode_id=episodes[1], available_at=now)
        old.objects.create(user_id=other, media_id=media.id)
        new = self.migrate('0010_torrentrequest_season').get_model('torrents', 'TorrentRequest')
        self.assertEqual(list(new.objects.order_by('id').values_list('user_id', 'season_id', 'available_at')),
                         [(user, season.id, None), (other, season.id, now), (other, None, None)])


class HideRequestedMediaTests(TestCase):
    def setUp(self):
        self.user, self.other = User.objects.create_user('user', password='x'), User.objects.create_user('other', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.requested, self.started = [self.create_movie(tmdb_id) for tmdb_id in (1, 2)]

    @staticmethod
    def create_movie(tmdb_id):
        media = Media.objects.create(type='movies', tmdb_id=tmdb_id, original_title='Movie', year='2019', release_date='2019-11-18', rating=7,
                                     vote_count=1, status='Released', original_language='en')
        media.languages.create(lang='en', title='Movie', summary='')
        return media

    def get_continue_watching(self, user):
        response = self.client.get(f'/api/v1/users/{user.id}/continue-watching/', headers={'Accept-Language': 'en'})
        self.assertEqual(response.status_code, 200)
        return {media['id']: media['requested'] for media in response.data['results']}

    def hide(self, media):
        return self.client.delete(f'/api/v1/movies/{media.tmdb_id}/continue-watching/')

    def test_only_the_requested_media_is_hidden(self):
        UserHistory.objects.create(user=self.user, media=self.started, progress=60, pourcent=10)
        TorrentRequest.objects.create(user=self.user, media=self.requested, available_at=timezone.now())
        TorrentRequest.objects.create(user=self.other, media=self.requested, available_at=timezone.now())
        self.assertEqual(self.get_continue_watching(self.user), {1: True, 2: False})
        self.assertEqual(self.hide(self.requested).status_code, 204)
        self.assertEqual(self.hide(self.started).status_code, 204)
        self.assertEqual(self.get_continue_watching(self.user), {2: False})
        self.assertEqual(TorrentRequest.objects.get().user, self.other)

    def test_waiting_request_is_kept(self):
        TorrentRequest.objects.create(user=self.user, media=self.requested)
        self.assertEqual(self.hide(self.requested).status_code, 204)
        self.assertEqual(TorrentRequest.objects.count(), 1)

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.hide(self.requested).status_code, 401)


class SubtitlesTests(TestCase):
    SRT = '1\n00:00:01,000 --> 00:00:02,500\n<font color="red">Déjà</font> vu\n\n2\n00:00:10,000 --> 00:00:12,000\n<i>Two</i>\nlines\n'

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        for target in (settings, view_settings):
            stream_dir = patch.object(target, 'STREAM_DIR', Path(directory.name).resolve())
            stream_dir.start()
            self.addCleanup(stream_dir.stop)
        self.client = APIClient()
        self.client.force_authenticate(User.objects.create_superuser('admin', password='x'))
        media = HideRequestedMediaTests.create_movie(1)
        torrent = Torrent.objects.create(id='import-1', media=media, title='Movie', file=b'x', size=1, seeders=0, peers=0, quality='', language='',
                                         season_number=1, published_at=timezone.now())
        self.download = DownloadMedia.objects.create(id='import-1/e2', torrent=torrent)
        self.directory = settings.STREAM_DIR / self.download.id
        self.directory.mkdir(parents=True)
        self.write('tracks.json', json.dumps({'audio': [], 'subtitles': [{'stream': 2, 'language': 'en', 'title': 'SDH', 'forced': False, 'file': 'sub_0.vtt'}]}))
        self.write('sub_0.vtt', 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n\n00:06.000 --> 00:07.000\nWorld\n\n')
        self.write('stream.m3u8', '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\ntrack_0.m3u8\n')
        self.write('track_0.m3u8', '#EXTM3U\n#EXTINF:5.0,\ntrack_0_00000.ts\n#EXTINF:5.0,\ntrack_0_00001.ts\n')
        self.write('track_0_00000.ts', '')
        self.url = f'/api/v1/admin-panel/downloads/{self.download.id}/subtitles/'

    def write(self, name, content):
        (self.directory / name).write_text(content, encoding='utf-8')

    def add(self, content=None, language='fr'):
        file = SimpleUploadedFile('movie.srt', self.SRT.encode() if content is None else content)
        return self.client.post(self.url, {'file': file, 'language': language}, format='multipart')

    def sync(self, file, offset):
        return self.client.patch(f'{self.url}{file}/', {'offset': offset}, format='json')

    def stream(self, name):
        response = APIClient().get(f'/api/v1/stream/{self.download.id}/{name}')
        self.assertEqual(response.status_code, 200)
        return b''.join(response).decode()

    def test_added_subtitle_is_synchronized_for_everyone(self):
        response = self.add()
        self.assertEqual(response.status_code, 201)
        file = response.data[0]['file']
        self.assertEqual([t['file'] for t in json.loads(self.stream('tracks.json'))['subtitles']], [file, 'sub_0.vtt'])
        self.assertEqual(self.stream(file), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nDéjà vu\n\n00:00:10.000 --> 00:00:12.000\n<i>Two</i>\nlines\n\n')
        self.assertEqual(self.sync(file, -5).data[0]['offset'], -5)
        self.assertEqual(self.stream(file), 'WEBVTT\n\n00:00:05.000 --> 00:00:07.000\n<i>Two</i>\nlines\n\n')
        self.assertIn('00:00:10.000', self.stream(f'{file}?raw=1'))
        self.assertIn('native_sub_1.m3u8', self.stream('native.m3u8'))
        self.assertNotIn('Two', self.stream('native_sub_0_0.vtt'))
        self.assertIn('00:00:05.000 --> 00:00:07.000\n<i>Two</i>', self.stream('native_sub_0_1.vtt'))

    def test_subtitle_of_the_video(self):
        self.assertEqual(self.sync('sub_0.vtt', 0.5).data[0]['offset'], 0.5)
        self.assertIn('00:00:01.500 --> 00:00:02.500\nHello', self.stream('sub_0.vtt'))
        self.assertEqual(self.sync('sub_0.vtt', 0).data[0]['offset'], 0)
        self.assertIn('00:01.000 --> 00:02.000\nHello', self.stream('sub_0.vtt'))
        self.assertEqual(self.client.delete(f'{self.url}sub_0.vtt/').status_code, 404)

    def test_kept_when_the_download_is_deleted(self):
        self.sync(self.add().data[0]['file'], 2)
        self.download.delete()
        self.assertEqual(StreamSubtitle.objects.get().offset, 2)

    def test_added_subtitle_is_removed(self):
        file = self.add().data[0]['file']
        self.assertEqual([s['file'] for s in self.client.delete(f'{self.url}{file}/').data], ['sub_0.vtt'])

    def test_encodings(self):
        for encoding in ('cp1252', 'utf-16', 'utf-8-sig'):
            file = self.add(self.SRT.replace('\n', '\r\n').encode(encoding)).data[-2]['file']
            self.assertIn('Déjà vu', self.stream(file))

    def test_invalid_values(self):
        self.assertEqual(self.add(b'not a subtitle').status_code, 400)
        self.assertEqual(self.add(language='../x').status_code, 400)
        for offset in ('x', None, 'nan', 'inf', 10_000):
            self.assertEqual(self.sync('sub_0.vtt', offset).status_code, 400)
        self.assertEqual(self.sync('sub_9.vtt', 1).status_code, 404)

    def test_only_for_the_admins(self):
        self.client.force_authenticate(User.objects.create_user('user', password='x'))
        self.assertEqual((self.add().status_code, self.sync('sub_0.vtt', 1).status_code), (403, 403))

    def test_imported_downloads(self):
        other = Torrent.objects.create(id='c411', media=self.download.torrent.media, title='Movie', url='https://example.com', size=1, seeders=0,
                                       peers=0, quality='', language='', published_at=timezone.now())
        DownloadMedia.objects.create(id='c411', torrent=other)
        response = self.client.get('/api/v1/admin-panel/downloads/?imported=1')
        self.assertEqual([d['id'] for d in response.data['results']], [self.download.id])
        response = self.client.get('/api/v1/admin-panel/downloads/')
        self.assertEqual({d['id']: d['is_imported'] for d in response.data['results']}, {self.download.id: True, 'c411': False})

    def test_imdb_id(self):
        with patch('users.admin_api.TMDBService.get_media', return_value={'imdb_id': 'tt0133093'}) as get_media:
            response = self.client.get(f'/api/v1/admin-panel/downloads/{self.download.id}/imdb/')
        self.assertEqual((response.status_code, response.data), (200, {'imdb_id': 'tt0133093'}))
        get_media.assert_called_once_with('movies', 1, False)
        self.assertEqual(self.client.get('/api/v1/admin-panel/downloads/unknown/imdb/').status_code, 404)
