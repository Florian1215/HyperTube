import io
import zipfile
from datetime import date, datetime, timedelta, timezone as tz
from unittest.mock import Mock, patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.test import APIClient

from medias.models import Media
from users.letterboxd import Log, choose_movie, fetch_feed, import_film, import_logs, sync_feed
from users.models import LetterboxdAccount, User, UserHistory, UserWatchlist
from users.tasks import import_letterboxd_export

FEED = '''<?xml version='1.0' encoding='utf-8'?>
<rss version="2.0" xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org"><channel>
<item><title>Fight Club, 1999</title><guid isPermaLink="false">letterboxd-watch-12</guid>
<letterboxd:watchedDate>2026-12-19</letterboxd:watchedDate><letterboxd:rewatch>Yes</letterboxd:rewatch><tmdb:movieId>550</tmdb:movieId></item>
<item><title>A list</title><guid isPermaLink="false">letterboxd-list-3</guid></item>
</channel></rss>'''


def at(day, hour=21):
    return datetime(2026, 12, day, hour, tzinfo=tz.utc)


def create_movie(tmdb_id=550, title='Fight Club', year='1999'):
    media = Media.objects.create(type='movies', tmdb_id=tmdb_id, original_title=title, year=year, release_date=f'{year}-10-10', rating=8,
                                 vote_count=1, status='Released', original_language='en', fetched_at=timezone.now(), collection_id=0)
    media.languages.create(lang='en', title=title, summary='')
    return media


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class LetterboxdTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.account = LetterboxdAccount.objects.create(user=self.user, username='user')
        self.media = create_movie()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def watch(self, watched_at, updated_at=None, **fields):
        view = UserHistory.objects.create(user=self.user, media=self.media, watched_at=watched_at, **{'complete': True, 'pourcent': 100, **fields})
        UserHistory.objects.filter(id=view.id).update(updated_at=updated_at or watched_at or timezone.now())
        return view

    def log(self, *logs, **kwargs):
        import_logs(self.user, self.media, list(logs), **kwargs)

    def views(self):
        return list(UserHistory.objects.filter(user=self.user).order_by('watched_at', 'id'))

    def film(self, **fields):
        return {'name': 'Fight Club', 'year': '1999', 'logs': [], 'watched': None, 'watchlist': None, **fields}

    # views

    def test_view_of_hypertube_is_linked(self):
        """Logged the day after, or after midnight: the same view, with the exact time of HyperTube."""
        view = self.watch(at(19))
        for _ in range(2):
            self.log(Log(date(2026, 12, 20), id='1'))
        [linked] = self.views()
        self.assertEqual((linked.id, linked.watched_at, linked.letterboxd_date), (view.id, at(19), date(2026, 12, 20)))

    def test_other_views_are_added(self):
        self.watch(at(19))
        self.log(Log(date(2020, 5, 1)), Log(date(2026, 12, 19), rewatch=True))
        old, new = self.views()
        self.assertEqual((old.watched_at.date(), old.updated_at.date(), old.rewatch), (date(2020, 5, 1), date(2020, 5, 1), False))
        self.assertEqual((new.watched_at, new.rewatch), (at(19), True))

    def test_two_views_in_a_row(self):
        self.watch(at(18))
        self.watch(at(19))
        self.log(Log(date(2026, 12, 18)), Log(date(2026, 12, 20)))
        self.assertEqual([view.letterboxd_date.day for view in self.views()], [18, 20])
        self.log(Log(date(2026, 12, 19), id='new'))
        self.assertEqual(len(self.views()), 3)

    def test_view_without_date_gets_the_one_of_the_log(self):
        self.watch(None)
        self.log(Log(date(2025, 3, 2)))
        [view] = self.views()
        self.assertEqual(view.watched_at.date(), date(2025, 3, 2))

    def test_rewatch_is_not_the_view_without_date(self):
        self.watch(None)
        self.log(Log(date(2025, 3, 2), rewatch=True))
        self.assertEqual(len(self.views()), 2)

    def test_movie_finished_elsewhere(self):
        self.watch(None, updated_at=at(18), complete=False, progress=4000, pourcent=60)
        self.log(Log(date(2026, 12, 19)))
        [view] = self.views()
        self.assertEqual((view.complete, view.pourcent, view.watched_at), (True, 100, at(18)))

    def test_log_date_changed(self):
        self.log(Log(date(2026, 12, 1), id='1'))
        self.log(Log(date(2026, 11, 1), id='1'))
        [view] = self.views()
        self.assertEqual((view.watched_at.date(), view.letterboxd_date), (date(2026, 11, 1), date(2026, 11, 1)))
        # without its id, from the exported diary
        self.log(Log(date(2026, 11, 2)), whole_diary=True)
        [view] = self.views()
        self.assertEqual(view.watched_at.date(), date(2026, 11, 2))

    # feed

    def sync(self, feed):
        with patch('users.letterboxd.fetch_feed', return_value=feed):
            sync_feed(self.account)

    def test_read_feed(self):
        with patch('users.letterboxd.requests.get', return_value=Mock(content=FEED.encode())):
            self.assertEqual(fetch_feed('user'), [(550, Log(date(2026, 12, 19), True, '12'))])

    def test_deleted_view_does_not_come_back(self):
        feed = [(550, Log(date(2026, 12, 19), id='1'))]
        self.sync(feed)
        self.assertEqual(len(self.views()), 1)
        UserHistory.objects.all().delete()
        self.sync(feed)
        self.assertEqual(self.views(), [])
        self.sync([(550, Log(date(2026, 12, 22), id='2')), *feed])
        self.assertEqual([view.letterboxd_id for view in self.views()], ['2'])

    def test_movie_being_watched_waits(self):
        view = self.watch(None, complete=False, progress=4000, pourcent=60)
        feed = [(550, Log(timezone.now().date(), id='1'))]
        self.sync(feed)
        self.assertEqual((self.account.seen_ids, self.views()[0].complete), ([], False))
        UserHistory.objects.filter(id=view.id).update(complete=True, watched_at=timezone.now())
        self.sync(feed)
        self.assertEqual([view.letterboxd_id for view in self.views()], ['1'])

    # exported files

    @patch('users.letterboxd.find_tmdb_id', return_value=550)
    def test_watched_and_watchlist(self, _):
        import_film(self.account, self.film(watched='2024-01-01'), 'en')
        import_film(self.account, self.film(watched='2024-01-01'), 'en')
        [view] = self.views()
        self.assertEqual((view.complete, view.watched_at, view.updated_at.date()), (True, None, date(2024, 1, 1)))
        # watched since it was added to the watchlist, then added again to be rewatched
        import_film(self.account, self.film(watchlist='2023-01-01'), 'en')
        self.assertFalse(UserWatchlist.objects.exists())
        import_film(self.account, self.film(watchlist='2025-01-01'), 'en')
        self.assertEqual(UserWatchlist.objects.get().created_at.date(), date(2025, 1, 1))
        import_film(self.account, self.film(logs=[{'date': '2025-02-01', 'rewatch': True}]), 'en')
        self.assertFalse(UserWatchlist.objects.exists())

    def upload(self, *files):
        with patch('users.letterboxd_api.import_letterboxd_export.delay') as delay:
            return self.client.post('/api/v1/users/letterboxd/import/', {'file': files}, format='multipart'), delay

    def test_upload(self):
        diary = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-12-20,Fight Club,1999,https://boxd.it/x,4,Yes,,2026-12-19\n'
        watched = 'Date,Name,Year,Letterboxd URI\n2026-12-20,Fight Club,1999,https://boxd.it/x\n2020-01-01,"Me, Myself",2000,https://boxd.it/y\n'
        content = io.BytesIO()
        with zipfile.ZipFile(content, 'w') as archive:
            archive.writestr('letterboxd-user/diary.csv', diary)
            archive.writestr('letterboxd-user/watched.csv', watched)
            archive.writestr('letterboxd-user/deleted/diary.csv', diary.replace('Fight Club', 'Deleted'))
        expected = [self.film(logs=[{'date': '2026-12-19', 'rewatch': True}], watched='2026-12-20'),
                    self.film(name='Me, Myself', year='2000', watched='2020-01-01')]
        response, delay = self.upload(SimpleUploadedFile('export.zip', content.getvalue()))
        self.assertEqual((response.status_code, response.data['status'], response.data['total']), (200, 'importing', 2))
        self.assertEqual(delay.call_args.args[1], expected)
        response, _ = self.upload(SimpleUploadedFile('export.zip', content.getvalue()))
        self.assertEqual(response.status_code, 400)
        LetterboxdAccount.objects.update(updated_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(self.client.get('/api/v1/users/letterboxd/').data['status'], 'error')
        # unzipped by Safari
        response, delay = self.upload(SimpleUploadedFile('diary.csv', diary.encode()), SimpleUploadedFile('watched.csv', watched.encode()))
        self.assertEqual(delay.call_args.args[1], expected)

    def test_invalid_uploads(self):
        for file in (('export.zip', b'no'), ('other.csv', b'Name\nx'), ('diary.csv', b'Name\nx'), ('diary.csv', b'\xff\xfe')):
            response, delay = self.upload(SimpleUploadedFile(*file))
            self.assertEqual((response.status_code, delay.called), (400, False), file)

    def test_import_goes_on_without_the_films_not_found(self):
        with patch('users.letterboxd.find_tmdb_id', side_effect=[NotFound(), 550]):
            import_letterboxd_export(self.account.id, [self.film(name='Unknown', year=''), self.film(watched='2024-01-01')], 'en')
        self.account.refresh_from_db()
        self.assertEqual((self.account.status, self.account.done, self.account.not_found), ('idle', 2, ['Unknown']))
        self.assertEqual(len(self.views()), 1)

    def test_choose_movie(self):
        def movie(id, title, release_date, original_title=''):
            return {'id': id, 'title': title, 'original_title': original_title, 'release_date': release_date}

        results = [movie(1, 'Alien Nation', '1979-01-01'), movie(2, 'Alien', '1980-01-01'), movie(3, 'Alien', '1979-05-25')]
        self.assertEqual(choose_movie(results, 'Alien', '1979'), 3)
        self.assertEqual(choose_movie(results[:2], 'Alien', '1979'), 2)
        self.assertIsNone(choose_movie(results, 'Alien', '2003'))
        self.assertEqual(choose_movie([movie(4, 'Amelie', '2001-04-25')], 'Amélie', '2001'), 4)

    # differences

    def differences(self, **done):
        url = '/api/v1/users/letterboxd/differences/'
        data = (self.client.post(url, done, format='json') if done else self.client.get(url)).data
        return [film['id'] for film in data['to_log']], [film['id'] for film in data['to_watchlist']]

    def import_export(self, *films, files=('diary', 'watched', 'watchlist')):
        ids = {'Fight Club': 550, 'Alien': 348}
        with patch('users.letterboxd.find_tmdb_id', side_effect=lambda name, year: ids[name]):
            import_letterboxd_export(self.account.id, films, 'en', files)

    def test_differences_before_an_import(self):
        """Only what was watched since the connection can be compared."""
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        self.watch(at(1))
        self.assertEqual(self.differences(), ([], []))
        self.watch(timezone.now())
        self.assertEqual(self.differences(), ([550], []))
        self.sync([(550, Log(timezone.now().date(), id='1'))])
        self.assertEqual(self.differences(), ([], []))

    def test_differences(self):
        alien = create_movie(348, 'Alien', '1979')
        UserWatchlist.objects.create(user=self.user, media=alien)
        self.watch(None)
        self.import_export()
        self.assertEqual(self.differences(), ([550], [348]))
        # both on Letterboxd now, the film watched has no log there
        self.import_export(self.film(watched='2024-01-01'), self.film(name='Alien', year='1979', watchlist='2024-01-01'))
        self.assertEqual(self.differences(), ([], []))
        # removed from the watchlist of Letterboxd, then the other files alone say nothing about it
        self.import_export()
        self.assertEqual(self.differences(), ([], [348]))
        self.import_export(files=('diary',))
        self.assertEqual(self.differences(), ([], [348]))

    def test_differences_done(self):
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        self.watch(at(1))
        self.import_export()
        self.assertEqual(self.differences(id=550, type='log'), ([], [348]))
        self.assertEqual(self.differences(id=348, type='watchlist'), ([], []))
        # watched again
        self.watch(timezone.now())
        self.assertEqual(self.differences(), ([550], []))
        self.assertEqual(self.client.post('/api/v1/users/letterboxd/differences/', {'id': 1, 'type': 'log'}, format='json').status_code, 404)

    # account

    def test_connect(self):
        LetterboxdAccount.objects.all().delete()
        with patch('users.letterboxd_api.sync_letterboxd_account.delay') as delay, patch('users.letterboxd_api.fetch_feed'):
            for value in ('https://letterboxd.com/Someone/', '@someone', 'someone'):
                self.assertEqual(self.client.put('/api/v1/users/letterboxd/', {'username': value}, format='json').data['username'], 'someone')
            self.assertEqual(self.client.put('/api/v1/users/letterboxd/', {'username': '../x'}, format='json').status_code, 400)
        self.assertEqual(delay.call_count, 3)
        self.assertIsNone(self.client.delete('/api/v1/users/letterboxd/').data['username'])
        self.assertEqual(self.upload(SimpleUploadedFile('a.zip', b''))[0].status_code, 400)

    def test_profile_in_the_admin_users(self):
        User.objects.create_superuser('admin', password='x')
        self.assertEqual(self.client.get('/api/v1/admin-panel/users/').status_code, 403)
        self.client.force_authenticate(User.objects.get(username='admin'))
        users = self.client.get('/api/v1/admin-panel/users/').data['results']
        self.assertEqual({user['username']: user['letterboxd_username'] for user in users}, {'user': 'user', 'admin': None})

    def test_to_log(self):
        def to_log():
            return self.client.get('/api/v1/movies/550/').data['to_log_on_letterboxd']

        self.assertFalse(to_log())
        view = self.watch(timezone.now())
        self.assertTrue(to_log())
        self.log(Log(view.watched_at.date()))
        self.assertFalse(to_log())
