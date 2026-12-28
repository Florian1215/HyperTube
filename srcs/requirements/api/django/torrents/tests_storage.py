import os
import tempfile
from datetime import timedelta
from pathlib import Path
from unittest import skipIf
from unittest.mock import patch

from django.conf import settings
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from config.exceptions import InsufficientStorage
from medias.models import Media
from torrents import storage
from torrents.models import DownloadMedia, Torrent
from torrents.storage import GB, ensure_disk_space
from torrents.tasks import delete_previous_episode, free_disk_space
from users.models import User, UserHistory

LOCAL = {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}


@override_settings(NTFY_TOPIC='', CACHES={'default': LOCAL, 'local': LOCAL})
class DiskSpaceTests(TestCase):
    """Each download frees 5 GB of a disk that starts with 5 GB free."""
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.count = 0
        for patcher in (patch.object(settings, 'STREAM_DIR', self.directory / 'streams'),
                        patch.object(settings, 'TORRENT_DIR', self.directory / 'torrents'),
                        patch.object(storage, 'get_free_space', self.get_free_space)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.user = User.objects.create_user('user')
        self.other = User.objects.create_user('other')
        self.now = timezone.now()

    def get_free_space(self):
        return (5 + 5 * (self.count - DownloadMedia.objects.count())) * GB

    def create_media(self, type, **fields):
        return Media.objects.create(type=type, tmdb_id=Media.objects.count() + 1, original_title='Media', year='2025', rating=8, vote_count=8,
                                    release_date='2025-01-01', status='Released', original_language='en', **fields)

    def create_serie(self, episodes):
        serie = self.create_media('series', number_of_seasons=1, number_of_episodes=episodes)
        season = serie.seasons.create(season_number=1, rating=8, release_date='2025-01-01')
        return [season.episodes.create(serie=serie, episode_number=n, episode_type='standard', runtime=50, rating=8)
                for n in range(1, episodes + 1)]

    def create_torrent(self, id, media, size=1, **fields):
        return Torrent.objects.create(id=id, media=media, title=id, url='https://example.com', size=size, seeders=1, peers=1, quality='1080p',
                                      language='VO', published_at=self.now, **fields)

    def download(self, torrent, days, stream_id=None, user=None, **fields):
        """Downloaded 20 days ago, and played for the last time this number of days ago."""
        stream_id = stream_id or torrent.id
        (settings.STREAM_DIR / stream_id).mkdir(parents=True)
        (settings.STREAM_DIR / stream_id / 'stream.m3u8').touch()
        download = DownloadMedia.objects.create(id=stream_id, torrent=torrent, requested_by=user or self.user, status='completed',
                                                last_watched_at=self.now - timedelta(days=days), **fields)
        DownloadMedia.objects.filter(id=stream_id).update(created_at=self.now - timedelta(days=20))
        self.count += 1
        return download

    def movie(self, id, days, **fields):
        media = self.create_media('movies')
        self.download(self.create_torrent(id, media), days, **fields)
        return media

    def watch(self, media, episode=None, user=None, days=1, complete=True):
        UserHistory.objects.create(user=user or self.user, media=media, episode=episode, complete=complete, progress=100,
                                   watched_at=self.now - timedelta(days=days) if complete else None)

    def get_order(self):
        """The ids, in the order make_room deletes them."""
        deleted = []
        delete = DownloadMedia.delete

        def spy(download):
            deleted.append(download.id)
            return delete(download)

        with patch.object(DownloadMedia, 'delete', spy):
            storage.make_room(1000 * GB)
        return deleted

    def test_order(self):
        # the least recently played are the last ones to delete, but for the same priority
        self.movie('not-watched', 19)
        self.watch(self.movie('partial', 18), complete=False)
        self.watch(self.movie('movie-old', 17))
        self.watch(self.movie('movie-new', 16))
        first, second = self.create_serie(2)
        pack = self.create_torrent('pack', first.serie, season_number=1)
        self.download(pack, 15, 'pack/e1')
        self.download(pack, 14, 'pack/e2')
        self.watch(first.serie, first)
        finished = self.create_serie(1)[0]
        self.download(self.create_torrent('finished', finished.serie, season_number=1, episode_number=1), 5)
        self.watch(finished.serie, finished)
        self.assertEqual(self.get_order(), ['finished', 'pack/e1', 'movie-old', 'movie-new', 'not-watched', 'partial', 'pack/e2'])

    def test_complete_pack(self):
        first, second = self.create_serie(2)
        pack = self.create_torrent('pack', first.serie)
        self.download(pack, 10, 'pack/s1e1')
        self.download(pack, 5, 'pack/s1e2')
        self.watch(first.serie, second)
        self.assertEqual(self.get_order(), ['pack/s1e2', 'pack/s1e1'])

    def test_watched_by_the_one_who_downloaded(self):
        self.movie('mine', 10)
        # finished by someone else only, watched before the download, and still being watched by someone else
        self.watch(self.movie('other', 9), user=self.other)
        self.watch(self.movie('again', 8), days=300)
        shared = self.movie('shared', 7)
        self.watch(shared)
        self.watch(shared, user=self.other, complete=False)
        self.watch(self.movie('watched', 6))
        self.assertEqual(self.get_order(), ['watched', 'mine', 'other', 'again', 'shared'])

    def test_being_watched_is_kept(self):
        self.watch(self.movie('now', 0))
        self.assertEqual(self.get_order(), [])

    def test_15_gb_before_a_download(self):
        for i in range(4):
            self.movie(f'm{i}', 10 - i)
        small = self.create_torrent('small', self.create_media('movies'), size=1)
        ensure_disk_space(small)
        self.assertEqual(set(DownloadMedia.objects.values_list('id', flat=True)), {'m2', 'm3'})
        ensure_disk_space(small)
        self.assertEqual(DownloadMedia.objects.count(), 2)
        # a big one needs more
        with self.assertRaises(InsufficientStorage):
            ensure_disk_space(self.create_torrent('big', self.create_media('movies'), size=40))

    @skipIf(os.getuid() == 0, 'root can delete everything')
    def test_files_without_permission(self):
        for i in range(4):
            self.movie(f'm{i}', 10 - i)
        locked = settings.STREAM_DIR / 'm0'
        locked.chmod(0o555)
        self.addCleanup(locked.chmod, 0o755)
        with patch('torrents.storage.notify') as notify:
            free_disk_space()
        self.assertEqual(set(DownloadMedia.objects.values_list('id', flat=True)), {'m0', 'm3'})
        self.assertTrue((locked / 'stream.m3u8').exists())
        notify.assert_called_once()

    def test_night_check_without_enough_space(self):
        self.movie('m0', 10)
        with patch('torrents.storage.notify') as notify:
            free_disk_space()
        self.assertEqual(notify.call_args.args[0], 'Not enough disk space')

    def get_kept(self, episode):
        delete_previous_episode(self.user.id, episode.id)
        return set(DownloadMedia.objects.values_list('id', flat=True))

    def create_pack(self, episodes=3):
        episodes = self.create_serie(episodes)
        pack = self.create_torrent('pack', episodes[0].serie, season_number=1)
        for episode in episodes:
            self.download(pack, 5, f'pack/e{episode.episode_number}')
        return episodes

    def test_previous_episode(self):
        first, second, third = self.create_pack()
        # not finished: kept
        self.assertEqual(len(self.get_kept(second)), 3)
        self.watch(first.serie, first)
        # only the one just before
        self.assertEqual(len(self.get_kept(third)), 3)
        self.assertEqual(len(self.get_kept(first)), 3)
        self.assertEqual(self.get_kept(second), {'pack/e2', 'pack/e3'})
        self.assertFalse((settings.STREAM_DIR / 'pack/e1').exists())
        self.assertTrue((settings.STREAM_DIR / 'pack/e2').exists())

    def test_previous_episode_of_the_season_before(self):
        last = self.create_serie(1)[0]
        season = last.serie.seasons.create(season_number=2, rating=8, release_date='2025-01-01')
        following = season.episodes.create(serie=last.serie, episode_number=1, episode_type='standard', runtime=50, rating=8)
        self.download(self.create_torrent('last', last.serie, season_number=1, episode_number=1), 5)
        self.watch(last.serie, last)
        self.assertEqual(self.get_kept(following), set())

    def test_previous_episode_watched_by_someone_else(self):
        first, second, _ = self.create_pack()
        self.watch(first.serie, first)
        self.watch(first.serie, first, user=self.other, complete=False)
        self.assertEqual(len(self.get_kept(second)), 3)
        # they just opened it: nothing is saved yet
        UserHistory.objects.filter(user=self.other).delete()
        DownloadMedia.objects.filter(id='pack/e1').update(last_watched_at=timezone.now())
        self.assertEqual(len(self.get_kept(second)), 3)

    def test_previous_episode_downloaded_by_someone_else(self):
        first, second, _ = self.create_pack()
        DownloadMedia.objects.update(requested_by=self.other)
        self.watch(first.serie, first)
        self.assertEqual(len(self.get_kept(second)), 3)
        self.watch(first.serie, first, user=self.other)
        self.assertEqual(self.get_kept(second), {'pack/e2', 'pack/e3'})

    def test_previous_episode_once_the_next_one_is_started(self):
        _, second, _ = self.create_pack()
        client = APIClient()
        client.force_authenticate(self.user)
        with patch('medias.views.get_or_fetch_media', return_value=second.serie), \
                patch('medias.views.get_or_fetch_season', return_value=second.season), \
                patch('medias.views.delete_previous_episode.delay') as delay:
            for count, calls in ((4, 0), (5, 1), (6, 1)):
                response = client.patch(f'/api/v1/series/{second.serie.tmdb_id}/progress/', {
                    'progress': 60 * count, 'pourcent': 10, 'watched_minutes': list(range(count)), 'duration': 3000,
                    'season_number': 1, 'episode_number': 2}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(delay.call_count, calls)
            delay.assert_called_once_with(self.user.id, second.id)
