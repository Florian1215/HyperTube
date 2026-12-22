from unittest.mock import patch

import libtorrent as lt
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpRequest
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from medias.models import Media
from torrents.fetch import get_or_fetch_torrent
from torrents.models import TorrentRequest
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
