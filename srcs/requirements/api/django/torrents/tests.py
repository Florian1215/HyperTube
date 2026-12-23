import json
import tempfile
from pathlib import Path
from unittest.mock import patch

import libtorrent as lt
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpRequest
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from config import settings as view_settings
from medias.models import Media
from torrents.fetch import get_or_fetch_torrent
from torrents.models import DownloadMedia, StreamSubtitle, Torrent, TorrentRequest
from users.models import User, UserHistory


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
        season = self.media.seasons.create(season_number=4, rating=7, release_date='2024-08-04')
        season.languages.create(lang='en', name='', overview='')
        self.episodes = [season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=90, rating=7,
                                                release_date='2024-08-04') for n in (1, 2)]

    def ask(self, user, episode=0, **fields):
        return TorrentRequest.objects.create(user=user, media=self.media, episode=self.episodes[episode], **fields)

    def give(self, torrent_request, user, new_user):
        return self.client.patch(f'/api/v1/admin-panel/requests/{torrent_request.id}/user/', {'user': user.id, 'new_user': new_user.id}, format='json')

    def test_season_pack_given_to_one_episode(self):
        """The whole season is available, and the requests of its other episodes are done too."""
        requested, other = self.ask(self.user), self.ask(self.admin, 1)
        file = create_torrent_file('Vienna Blood S04', ['Vienna Blood S04E01 - pt1.mp4', 'Vienna Blood S04E02 - pt2.mp4', 'info.txt'])
        with patch('torrents.imports.start_download') as start_download:
            response = self.client.post(f'/api/v1/admin-panel/requests/{requested.id}/import/', {'file': file}, format='multipart')
        self.assertEqual((response.status_code, response.data['is_season_pack']), (201, True))
        self.assertEqual(response.data['download_id'], f"{response.data['torrent_id']}/e1")
        self.assertEqual(start_download.call_count, 2)
        for episode in (1, 2):
            torrents = get_or_fetch_torrent(HttpRequest(), 94000, 'series', 4, episode)
            self.assertEqual([t.id for t in torrents], [response.data['torrent_id']])
        for torrent_request in (requested, other):
            torrent_request.refresh_from_db()
            self.assertIsNotNone(torrent_request.available_at)

    def test_request_given_to_a_user(self):
        torrent_request = self.ask(self.admin)
        self.assertEqual(self.give(torrent_request, self.admin, self.user).status_code, 204)
        users = self.client.get('/api/v1/admin-panel/requests/').data['results'][0]['users']
        self.assertEqual([(u['username'], u['is_admin']) for u in users], [('user', False)])

    def test_request_given_to_a_user_who_already_asked(self):
        first, second = self.ask(self.user), self.ask(self.admin)
        # the id of the row is the one of the first request, not made by the admin
        self.assertEqual(self.give(first, self.admin, self.user).status_code, 204)
        self.assertEqual(list(TorrentRequest.objects.values_list('id', 'user')), [(second.id, self.user.id)])

    def test_request_of_a_user_is_not_moved(self):
        torrent_request = self.ask(self.user)
        self.assertEqual(self.give(torrent_request, self.user, self.admin).status_code, 404)
        self.assertEqual(TorrentRequest.objects.get().user, self.user)

    def test_only_for_the_admins(self):
        torrent_request = self.ask(self.admin)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.give(torrent_request, self.admin, self.user).status_code, 403)

    def test_users_search(self):
        response = self.client.get('/api/v1/admin-panel/users/?search=USE')
        self.assertEqual([u['username'] for u in response.data['results']], ['user'])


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
    """The subtitles added and synchronized by an admin, as every player gets them."""
    SRT = '1\n00:00:01,000 --> 00:00:02,500\n<font color="red">Déjà</font> vu\n\n2\n00:00:10,000 --> 00:00:12,000\n<i>Two</i>\nlines\n'

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        # the views read the module of the settings itself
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
        # the editor of the admins needs the times of the file
        self.assertIn('00:00:10.000', self.stream(f'{file}?raw=1'))
        # the native player of iOS has it too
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

    def test_imdb_id(self):
        with patch('users.admin_api.TMDBService.get_media', return_value={'imdb_id': 'tt0133093'}) as get_media:
            response = self.client.get(f'/api/v1/admin-panel/downloads/{self.download.id}/imdb/')
        self.assertEqual((response.status_code, response.data), (200, {'imdb_id': 'tt0133093'}))
        get_media.assert_called_once_with('movies', 1, False)
        self.assertEqual(self.client.get('/api/v1/admin-panel/downloads/unknown/imdb/').status_code, 404)
