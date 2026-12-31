import tempfile
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.core.cache import caches
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from config.exceptions import InsufficientStorage
from torrents import tasks
from torrents.models import DownloadMedia, PreviewViewer, Torrent
from torrents.preview import get_preview_size
from torrents.selection import get_best_torrent
from torrents.tests_launch import SETTINGS, create_media, create_torrent
from users.models import User

PIECE = 1024
PIECES = 100


class FakeHandle:
    def __init__(self, path):
        self.path = path
        self.priorities = [4] * PIECES

    def get_piece_priorities(self):
        return self.priorities

    def prioritize_pieces(self, priorities):
        self.priorities = priorities

    def set_piece_deadline(self, piece, deadline):
        self.priorities[piece] = self.priorities[piece] or 1

    def have_piece(self, piece):
        return self.priorities[piece] > 0

    def status(self):
        wanted = sum(1 for priority in self.priorities if priority) * PIECE
        return SimpleNamespace(total_wanted_done=wanted, progress=1)


class FakeClock:
    def __init__(self, on_sleep):
        self.now = 1000
        self.sleeps = 0
        self.on_sleep = on_sleep

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds
        self.sleeps += 1
        self.on_sleep(self.sleeps)


@override_settings(**SETTINGS)
class PreviewTests(TestCase):
    def setUp(self):
        caches['default'].clear()
        self.media = create_media()
        self.torrent = create_torrent(self.media, 't')
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.streams, self.torrents = self.directory / 'streams', self.directory / 'torrents'
        self.enter(override_settings(STREAM_DIR=self.streams, TORRENT_DIR=self.torrents))
        for name, value in (('torrents.tasks.STREAM_DIR', self.streams), ('torrents.views.settings.STREAM_DIR', self.streams),
                            ('torrents.tasks.TORRENT_DIR', self.torrents), ('torrents.preview.MAX_BUSY_WORKERS', 2),
                            ('torrents.tasks.PREVIEW_STOP_DELAY', 0), ('torrents.preview.MIN_PREVIEW_SIZE', 1)):
            self.enter(patch(name, value))
        self.delay = self.enter(patch('torrents.tasks.download_and_transcode.delay'))
        self.make_room = self.enter(patch('torrents.tasks.ensure_disk_space'))
        self.check_room = self.enter(patch('torrents.tasks.check_disk_space'))
        self.user = User.objects.create_user('user')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.guest = APIClient()
        self.clients = {'a': self.client}

    def enter(self, context):
        value = context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)
        return value

    def open(self, viewer='a', id='t', client=None):
        if viewer not in self.clients:
            self.clients[viewer] = APIClient()
            self.clients[viewer].force_authenticate(User.objects.create_user(viewer))
        response = (client or self.clients[viewer]).post(f'/api/v1/torrents/{id}/preview/', {'viewer': viewer}, format='json')
        self.assertEqual(response.status_code, 200)
        return response.json()

    def expire(self, viewer='a'):
        PreviewViewer.objects.filter(id=viewer).update(opened_at=timezone.now() - timedelta(minutes=16))

    def watch(self, client=None, id='t'):
        return (client or self.client).post(f'/api/v1/torrents/{id}/', {}, format='json')

    def get_download(self):
        return DownloadMedia.objects.filter(id='t').first()

    def read(self, on_sleep):
        video = self.torrents / 't' / 'video.mkv'
        video.parent.mkdir(parents=True, exist_ok=True)
        content = bytes(range(256)) * (PIECE * PIECES // 256)
        video.write_bytes(content)
        info = MagicMock()
        info.piece_length.return_value, info.num_pieces.return_value = PIECE, PIECES
        info.files.return_value.file_offset.return_value = 0
        self.received = b''
        with patch('torrents.tasks.time', FakeClock(on_sleep)):
            for data in tasks.read_video(FakeHandle(video), info, (0, 'video.mkv', len(content)), video, self.torrent, 't', {}, self.get_download().job):
                self.received += data
        return content

    def test_opened(self):
        self.assertEqual(self.open(), {'status': 'downloading', 'is_preview': True})
        self.assertEqual(self.open('b'), {'status': 'downloading', 'is_preview': True})
        self.delay.assert_called_once()
        self.make_room.assert_not_called()
        self.assertIsNone(self.get_download().requested_by)
        self.assertEqual(PreviewViewer.objects.count(), 2)

    def test_watched(self):
        self.open()
        self.assertEqual(self.watch().status_code, 201)
        self.delay.assert_called_once()
        download = self.get_download()
        self.assertEqual((download.is_preview, download.requested_by, download.viewers.count()), (False, self.user, 0))
        self.assertEqual(self.open(), {'status': 'downloading', 'is_preview': False})
        self.expire()
        self.assertFalse(tasks.stop_unwanted_preview('t', download.job))

    def test_blocked_then_watched(self):
        self.open()
        seen = {}

        def on_sleep(count):
            if count == 5000:
                seen['blocked'], seen['progress'] = len(self.received), self.get_download().progress
                self.watch()

        content = self.read(on_sleep)
        self.assertEqual((seen['blocked'], seen['progress']), (3 * PIECE, 3))
        self.assertEqual(self.received, content)

    def test_expired(self):
        self.open()
        self.open('b')
        self.expire()
        with self.assertRaises(tasks.PreviewAbandoned):
            self.read(lambda count: self.expire('b') if count == 5 else None)
        self.assertEqual(len(self.received), 3 * PIECE)

    def test_files_deleted_once_expired(self):
        self.open()
        (self.streams / 't').mkdir(parents=True)

        def abandon(*args):
            args[6]['error'] = tasks.PreviewAbandoned()
            raise args[6]['error']
            yield

        def send(*args, data, **kwargs):
            (self.torrents / 't' / 'video.mkv').touch()
            next(data)

        with patch('torrents.tasks.fetch_torrent_file', return_value=b''), patch('torrents.tasks.lt'), \
                patch('torrents.tasks.get_torrent_files', return_value=[(0, 'video.mkv', 1)]), \
                patch('torrents.tasks.read_video', abandon), patch('torrents.tasks.requests.post', send):
            tasks.download_and_transcode(*self.delay.call_args.args)
        self.assertIsNone(self.get_download())
        self.assertFalse((self.streams / 't').exists() or (self.torrents / 't').exists())
        self.assertEqual(Torrent.objects.get(id='t').status, 'not-downloaded')

    def test_expired_before_the_start(self):
        self.open()
        self.expire()
        with patch('torrents.tasks.fetch_torrent_file') as fetch:
            tasks.download_and_transcode(*self.delay.call_args.args)
        fetch.assert_not_called()
        self.assertIsNone(self.get_download())

    def test_watched_while_being_stopped(self):
        self.open()
        job = self.get_download().job
        self.expire()
        self.assertTrue(tasks.stop_unwanted_preview('t', job))
        self.assertEqual(self.watch().status_code, 201)
        tasks.discard_preview(self.torrent, 't', job)
        self.assertEqual((self.get_download().status, self.get_download().is_preview), ('downloading', False))
        self.assertEqual(self.delay.call_count, 2)

    def test_never_on_a_tv(self):
        for agent in ('okhttp/4.12.0', 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/79.0.3945.79 Safari/537.36'):
            self.client.credentials(HTTP_USER_AGENT=agent)
            self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
            self.assertFalse(DownloadMedia.objects.exists())
        self.assertEqual(self.watch().status_code, 201)

    def test_kept_after_leaving_the_page(self):
        self.open()
        self.assertEqual(self.client.delete('/api/v1/torrents/t/preview/', {'viewer': 'a'}, format='json').status_code, 204)
        self.assertFalse(tasks.stop_unwanted_preview('t', self.get_download().job))

    def test_deleted_after_fifteen_minutes_on_the_page(self):
        self.open()
        job = self.get_download().job
        PreviewViewer.objects.update(opened_at=timezone.now() - timedelta(minutes=14))
        self.open()
        self.assertFalse(tasks.stop_unwanted_preview('t', job))
        self.expire()
        self.open()
        self.assertTrue(tasks.stop_unwanted_preview('t', job))
        tasks.discard_preview(self.torrent, 't', job)
        self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
        self.assertTrue(self.browse('again', 't'))

    def test_opened_again_gives_more_time(self):
        self.open()
        self.expire()
        self.assertTrue(self.browse('again', 't'))
        self.assertFalse(tasks.stop_unwanted_preview('t', self.get_download().job))

    def test_preview_size(self):
        with patch('torrents.preview.MIN_PREVIEW_SIZE', 20):
            self.assertEqual([get_preview_size(size) for size in (10, 100, 1000)], [10, 20, 30])

    def test_failed_preview_is_deleted(self):
        self.open()
        DownloadMedia.objects.update(status='error', error='failed', active_at=timezone.now() - timedelta(minutes=5))
        tasks.expire_inactive_downloads()
        self.assertIsNotNone(self.get_download())
        PreviewViewer.objects.update(opened_at=timezone.now() - timedelta(minutes=16))
        tasks.expire_inactive_downloads()
        self.assertIsNone(self.get_download())

    def test_workers_are_kept_for_real_downloads(self):
        for id in ('u', 'v'):
            create_torrent(self.media, id)
        self.open()
        self.open('b', 'u')
        self.assertEqual(self.open('c', 'v'), {'status': 'not-downloaded', 'is_preview': False})
        self.assertEqual(self.watch(id='v').status_code, 201)

    def test_not_enough_space(self):
        self.check_room.side_effect = InsufficientStorage
        self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
        self.make_room.assert_not_called()

    def test_real_download_is_untouched(self):
        self.watch()
        self.assertEqual(self.open(), {'status': 'downloading', 'is_preview': False})
        self.assertFalse(PreviewViewer.objects.exists())

    def add_downloads(self, count):
        for number in range(count):
            DownloadMedia.objects.create(id=f'real-{number}', torrent=create_torrent(self.media, f'real-{number}'))

    def test_disabled_for_a_user(self):
        self.assertTrue(self.user.automatic_download)
        self.user.automatic_download = False
        self.user.save()
        self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
        self.assertFalse(DownloadMedia.objects.exists())
        self.assertTrue(self.open('b')['is_preview'])
        self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
        self.assertEqual(PreviewViewer.objects.get().id, 'b')
        self.assertEqual(self.watch().status_code, 201)
        self.assertEqual(self.open(), {'status': 'downloading', 'is_preview': False})

    def test_checkbox_in_the_admin(self):
        self.client.force_login(User.objects.create_superuser('admin'))
        url = f'/admin/users/user/{self.user.pk}/change/'
        form = self.client.get(url).context['adminform'].form
        self.assertTrue(form['automatic_download'].value())
        data = {name: form[name].value() for name in form.fields if form[name].value() not in (None, False)}
        del data['automatic_download']
        self.assertEqual(self.client.post(url, data).status_code, 302)
        self.user.refresh_from_db()
        self.assertFalse(self.user.automatic_download)

    def test_other_downloads(self):
        self.enter(patch('torrents.preview.MAX_BUSY_WORKERS', 9))
        self.add_downloads(4)
        self.assertEqual(self.open(), {'status': 'not-downloaded', 'is_preview': False})
        DownloadMedia.objects.filter(id='real-0').update(status='completed')
        self.assertTrue(self.open()['is_preview'])

    def test_stopped_by_other_downloads(self):
        self.open()
        self.add_downloads(4)
        with self.assertRaises(tasks.PreviewAbandoned):
            self.read(lambda count: None)
        self.assertEqual(self.received, b'')

    def test_kept_once_downloaded(self):
        self.open()

        def on_sleep(count):
            if count == 5:
                self.add_downloads(4)
            elif count == 50:
                self.assertEqual(len(self.received), 3 * PIECE)
                self.watch()

        self.assertEqual(self.read(on_sleep), self.received)

    def test_guest(self):
        self.assertEqual(self.open(client=self.guest), {'status': 'not-downloaded', 'is_preview': False})
        self.open()
        self.assertFalse(self.open('guest', client=self.guest)['is_preview'])
        self.assertEqual(PreviewViewer.objects.get().id, 'a')
        self.assertEqual(self.watch(self.guest).status_code, 201)

    def browse(self, viewer, id):
        return self.open(viewer, id, self.client)['is_preview']

    def add_medias(self):
        for number, id in enumerate(('u', 'v', 'w'), 2):
            create_torrent(create_media(tmdb_id=number), id)
        self.enter(patch('torrents.preview.MAX_BUSY_WORKERS', 9))

    def fill_previews(self):
        self.add_medias()
        for viewer, id in (('1', 't'), ('2', 'u'), ('3', 'v')):
            self.assertTrue(self.browse(viewer, id))

    def test_three_previews_per_user(self):
        self.fill_previews()
        self.assertEqual(DownloadMedia.objects.filter(is_preview=True, status='downloading').count(), 3)
        self.assertFalse(self.browse('4', 'w'))
        self.assertFalse(DownloadMedia.objects.filter(id='w').exists())
        self.assertTrue(self.browse('5', 't'))
        self.assertTrue(self.open('b', 'w')['is_preview'])
        self.assertFalse(self.browse('4', 'w'))
        self.assertEqual(self.watch(id='w').status_code, 201)

    def test_next_preview_once_one_expired(self):
        self.fill_previews()
        self.assertFalse(self.browse('4', 'w'))
        self.expire('1')
        self.assertTrue(self.browse('4', 'w'))
        self.assertFalse(self.browse('5', 't'))

    def test_next_preview_once_one_is_watched(self):
        self.fill_previews()
        self.watch(id='u')
        self.assertTrue(self.browse('4', 'w'))

    def test_opened_again_while_being_stopped(self):
        self.open()
        job = self.get_download().job
        self.expire()
        self.assertTrue(tasks.stop_unwanted_preview('t', job))
        self.assertTrue(self.browse('again', 't'))
        tasks.discard_preview(self.torrent, 't', job)
        self.assertEqual((self.get_download().status, self.get_download().is_preview), ('downloading', True))

    def test_replaced_torrent(self):
        other = create_torrent(self.media, 'other')
        self.open()
        with patch('torrents.tasks.find_replacement', return_value=other):
            tasks.replace_unavailable_torrent(self.torrent, 't', self.torrents / 't', 'en', None, None, 0)
        download = DownloadMedia.objects.get(id='other')
        self.assertEqual((download.is_preview, download.viewers.get().id), (True, 'a'))

    def test_watched_while_being_replaced(self):
        other = create_torrent(self.media, 'other')
        self.open()

        start = tasks.start_download

        def start_and_watch(*args):
            result = start(*args)
            if args[0] == other:
                self.assertTrue(tasks.unlock_preview('t', self.user))
            return result

        with patch('torrents.tasks.find_replacement', return_value=other), patch('torrents.tasks.start_download', start_and_watch):
            tasks.replace_unavailable_torrent(self.torrent, 't', self.torrents / 't', 'en', None, None, 0)
        download = DownloadMedia.objects.get(id='other')
        self.assertEqual((download.is_preview, download.requested_by), (False, self.user))

    def test_shown_to_the_admin(self):
        self.open()
        self.client.force_authenticate(User.objects.create_superuser('admin'))

        def get_rows(query=''):
            rows = self.client.get(f'/api/v1/admin-panel/downloads/{query}').json()['results']
            return [(row['id'], row['is_preview'], row['requested_by'] and row['requested_by']['username']) for row in rows]

        self.assertEqual(get_rows(), [('t', True, None)])
        DownloadMedia.objects.update(status='error')
        self.assertEqual(get_rows(), [])
        DownloadMedia.objects.update(error='Stalled')
        self.assertEqual(get_rows(), [('t', True, None)])
        DownloadMedia.objects.update(status='downloading', error=None)
        Torrent.objects.update(file=b'x')
        self.assertEqual(get_rows('?imported=1'), [])
        self.watch()
        self.assertEqual(get_rows(), [('t', False, 'admin')])
        self.assertEqual(get_rows('?imported=1'), [('t', False, 'admin')])

    def test_stopped_preview_is_not_a_failure(self):
        create_torrent(self.media, 'worse', 3.4, quality='720p')
        torrents = list(Torrent.objects.all())
        DownloadMedia.objects.create(id='t', torrent=self.torrent, status='error', is_preview=True)
        self.assertEqual(get_best_torrent(torrents, self.media).id, 't')
        DownloadMedia.objects.update(error='failed')
        self.assertEqual(get_best_torrent(torrents, self.media).id, 'worse')
