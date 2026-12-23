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
from users.letterboxd import Log, choose_movie, fetch_feed, find_tmdb_id, import_film, import_logs, import_series, sync_feed
from users.models import LetterboxdAccount, User, UserHistory, UserWatchlist
from users.tasks import import_letterboxd_export

FEED = '''<?xml version='1.0' encoding='utf-8'?>
<rss version="2.0" xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org"><channel>
<item><title>Fight Club, 1999</title><guid isPermaLink="false">letterboxd-watch-12</guid>
<letterboxd:watchedDate>2026-12-19</letterboxd:watchedDate><letterboxd:rewatch>Yes</letterboxd:rewatch><tmdb:movieId>550</tmdb:movieId></item>
<item><title>Dark, 2017</title><guid isPermaLink="false">letterboxd-review-13</guid>
<letterboxd:watchedDate>2026-12-18</letterboxd:watchedDate><letterboxd:rewatch>No</letterboxd:rewatch><tmdb:tvId>70523</tmdb:tvId></item>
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
            self.assertEqual(fetch_feed('user'), [(550, Log(date(2026, 12, 19), True, '12')),
                                                  (70523, Log(date(2026, 12, 18), False, '13', 'series'))])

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

    @patch('users.letterboxd.find_tmdb_id', return_value=('movies', 550))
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
        with patch('users.letterboxd.find_tmdb_id', side_effect=[NotFound(), ('movies', 550)]):
            import_letterboxd_export(self.account.id, [self.film(name='Unknown', year=''), self.film(watched='2024-01-01')], 'en')
        self.account.refresh_from_db()
        self.assertEqual((self.account.status, self.account.done, [film['name'] for film in self.account.not_found]), ('idle', 2, ['Unknown']))
        self.assertEqual(len(self.views()), 1)

    def test_choose_movie(self):
        def movie(id, title, release_date, original_title=''):
            return {'id': id, 'title': title, 'original_title': original_title, 'release_date': release_date}

        results = [movie(1, 'Alien Nation', '1979-01-01'), movie(2, 'Alien', '1980-01-01'), movie(3, 'Alien', '1979-05-25')]
        self.assertEqual(choose_movie(results, 'Alien', '1979'), 3)
        self.assertEqual(choose_movie(results[:2], 'Alien', '1979'), 2)
        self.assertIsNone(choose_movie(results, 'Alien', '2003'))
        self.assertEqual(choose_movie([movie(4, 'Amelie', '2001-04-25')], 'Amélie', '2001'), 4)

    def test_find_other_matches(self):
        def result(id, title, release_date, original_title=''):
            return {'id': id, 'title': title, 'original_title': original_title, 'release_date': release_date}

        def find(name, year, movies=(), series=(), adult=(), titles=()):
            tmdb = Mock()
            tmdb.search_movie_by_year.side_effect = lambda name, year, include_adult=False: list(adult if include_adult else movies) if year else []
            tmdb.search_medias.return_value = {'results': list(series)}
            tmdb.get_movie_titles.return_value = titles
            with patch('users.letterboxd.TMDBService', return_value=tmdb):
                return find_tmdb_id(name, year)

        self.assertEqual(find("You're Next", '2011', [result(1, "You're Next", '2013-08-22')]), ('movies', 1))
        self.assertEqual(find('Paranoia Agent', '2004', [result(1, 'Paranoia Agent: Part 1', '2004-01-01')],
                              [result(2, 'Paranoia Agent', '2020-01-01'), result(3, 'Paranoia Agent', '2004-02-03')]), ('series', 3))
        self.assertEqual(find('Antiporno', '2016', [result(1, 'Making of Antiporno', '2016-01-01')], adult=[result(2, 'Antiporno', '2016-11-26')]), ('movies', 2))
        self.assertEqual(find('Apur Sansar', '1959', [result(1, 'The World of Apu', '1959-05-01')], titles=['Apur Sansar']), ('movies', 1))
        self.assertEqual(find('Fyre', '2018', [result(1, 'FYRE: The Greatest Party', '2018-09-18')]), ('movies', 1))
        self.assertEqual(find('Barbara', '2010', series=[result(2, 'Barbara', '2014-01-01')]), ('series', 2))
        with self.assertRaises(NotFound):
            find('Unknown', '2016', [result(1, 'Making of Unknown', '2016-01-01')], [result(2, 'Unknown', '2006-01-01')])

    # films not found

    def not_found(self, *films):
        with patch('users.letterboxd.find_tmdb_id', side_effect=NotFound()):
            import_letterboxd_export(self.account.id, films, 'en', ('diary', 'watched', 'watchlist'))
        return [film['name'] for film in self.client.get('/api/v1/users/letterboxd/').data['not_found']]

    def choose(self, status='log', dates=(), method='post', **data):
        body = {'name': 'Fight', 'year': '1999', 'type': 'movies', 'id': 550, 'status': status, 'dates': dates, **data}
        return getattr(self.client, method)('/api/v1/users/letterboxd/not-found/', body, format='json')

    def test_choose_a_film_not_found(self):
        film = self.film(name='Fight', logs=[{'date': '2025-02-01', 'rewatch': False}], watchlist='2020-01-01')
        self.assertEqual(self.not_found(film), ['Fight'])
        self.assertEqual(self.choose(dates=[]).status_code, 400)
        self.assertEqual(self.choose(dates=['2999-01-01']).status_code, 400)
        self.assertEqual(self.choose(name='Other', dates=['2025-01-01']).status_code, 404)
        response = self.choose(dates=['2024-06-01'])
        self.assertEqual((response.status_code, response.data['not_found'], response.data['watched_count']), (200, [], 1))
        # the choice and the date are kept by the next import
        self.assertEqual(self.not_found({**film, 'watchlist': None}), [])
        self.assertEqual([(view.watched_at.date(), view.letterboxd_date) for view in self.views()], [(date(2024, 6, 1), date(2025, 2, 1))])
        self.assertEqual(self.differences(), ([], []))

    def test_choose_the_status(self):
        for status, dates, views, watchlist in (('watched', ['2024-01-01'], [date(2024, 1, 1)], 0), ('watched', [], [None], 0), ('watchlist', ['2024-01-01'], [], 1)):
            UserHistory.objects.all().delete()
            LetterboxdAccount.objects.update(matches={})
            self.not_found(self.film(name='Fight', watched='2024-01-01'))
            self.assertEqual(self.choose(status, dates).status_code, 200)
            self.assertEqual([view.watched_at and view.watched_at.date() for view in self.views()], views)
            self.assertEqual((UserWatchlist.objects.count(), self.differences()), (watchlist, ([], [])))

    def test_choose_a_series(self):
        self.create_serie()
        # from an import that only kept the names
        LetterboxdAccount.objects.update(not_found=['Dark: Special (2019)'])
        self.assertEqual(self.choose(name='Dark: Special', year='2019', type='series', id=70523, dates=['2026-12-01']).status_code, 200)
        self.assertEqual({view.watched_at.date() for view in self.views()}, {date(2026, 12, 1)})

    def test_ignore_a_film_not_found(self):
        film = self.film(name='Fight', watchlist='2024-01-01')
        self.not_found(film)
        self.assertEqual(self.choose(method='delete').data['not_found'], [])
        self.assertEqual((self.not_found(film), UserWatchlist.objects.count()), ([], 0))
        LetterboxdAccount.objects.update(status='importing', not_found=[film])
        self.assertEqual(self.choose(method='delete').status_code, 400)

    # series

    def create_serie(self):
        serie = Media.objects.create(type='series', tmdb_id=70523, original_title='Dark', year='2017', release_date='2017-12-01', rating=8, vote_count=1,
                                     status='Ended', original_language='de', fetched_at=timezone.now(), number_of_seasons=2, number_of_episodes=3)
        for number, dates in ((1, ('2017-12-01', '2017-12-01')), (2, ('2019-06-21',))):
            season = serie.seasons.create(season_number=number, rating=8, release_date=dates[0], poster_url='', fetched_at=timezone.now())
            season.languages.create(lang='en', name='', overview='')
            for i, day in enumerate(dates, 1):
                season.episodes.create(serie=serie, episode_number=i, episode_type='standard', runtime=50, rating=8, release_date=day)
        return serie

    def test_series(self):
        serie = self.create_serie()
        UserWatchlist.objects.create(user=self.user, media=serie)
        UserWatchlist.objects.update(created_at=at(1))
        first = serie.episodes.first()
        UserHistory.objects.create(user=self.user, media=serie, episode=first, complete=True, pourcent=100, watched_at=at(1))
        # logged before the second season
        for _ in range(2):
            import_series(self.user, serie, date(2018, 1, 5), 'en')
        self.assertEqual([view.watched_at.date() for view in self.views()], [date(2018, 1, 5), at(1).date()])
        self.assertTrue(UserWatchlist.objects.exists())
        with patch('users.letterboxd.find_tmdb_id', return_value=('series', 70523)):
            import_letterboxd_export(self.account.id, [self.film(name='Dark', watched='2026-12-10', watchlist='2026-12-05')], 'en', ('diary', 'watched', 'watchlist'))
        self.assertEqual((len(self.views()), UserWatchlist.objects.exists()), (3, False))
        data = self.client.get('/api/v1/users/letterboxd/').data
        self.assertEqual((data['watched_count'], data['series_count'], data['watchlist_count'], data['not_found']), (0, 1, 1, []))

    def test_series_of_the_feed(self):
        self.create_serie()
        feed = [(70523, Log(date(2026, 12, 19), id='1', type='series'))]
        self.sync(feed)
        self.assertEqual(len(self.views()), 3)
        UserHistory.objects.all().delete()
        self.sync(feed)
        self.assertEqual(self.views(), [])

    # differences

    def differences(self, **done):
        url = '/api/v1/users/letterboxd/differences/'
        data = (self.client.post(url, done, format='json') if done else self.client.get(url)).data
        return [film['id'] for film in data['to_log']], [film['id'] for film in data['to_watchlist']]

    def import_export(self, *films, files=('diary', 'watched', 'watchlist')):
        ids = {'Fight Club': 550, 'Alien': 348}
        with patch('users.letterboxd.find_tmdb_id', side_effect=lambda name, year: ('movies', ids[name])):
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

    def test_counts(self):
        def counts():
            data = self.client.get('/api/v1/users/letterboxd/').data
            return data['imported'], data['watched_count'], data['watchlist_count']

        create_movie(348, 'Alien', '1979')
        films = [self.film(watched='2024-01-01'), self.film(name='Alien', year='1979', watchlist='2024-01-01')]
        self.import_export(*films, files=('diary',))
        self.assertFalse(counts()[0])
        self.import_export(*films)
        self.assertEqual(counts(), (True, 1, 1))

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
