import io
import re
import zipfile
from datetime import date, datetime, timedelta, timezone as tz
from unittest.mock import Mock, patch

import requests
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound
from rest_framework.test import APIClient

from comments.models import Comment
from config.errors import LETTERBOXD_IMPORTED
from config.exceptions import ServiceUnavailable
from medias.models import Genre, Media
from medias.progress import get_season_watched_by
from series.models import Episode, Season
from users.letterboxd import Log, Review, choose_movie, fetch_feed, find_tmdb_id, import_film, import_logs, import_chosen_media, import_series, read_rating, sync_feed, \
    sync_watchlist
from users.management.commands.seed_letterboxd import EXPORT_DIR, USERNAME
from users.models import LetterboxdAccount, LetterboxdMatch, User, UserFollow, UserHistory, UserLike, UserRating, UserWatchlist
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
        return {'name': 'Fight Club', 'year': '1999', 'logs': [], 'watched': None, 'watchlist': None, 'liked': None, 'reviews': [], 'rating': None, **fields}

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

    # likes and reviews

    def review(self, text='Great', day=19, id='1', **fields):
        return Log(date(2026, 12, day), id=id, review=Review(date(2026, 12, day), text, at(day), id), **fields)

    def comments(self):
        return list(Comment.objects.filter(user=self.user).order_by('created_at', 'id').values_list('content', flat=True))

    def test_read_opinions_of_the_feed(self):
        def read(guid, description, *fields):
            item = f'<item><guid>letterboxd-{guid}</guid><pubDate>Sun, 20 Dec 2026 11:26:08 +1300</pubDate>{"".join(fields)}' \
                   f'<tmdb:movieId>550</tmdb:movieId><description><![CDATA[{description}]]></description></item>'
            feed = FEED.split('<item>')[0] + item + '</channel></rss>'
            with patch('users.letterboxd.requests.get', return_value=Mock(content=feed.encode())):
                [(_, log)] = fetch_feed('user')
            return log

        day = '<letterboxd:watchedDate>2026-12-19</letterboxd:watchedDate>'
        image = ' <p><img src="https://a.ltrbxd.com/a.jpg"/></p> '
        log = read('watch-1', image + '<p>Watched on Saturday December 19, 2026.</p>', day, '<letterboxd:memberLike>Yes</letterboxd:memberLike>')
        self.assertEqual((log.liked, log.review), (True, None))
        log = read('review-1', image + '<p>I &lt;3 <i>this</i> &amp; that<br/>one.</p> <p>Bye</p> ', day, '<letterboxd:memberLike>No</letterboxd:memberLike>')
        self.assertEqual((log.liked, log.review.text, log.review.date), (False, 'I <3 this & that\none.\n\nBye', date(2026, 12, 19)))
        self.assertEqual(log.review.published_at, datetime(2026, 12, 19, 22, 26, 8, tzinfo=tz.utc))
        # reviewed without a log
        self.assertEqual((read('review-1', '<p>Good</p>').date, read('review-1', '<p>Good</p>').review.text), (None, 'Good'))

    def test_opinions_of_the_feed(self):
        log = Log(date(2026, 12, 19), id='1')
        self.sync([(550, log)])
        self.assertEqual((self.comments(), UserLike.objects.count()), ([], 0))
        # added later to a log already imported
        self.sync([(550, self.review(liked=True))])
        self.assertEqual((self.comments(), UserLike.objects.get().media, len(self.views())), (['Great'], self.media, 1))
        comment = Comment.objects.get()
        self.assertEqual((comment.created_at, comment.updated_at, comment.edited), (at(19), at(19), False))
        # changed on Letterboxd, then on HyperTube
        self.sync([(550, self.review('Greater', liked=True))])
        self.assertEqual(self.comments(), ['Greater'])
        self.client.patch(f'/api/v1/comments/{comment.id}/', {'content': 'Mine'}, format='json')
        self.sync([(550, self.review('Greatest', liked=True))])
        self.assertEqual(self.comments(), ['Mine'])
        # the comment removed on HyperTube, then the like removed on Letterboxd and added back
        Comment.objects.all().delete()
        for liked in (True, False, True):
            self.sync([(550, self.review(liked=liked))])
            self.assertEqual((self.comments(), UserLike.objects.count()), ([], int(liked)))
        # one given on HyperTube is not the one of Letterboxd
        UserLike.objects.update(from_letterboxd=False)
        self.sync([(550, self.review())])
        self.assertEqual(UserLike.objects.count(), 1)
        self.sync([(550, self.review(liked=True))])
        self.assertTrue(UserLike.objects.get().from_letterboxd)

    def test_review_without_a_log(self):
        review = Review(date(2026, 12, 19), 'Great', at(19), '1')
        self.sync([(550, Log(None, id='1', review=review))])
        self.assertEqual((self.comments(), self.views(), self.account.seen_ids), (['Great'], [], []))
        # logged later: not taken for a deleted view
        self.sync([(550, self.review())])
        self.assertEqual((self.comments(), len(self.views())), (['Great'], 1))

    def test_opinions_tried_again_when_tmdb_fails(self):
        feed = [(551, self.review(liked=True))]
        with patch('users.letterboxd.fetch_new_media', side_effect=ServiceUnavailable()):
            self.sync(feed)
        self.assertEqual((self.account.seen_likes, self.account.seen_reviews), ([], []))
        create_movie(551, 'Other')
        self.sync(feed)
        self.assertEqual((self.comments(), UserLike.objects.count(), self.account.seen_likes), (['Great'], 1, ['1']))

    @patch('users.letterboxd.find_tmdb_id', return_value=('movies', 550))
    def test_opinions_of_the_export(self, _):
        Comment.objects.create(user=self.user, media=self.media, content='Written on both sites')
        self.sync([(550, self.review('Great <3'))])
        film = self.film(liked='2024-01-01', reviews=[{'date': '2026-12-19', 'published': '2026-12-20', 'text': 'Great  <3'},
                                                      {'date': '2024-01-01', 'published': '2024-01-02', 'text': 'First'},
                                                      {'date': '2024-01-01', 'published': '2024-01-02', 'text': 'Same day'},
                                                      {'date': '2025-01-01', 'published': '2025-01-01', 'text': 'Written on both sites'}])
        for _ in range(2):
            import_film(self.account, film, 'en')
            self.assertEqual(self.comments(), ['First', 'Same day', 'Great <3', 'Written on both sites'])
        self.assertEqual(Comment.objects.get(content='First').updated_at.date(), date(2024, 1, 2))
        self.assertEqual(UserLike.objects.get().created_at.date(), date(2024, 1, 1))
        # not a view
        self.assertEqual(len(self.views()), 1)

    def test_upload_opinions(self):
        films = 'Date,Name,Year,Letterboxd URI\n2024-01-01,Fight Club,1999,https://boxd.it/x\n'
        reviews = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n' \
                  '2024-01-02,Fight Club,1999,https://boxd.it/y,4,,"I <3 <b>it</b>\n\nReally",,2024-01-01\n2024-01-03,Fight Club,1999,https://boxd.it/z,4,,Again,,\n'
        content = io.BytesIO()
        with zipfile.ZipFile(content, 'w') as archive:
            archive.writestr('reviews.csv', reviews)
            archive.writestr('likes/films.csv', films)
            # not the ones of the member
            archive.writestr('likes/reviews.csv', 'Date,Content\n2024-01-01,https://boxd.it/a\n')
            for path in ('deleted/reviews.csv', 'lists/reviews.csv', 'lists/films.csv'):
                archive.writestr(path, 'Letterboxd list export v7\n')
        expected = self.film(link='https://boxd.it/x', liked='2024-01-01', reviews=[
            {'date': '2024-01-01', 'published': '2024-01-02', 'text': 'I <3 it\n\nReally'}, {'date': '2024-01-03', 'published': '2024-01-03', 'text': 'Again'}])
        _, delay = self.upload(SimpleUploadedFile('export.zip', content.getvalue()))
        self.assertEqual((delay.call_args.args[1], delay.call_args.args[3]), ([expected], ['likes', 'reviews']))
        LetterboxdAccount.objects.update(status='idle')
        _, delay = self.upload(SimpleUploadedFile('films.csv', films.encode()), SimpleUploadedFile('reviews.csv', reviews.encode()))
        self.assertEqual(delay.call_args.args[1], [expected])

    def ratings(self):
        return list(UserRating.objects.filter(user=self.user).values_list('half_stars', 'from_letterboxd'))

    def test_read_ratings(self):
        self.assertEqual([read_rating(value) for value in ('0.5', '3.5', '5', '5.0', '', None, '0', '3.3', '6', 'nan', 'inf', 'x')],
                         [1, 7, 10, 10, None, None, None, None, None, None, None, None])
        feed = FEED.replace('<letterboxd:watchedDate>', '<letterboxd:memberRating>3.5</letterboxd:memberRating><letterboxd:watchedDate>', 1)
        with patch('users.letterboxd.requests.get', return_value=Mock(content=feed.encode())):
            self.assertEqual([log.rating for _, log in fetch_feed('user')], [7, None])

    def test_ratings_of_the_feed(self):
        def rated(rating, id='1', day=19):
            return 550, Log(date(2026, 12, day), id=id, rating=rating)

        # the one of the last log
        self.sync([rated(8, '2', 20), rated(4, '1', 10)])
        self.assertEqual(self.ratings(), [(8, True)])
        for rating in (9, 6):
            self.sync([rated(rating, '2', 20), rated(4, '1', 10)])
            self.assertEqual(self.ratings(), [(rating, True)])
        # removed on Letterboxd
        self.sync([rated(None, '2', 20), rated(None, '1', 10)])
        self.assertEqual(self.ratings(), [])
        # one given on HyperTube is replaced
        UserRating.objects.create(user=self.user, media=self.media, half_stars=2)
        self.sync([rated(10, '2', 20)])
        self.assertEqual(self.ratings(), [(10, True)])

    def test_rating_tried_again_when_tmdb_fails(self):
        feed = [(551, Log(date(2026, 12, 19), id='1', rating=7))]
        with patch('users.letterboxd.fetch_new_media', side_effect=ServiceUnavailable()):
            self.sync(feed)
        self.assertEqual((self.account.seen_ratings, self.ratings()), ([], []))
        create_movie(551, 'Other')
        self.sync(feed)
        self.assertEqual((self.account.seen_ratings, self.ratings()), (['1:7'], [(7, True)]))

    def test_ratings_of_the_export(self):
        ratings = 'Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,Fight Club,1999,https://boxd.it/x,{}\n'
        for sent, expected in ((4.5, (9, True)), (2, (4, True))):
            _, delay = self.upload(SimpleUploadedFile('ratings.csv', ratings.format(sent).encode()))
            self.assertEqual(delay.call_args.args[1], [self.film(link='https://boxd.it/x', rating=int(sent * 2))])
            with patch('users.letterboxd.find_tmdb_id', return_value=('movies', 550)):
                import_letterboxd_export(*delay.call_args.args)
            self.assertEqual(self.ratings(), [expected])
        UserRating.objects.update(from_letterboxd=False)
        with patch('users.letterboxd.find_tmdb_id', return_value=('movies', 550)):
            import_film(self.account, self.film(rating=10), 'en')
        self.assertEqual(self.ratings(), [(10, True)])

    def test_opinions_of_a_film_not_found(self):
        film = self.film(name='Fight', watched='2024-01-01', liked='2024-01-01', reviews=[{'date': '2024-01-01', 'published': '2024-01-01', 'text': 'Good'}], rating=8)
        LetterboxdAccount.objects.update(not_found=[film])
        self.choose(name='Fight', status='watched', dates=[])
        self.assertEqual((self.comments(), UserLike.objects.count(), self.ratings()), (['Good'], 1, [(8, True)]))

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
        expected = [self.film(link='https://boxd.it/x', logs=[{'date': '2026-12-19', 'rewatch': True}], watched='2026-12-20'),
                    self.film(name='Me, Myself', year='2000', link='https://boxd.it/y', watched='2020-01-01')]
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
        # without a date
        self.assertIsNone(choose_movie([movie(5, 'Alien', '')], 'Alien', '1979'))
        self.assertIsNone(choose_movie([movie(5, 'Alien', None)], 'Alien', ''))

        # another episode
        self.assertIsNone(choose_movie([movie(6, 'Zootopia', '2016-02-11')], 'Zootopia 3', ''))

    def import_links(self, ids, *films, head=None):
        """The export with these films, with Letterboxd and Wikidata: the names of the films requested on Wikidata"""
        def redirect(link, **kwargs):
            return Mock(headers={'Location': f'https://letterboxd.com/user/film/{link[-3:]}/1/'})

        rows = [{'name': {'value': name}, **{field: {'value': str(id)} for field, id in fields}} for name, *fields in ids]
        with patch('users.letterboxd_links.requests.head', side_effect=head or redirect) as self.head, \
                patch('users.letterboxd_links.requests.post') as post, patch('users.letterboxd.time.sleep'):
            # the first request is never answered
            post.side_effect = [requests.Timeout(), Mock(**{'json.return_value': {'results': {'bindings': rows}}})]
            import_letterboxd_export(self.account.id, films, 'en')
        self.account.refresh_from_db()
        return re.findall(r'"(.*?)"', post.call_args.kwargs['data']['query']) if post.called else []

    def test_exact_films_from_their_links(self):
        cache.clear()
        create_movie(348, 'Alien', '1979')
        create_movie(9, 'Undated', '')
        Media.objects.filter(tmdb_id=9).update(release_date='')
        films = [self.film(name=name, link=link, watched='2024-01-01') for name, link in (
            ('Other title', 'https://boxd.it/abc'), ('Undated', 'https://boxd.it/und'), ('Unknown', 'https://boxd.it/unk'),
            ('Two ids', 'https://boxd.it/two'), ('Not a link', 'https://boxd.it.example.com/abc'))]
        ids = [('abc', ('movie', 348), ('serie', 5)), ('und', ('movie', 9)), ('two', ('movie', 1)), ('two', ('movie', 2))]
        with patch('users.letterboxd.find_tmdb_id', side_effect=NotFound()) as find:
            self.assertEqual(self.import_links(ids, *films), ['abc', 'two', 'und', 'unk'])
            self.assertEqual([call.args[0] for call in find.call_args_list], ['Unknown', 'Two ids', 'Not a link'])
            self.assertEqual([view.media.tmdb_id for view in self.views()], [348])
            self.assertEqual([film['name'] for film in self.account.not_found], ['Undated', 'Unknown', 'Two ids', 'Not a link'])
            # only the ones still unknown are requested again
            self.import_links([], *films)
            self.assertEqual(sorted(call.args[0][-3:] for call in self.head.call_args_list), ['two', 'unk'])

    def test_title_searched_without_the_links(self):
        """Letterboxd is down, or the id was deleted from TMDB."""
        film = self.film(link='https://boxd.it/abc', watched='2024-01-01')
        for ids, head in (([], requests.ConnectionError()), ([('abc', ('movie', 404))], None)):
            cache.clear()
            UserHistory.objects.all().delete()
            with patch('users.letterboxd.find_tmdb_id', return_value=('movies', 550)), \
                    patch('users.letterboxd.fetch_new_media', side_effect=NotFound()):
                self.import_links(ids, film, head=head)
            self.assertEqual(([view.media.tmdb_id for view in self.views()], self.account.not_found), ([550], []))

    def test_choose_the_most_voted_movie(self):
        def movie(id, release_date, vote_count, title='Obsession'):
            return {'id': id, 'title': title, 'original_title': title, 'release_date': release_date, 'vote_count': vote_count}

        short, other_short = movie(1, '2025-03-28', 1), movie(2, '2025-03-13', 3)
        # shown in a festival in 2025, but released in 2026
        known = movie(3, '2026-05-13', 7116)
        for results in ([short, other_short, known], [known, other_short, short]):
            self.assertEqual(choose_movie(results, 'Obsession', '2025'), 3)
        self.assertEqual(choose_movie([short, other_short], 'Obsession', '2025'), 2)
        # two known movies: the year decides
        self.assertEqual(choose_movie([movie(4, '2025-01-01', 2000), known], 'Obsession', '2025'), 4)
        # more votes, but another title or another year
        self.assertEqual(choose_movie([short, movie(5, '2025-01-01', 9000, 'Obsessions'), movie(6, '1976-08-01', 9000)], 'Obsession', '2025'), 1)

    def test_find_other_matches(self):
        def result(id, title, release_date, original_title=''):
            return {'id': id, 'title': title, 'original_title': original_title, 'release_date': release_date}

        def find(name, year, movies=(), series=(), adult=(), titles=()):
            tmdb = Mock()
            # without the year, TMDB also has a movie with nearly the same title and no date
            tmdb.search_movie_by_year.side_effect = lambda title, year, include_adult=False: \
                list(adult if include_adult else movies) if year else [result(9, f'{name}!', '')]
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
        self.assertEqual(find('Wake Up Dead Man', '2025', [result(1, 'Wake Up Dead Man: A Knives Out Mystery', '2025-11-26')]), ('movies', 1))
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

    def import_as(self, username, *films):
        """Another user, for whom TMDB doesn't find these films: (the titles not found, the ids of the medias watched)"""
        self.user, _ = User.objects.get_or_create(username=username)
        self.account, _ = LetterboxdAccount.objects.get_or_create(user=self.user, defaults={'username': username})
        self.client.force_authenticate(self.user)
        return self.not_found(*films), [view.media.tmdb_id for view in self.views()]

    def test_choice_used_for_everyone(self):
        create_movie(348, 'Alien', '1979')
        film = self.film(name='Fight', logs=[{'date': '2025-02-01', 'rewatch': False}])
        self.not_found(film, self.film(name='Ignored', watched='2025-01-01'))
        self.choose(dates=['2025-02-01'])
        self.choose(method='delete', name='Ignored')
        # the title and the year: another year is another film, and a film ignored is only ignored for this user
        others = [self.film(name='Fight', year='2001', watched='2025-01-01'), self.film(name='Ignored', watched='2025-01-01')]
        self.assertEqual(self.import_as('second', film, *others), (['Fight', 'Ignored'], [550]))
        self.assertEqual(self.account.matches, {})
        # the choice stays without its user
        User.objects.get(username='user').delete()
        self.assertEqual(self.import_as('third', film), ([], [550]))

    def test_most_frequent_choice(self):
        create_movie(348, 'Alien', '1979')
        film = self.film(name='Fight', watched='2025-02-01')
        key = 'Fight (1999)'
        for i, tmdb_id in enumerate((550, 550, 348)):
            LetterboxdMatch.objects.create(user=User.objects.create_user(f'user{i}'), film=key, type='movies', tmdb_id=tmdb_id)
        self.assertEqual(self.import_as('second', film), ([], [550]))
        # the last one when it's a tie
        LetterboxdMatch.objects.create(user=User.objects.create_user('user3'), film=key, type='movies', tmdb_id=348)
        self.assertEqual(self.import_as('third', film), ([], [348]))
        # the one of the user is always kept
        LetterboxdAccount.objects.create(user=User.objects.create_user('fourth'), username='fourth', matches={key: ['movies', 550]})
        self.assertEqual(self.import_as('fourth', film), ([], [550]))

    def test_choose_the_status(self):
        for status, dates, views, watchlist in (('watched', ['2024-01-01'], [date(2024, 1, 1)], 0), ('watched', [], [None], 0), ('watchlist', ['2024-01-01'], [], 1)):
            UserHistory.objects.all().delete()
            LetterboxdAccount.objects.update(matches={})
            LetterboxdMatch.objects.all().delete()
            self.not_found(self.film(name='Fight', watched='2024-01-01'))
            self.assertEqual(self.choose(status, dates).status_code, 200)
            self.assertEqual([view.watched_at and view.watched_at.date() for view in self.views()], views)
            self.assertEqual((UserWatchlist.objects.count(), self.differences()), (watchlist, ([], [])))

    def test_choose_a_series(self):
        self.create_serie()
        LetterboxdAccount.objects.update(not_found=[self.film(name='Dark: Special', year='2019')])
        self.assertEqual(self.choose(name='Dark: Special', year='2019', type='series', id=70523, dates=['2026-12-01']).status_code, 200)
        self.assertEqual({view.watched_at.date() for view in self.views()}, {date(2026, 12, 1)})

    def suggest(self, *films, match=None, results=None, titles=None):
        """results: {search: ([movies], [series])}"""
        def search(_, type, query, page=1):
            return {'results': (results or {}).get(query, ([], []))[type == 'series']}

        with patch('users.letterboxd.find_tmdb_id', side_effect=[match] if match else NotFound()), \
                patch('users.letterboxd.TMDBService.search_medias', autospec=True, side_effect=search), \
                patch('users.letterboxd.TMDBService.get_media', return_value=titles):
            return self.client.post('/api/v1/users/letterboxd/suggestions/', {'films': [{'name': name, 'year': year} for name, year in films]}, format='json')

    def test_suggestions(self):
        cache.clear()

        def result(id, title, release_date):
            return {'id': id, 'title': title, 'original_title': title, 'release_date': release_date, 'backdrop_path': f'/{id}.jpg'}

        # the sure match is first, whatever its title in this language
        results = {'Dark': ([result(1, 'Dark', '2017-01-01'), result(2, 'Dark City', '1998-01-01')], [result(1, 'Das Dunkel', '2017-12-01')])}
        response = self.suggest(('Dark', '2017'), match=('series', 1), results=results)
        self.assertEqual([(media['type'], media['id'], media['year']) for media in response.data[0]],
                         [('series', 1, '2017'), ('movies', 1, '2017'), ('movies', 2, '1998')])
        self.assertTrue(response.data[0][0]['backdrop_url'].endswith('/1.jpg'))
        # without the subtitle when nothing has the whole title, the closest year first
        results = {'Sense8': ([], [result(3, 'Sense8', '2015-01-01'), result(4, 'Sense8 Finale Special', '2018-01-01')])}
        response = self.suggest(('Sense8: Amor', '2018'), ('Unknown', ''), results=results)
        self.assertEqual([[media['id'] for media in medias] for medias in response.data], [[4, 3], []])
        # hidden from the searches
        response = self.suggest(('Hidden', '2016'), match=('movies', 5), titles=result(5, 'Caché', '2016-01-01'))
        self.assertEqual([media['title'] for media in response.data[0]], ['Caché'])
        # chosen by another user since
        LetterboxdMatch.objects.create(user=self.user, film='Sense8: Amor (2018)', type='series', tmdb_id=3)
        response = self.suggest(('Sense8: Amor', '2018'), results=results)
        self.assertEqual([media['id'] for media in response.data[0]], [3, 4])
        # TMDB doesn't answer: it isn't the same as nothing found, and it isn't kept
        with patch('users.letterboxd.fetch_suggestions', side_effect=ServiceUnavailable()):
            self.assertEqual(self.suggest(('Down', '2020')).data, [None])
        self.assertEqual(self.suggest(('Down', '2020')).data, [[]])
        self.assertEqual(self.suggest(*[('Dark', '2017')] * 11).status_code, 400)
        self.assertFalse(UserHistory.objects.exists())

    def test_ignore_a_film_not_found(self):
        film = self.film(name='Fight', watchlist='2024-01-01')
        self.not_found(film)
        self.assertEqual(self.choose(method='delete').data['not_found'], [])
        self.assertEqual((self.not_found(film), UserWatchlist.objects.count()), ([], 0))
        # only removed from the list: the next import searches it again
        LetterboxdAccount.objects.update(matches={})
        self.not_found(film)
        self.assertEqual(self.choose(method='delete', ignore=False).data['not_found'], [])
        self.assertEqual(self.not_found(film), ['Fight'])
        LetterboxdAccount.objects.update(status='importing', not_found=[film])
        self.assertEqual(self.choose(method='delete').status_code, 400)

    # an export with only some films found, from the upload to the corrections

    ALIEN, INCEPTION, PARASITE = ('Alien', '1979'), ('Inception', '2010'), ('Parasite', '2019')
    FIGHT_CLUB, CHERNOBYL = ('Fight Club', '1999'), ('Chernobyl', '2019')

    def import_fixture(self, *found, error=NotFound):
        """The export of users/fixtures/letterboxd, sent like from the settings, when only these films are on TMDB."""
        ids = {self.ALIEN: ('movies', 348), self.FIGHT_CLUB: ('movies', 550), self.INCEPTION: ('movies', 27205),
               self.PARASITE: ('movies', 496243), self.CHERNOBYL: ('series', 70523)}

        def find(name, year):
            if (name, year) not in found:
                raise error()
            return ids[name, year]

        for tmdb_id, (title, year) in ((348, self.ALIEN), (27205, self.INCEPTION), (496243, self.PARASITE), (406, ('La Haine', '1995'))):
            if not Media.objects.filter(tmdb_id=tmdb_id).exists():
                create_movie(tmdb_id, title, year)
        if not Media.objects.filter(type='series').exists():
            self.create_serie()
        response, delay = self.upload(*(SimpleUploadedFile(path.name, path.read_bytes()) for path in EXPORT_DIR.glob('*.csv')))
        self.assertEqual((response.status_code, response.data['total']), (200, 9))
        with patch('users.letterboxd.find_tmdb_id', side_effect=find):
            import_letterboxd_export(*delay.call_args.args, **delay.call_args.kwargs)
        return self.client.get('/api/v1/users/letterboxd/').data

    def test_import_with_some_films_not_found(self):
        data = self.import_fixture(self.ALIEN, self.FIGHT_CLUB, self.CHERNOBYL, self.INCEPTION, self.PARASITE)
        self.assertEqual((data['status'], data['done'], data['imported']), ('idle', 9, True))
        self.assertEqual((data['watched_count'], data['series_count'], data['watchlist_count']), (3, 1, 1))
        # with everything needed to correct them
        self.assertEqual({film['name']: (film['year'], film['logs'], film['watched'], film['watchlist']) for film in data['not_found']}, {
            'Sense8: Amor Vincit Omnia': ('2018', ['2023-05-06'], '2023-05-07', None),
            'La Haine (Version de test)': ('1995', ['2024-02-03', '2026-03-20'], '2024-02-03', None),
            'Sense8: Happy F*cking New Year': ('2016', [], '2022-01-02', None),
            'Milk & Serial': ('2024', [], None, '2025-03-04'),
        })

    def interrupt(self):
        """As if the last import had stopped before its end."""
        LetterboxdAccount.objects.update(status='error', watched_known_at=None, watchlist_known_at=None)

    def test_import_only_once(self):
        self.import_fixture(self.ALIEN)
        file = EXPORT_DIR / 'watched.csv'
        response, delay = self.upload(SimpleUploadedFile(file.name, file.read_bytes()))
        self.assertEqual((response.status_code, response.data['detail'], delay.called), (400, LETTERBOXD_IMPORTED, False))
        self.assertEqual(self.client.get('/api/v1/users/letterboxd/').data['status'], 'idle')

    def test_import_with_no_film_found(self):
        data = self.import_fixture()
        self.assertEqual((data['status'], data['done'], len(data['not_found'])), ('idle', 9, 9))
        self.assertEqual((data['watched_count'], data['series_count'], data['watchlist_count']), (0, 0, 0))
        self.assertEqual((self.views(), UserWatchlist.objects.exists()), ([], False))

    def test_import_when_tmdb_fails(self):
        data = self.import_fixture(self.ALIEN, error=APIException)
        self.assertEqual((data['status'], data['watched_count'], len(data['not_found'])), ('idle', 1, 8))

    def test_import_again_after_an_interruption(self):
        self.import_fixture(self.ALIEN)
        for _ in range(2):
            self.interrupt()
            data = self.import_fixture(self.ALIEN, self.INCEPTION, self.PARASITE)
            self.assertEqual((data['watched_count'], data['watchlist_count'], len(data['not_found'])), (2, 1, 6))
            self.assertEqual((len(self.views()), UserWatchlist.objects.count()), (2, 1))

    def test_import_again_after_the_corrections(self):
        found = (self.ALIEN, self.FIGHT_CLUB, self.CHERNOBYL, self.INCEPTION, self.PARASITE)
        self.import_fixture(*found)
        response = self.choose(name='La Haine (Version de test)', year='1995', id=406, dates=['2024-02-03', '2026-03-20'])
        self.assertEqual((response.status_code, len(response.data['not_found'])), (200, 3))
        self.choose(method='delete', name='Milk & Serial', year='2024')
        count = len(self.views())
        self.interrupt()
        data = self.import_fixture(*found)
        self.assertEqual({film['name'] for film in data['not_found']}, {'Sense8: Amor Vincit Omnia', 'Sense8: Happy F*cking New Year'})
        self.assertEqual(len(self.views()), count)
        views = UserHistory.objects.filter(media__tmdb_id=406).order_by('watched_at')
        self.assertEqual([(view.watched_at.date(), view.rewatch) for view in views], [(date(2024, 2, 3), False), (date(2026, 3, 20), True)])

    def test_film_not_found_is_a_difference_until_it_is_corrected(self):
        """HyperTube can't know that it's the same film."""
        self.import_fixture(self.ALIEN)
        view = UserHistory.objects.create(user=self.user, media=Media.objects.get(tmdb_id=406), complete=True, pourcent=100,
                                          watched_at=datetime(2024, 2, 3, 21, tzinfo=tz.utc))
        self.assertEqual(self.differences(), ([406], []))
        self.choose(name='La Haine (Version de test)', year='1995', id=406, dates=['2024-02-03', '2026-03-20'])
        self.assertEqual(self.differences(), ([], []))
        # the view of HyperTube is linked, only the second one is added
        self.assertEqual(UserHistory.objects.filter(media__tmdb_id=406).count(), 2)
        view.refresh_from_db()
        self.assertEqual(view.letterboxd_date, date(2024, 2, 3))

    def test_seed_is_refused_in_production(self):
        with override_settings(DEBUG=False), self.assertRaises(CommandError):
            call_command('seed_letterboxd')
        self.assertFalse(User.objects.filter(username=USERNAME).exists())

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

    def test_differences_fields(self):
        Media.objects.filter(tmdb_id=550).update(backdrop_url='https://image.tmdb.org/t/p/original/a.jpg')
        UserHistory.objects.create(user=self.user, media=Media.objects.get(tmdb_id=550), complete=True, watched_at=timezone.now())
        film = self.client.get('/api/v1/users/letterboxd/differences/').data['to_log'][0]
        self.assertEqual((film['title'], film['year'], film['backdrop_url']), ('Fight Club', '1999', 'https://image.tmdb.org/t/p/original/a.jpg'))
        self.assertIsNotNone(film['watched_at'])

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

    def sync_watchlist(self, *pages):
        """The numbers of the pages read."""
        def get(url, **_):
            page = int(url.split('/')[-2])
            return Mock(text=pages[page - 1] if page <= len(pages) else '')

        self.account.refresh_from_db()
        with patch('users.letterboxd.requests.get', side_effect=get) as request:
            sync_watchlist(self.account)
        return [call.args[0].split('/user/')[-1] for call in request.call_args_list]

    def test_film_added_to_the_watchlist_of_letterboxd(self):
        alien = '<div data-item-name="Alien (1979)" data-item-slug="alien">'
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        # nothing is known of the watchlist before an import
        self.assertEqual(self.sync_watchlist(), [])
        self.import_export()
        self.assertEqual(self.differences(), ([], [348]))
        # another film with the same title
        self.assertEqual(len(self.sync_watchlist('<div data-item-name="Alien (2003)">')), 2)
        self.assertEqual(self.differences(), ([], [348]))
        self.assertEqual(len(self.sync_watchlist(alien)), 1)
        self.assertEqual(self.differences(), ([], []))
        # nothing missing: nothing read
        self.assertEqual(self.sync_watchlist(), [])

    def test_films_added_on_several_pages_with_their_english_title(self):
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        amelie = create_movie(194, "Le Fabuleux Destin d'Amélie Poulain", '2001')
        amelie.languages.all().delete()
        UserWatchlist.objects.create(user=self.user, media=amelie)
        self.import_export()
        with patch('medias.fetch.TMDBService') as tmdb:
            tmdb.return_value.get_media.return_value = {'title': "Amélie & Co", 'overview': ''}
            self.assertEqual(len(self.sync_watchlist('<div data-item-name="Alien (1979)">', '<div data-item-name="Am&eacute;lie &amp; Co (2001)">')), 2)
        self.assertEqual(self.differences(), ([], []))

    def test_film_added_long_ago_to_the_watchlist_of_letterboxd(self):
        cache.clear()
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        self.import_export()
        other, alien = '<div data-item-name="Heat (1995)">', '<div data-item-name="Alien (1979)">'
        # two pages for each sync, from the start again after the last one
        for page in (2, 3, 4, 2):
            self.assertEqual([url.split('/')[-2] for url in self.sync_watchlist(other, other, other)], ['1', str(page)])
        self.assertEqual(self.differences(), ([], [348]))
        self.assertEqual(len(self.sync_watchlist(other, other, alien)), 2)
        self.assertEqual(self.differences(), ([], []))

    def test_watchlist_of_letterboxd_not_read(self):
        UserWatchlist.objects.create(user=self.user, media=create_movie(348, 'Alien', '1979'))
        self.import_export()
        self.account.refresh_from_db()
        with patch('users.letterboxd.requests.get', side_effect=requests.ConnectionError):
            self.sync([])
        self.assertIsNotNone(self.account.synced_at)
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

    def test_differences_removed(self):
        def remove(**data):
            return self.client.delete('/api/v1/users/letterboxd/differences/', data, format='json').status_code

        media, alien = Media.objects.get(tmdb_id=550), create_movie(348, 'Alien', '1979')
        other = User.objects.create(username='other')
        for user in (self.user, other):
            UserWatchlist.objects.create(user=user, media=alien)
        other_view = UserHistory.objects.create(user=other, media=media, complete=True, watched_at=at(1))
        self.import_export()
        # the view that is on Letterboxd is kept, even when it's the last one
        for day in (at(1), at(5)):
            self.watch(day)
        self.log(Log(at(20).date()))
        self.assertEqual(self.differences(), ([550], [348]))
        self.assertEqual(remove(id=550, type='log'), 204)
        self.assertEqual([view.letterboxd_date for view in self.views()], [at(20).date()])
        self.assertEqual(remove(id=348, type='watchlist'), 204)
        self.assertEqual(self.differences(), ([], []))
        self.assertTrue(UserHistory.objects.filter(id=other_view.id).exists())
        self.assertEqual(UserWatchlist.objects.get().user, other)
        self.assertEqual((remove(id=1, type='log'), remove(id=550, type='x')), (404, 400))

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


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class UsernameTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.other = User.objects.create_user('Nino', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def rename(self, username, user=None):
        response = self.client.patch(f'/api/v1/users/{(user or self.user).id}/', {'username': username}, format='json')
        self.user.refresh_from_db()
        return response

    def test_rename(self):
        # the case alone can change
        for username in ('new_name', 'New_Name'):
            response = self.rename(username)
            self.assertEqual((response.status_code, response.data['username'], self.user.username), (200, username, username))

    def test_invalid_names(self):
        for username in ('nino', 'ab', 'a' * 33, 'with space', ''):
            response = self.rename(username)
            self.assertEqual((response.status_code, list(response.data), self.user.username), (400, ['username'], 'user'), username)

    def test_only_the_owner(self):
        self.assertIn(self.rename('stolen', self.other).status_code, (403, 404))
        self.other.refresh_from_db()
        self.assertEqual(self.other.username, 'Nino')

    def test_other_settings_keep_the_name(self):
        response = self.client.patch(f'/api/v1/users/{self.user.id}/', {'color': 'red'}, format='json')
        self.assertEqual((response.status_code, response.data['username']), (200, 'user'))

    def test_register(self):
        self.client.force_authenticate(None)
        for username, status in (('nino', 400), ('ab', 400), ('new_user', 201)):
            response = self.client.post('/api/v1/users/', {'username': username, 'password': 'a-Long-pass-42'}, format='json')
            self.assertEqual(response.status_code, status, username)


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class LibraryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        drama, crime = (Genre.objects.create(genre_id=genre_id) for genre_id in (18, 80))
        for tmdb_id, title, year, rating, type, genres in ((1, 'Zodiac', '2007', 7.5, 'movies', [drama, crime]), (2, 'Élite', '2018', 8, 'series', [crime]),
                                                           (3, 'eXistenZ', '1999', 6.8, 'movies', []), (4, 'Amélie', '2001', 7.9, 'movies', [drama])):
            media = create_movie(tmdb_id, title, year)
            Media.objects.filter(id=media.id).update(type=type, rating=rating)
            media.genres.set(genres)
            UserWatchlist.objects.create(user=self.user, media=media)

    def library(self, name='watchlist', **params):
        response = self.client.get(f'/api/v1/users/{self.user.id}/library/{name}/', params)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], len(response.data['results']))
        return [int(media['id']) for media in response.data['results']]

    def test_sort(self):
        self.assertEqual(self.library(), [4, 3, 2, 1])
        self.assertEqual(self.library(sort='title', order='asc'), [4, 2, 3, 1])
        self.assertEqual(self.library(sort='title', order='desc'), [1, 3, 2, 4])
        self.assertEqual(self.library(sort='year', order='desc'), [2, 1, 4, 3])
        self.assertEqual(self.library(sort='grade', order='asc'), [3, 1, 4, 2])
        self.assertEqual(self.library(sort='password'), [4, 3, 2, 1])

    def test_filters(self):
        for search in ('amelie', 'AMÉLIE', ' mél '):
            self.assertEqual(self.library(search=search), [4], search)
        self.assertEqual(self.library(search='%'), [])
        self.assertEqual(self.library(type='series'), [2])
        self.assertEqual(self.library(type='movies'), [4, 3, 1])
        self.assertEqual(self.library(genres='18'), [4, 1])
        self.assertEqual(self.library(genres='18,80'), [1])
        self.assertEqual(self.library(genres='x'), [4, 3, 2, 1])
        self.assertEqual(self.library(genres='80', type='movies', search='zod', sort='title'), [1])

    def give_opinion(self, user, media, half_stars=None, liked=False, from_letterboxd=True):
        if liked:
            UserLike.objects.create(user=user, media=media, from_letterboxd=from_letterboxd)
        if half_stars:
            UserRating.objects.create(user=user, media=media, half_stars=half_stars, from_letterboxd=from_letterboxd)

    def test_likes(self):
        LetterboxdAccount.objects.create(user=self.user, username='user')
        for tmdb_id in (1, 2):
            self.give_opinion(self.user, Media.objects.get(tmdb_id=tmdb_id), liked=True)
        self.give_opinion(self.user, Media.objects.get(tmdb_id=3), liked=True, from_letterboxd=False)
        self.assertEqual(self.library(liked='1'), [2, 1])
        self.assertEqual(self.library(liked='1', type='movies'), [1])
        url = f'/api/v1/users/{self.user.id}/watchlist/'
        self.assertEqual({int(media['id']): media['liked'] for media in self.client.get(url).data['results']}, {1: True, 2: True, 3: False, 4: False})
        self.assertTrue(self.client.get('/api/v1/movies/1/').data['liked'])
        # filtered by the likes of the user of the list, whoever is looking at it
        medias = APIClient().get(f'/api/v1/users/{self.user.id}/library/watchlist/', {'liked': '1'}).data['results']
        self.assertEqual([(int(media['id']), media['liked']) for media in medias], [(2, False), (1, False)])

    def test_opinions_only_with_letterboxd(self):
        def get_opinions():
            media = self.client.get('/api/v1/movies/1/').data
            library = self.client.get(f'/api/v1/users/{self.user.id}/library/watchlist/').data
            rating = next(media['user_rating'] for media in library['results'] if media['id'] == '1')
            return media['liked'], media['user_rating'], rating, library['has_letterboxd'], self.library(liked='1')

        self.give_opinion(self.user, Media.objects.get(tmdb_id=1), 7, liked=True)
        nothing = (False, None, None)
        self.assertEqual(get_opinions(), (*nothing, False, []))
        account = LetterboxdAccount.objects.create(user=self.user, username='user')
        self.assertEqual(get_opinions(), (True, 3.5, 3.5, True, [1]))
        # given on HyperTube
        UserLike.objects.update(from_letterboxd=False)
        UserRating.objects.update(from_letterboxd=False)
        self.assertEqual(get_opinions(), (*nothing, True, []))
        account.delete()
        self.assertEqual(get_opinions(), (*nothing, False, []))
        for method, path in (('post', 'like'), ('delete', 'like'), ('put', 'rating'), ('delete', 'rating')):
            self.assertEqual(getattr(self.client, method)(f'/api/v1/movies/1/{path}/').status_code, 404)

    def test_library_with_the_ratings_of_the_viewer(self):
        friend = User.objects.create_user('friend', password='x')
        zodiac, serie, existenz = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 2, 3))
        for user, media, half_stars in ((self.user, zodiac, 9), (self.user, serie, 10), (self.user, existenz, 1), (friend, zodiac, 2)):
            LetterboxdAccount.objects.get_or_create(user=user, defaults={'username': user.username})
            self.give_opinion(user, media, half_stars)

        def ratings(client):
            results = client.get(f'/api/v1/users/{self.user.id}/library/watchlist/').data['results']
            return {int(media['id']): media['user_rating'] for media in results}

        self.assertEqual(ratings(self.client), {1: 4.5, 2: 5, 3: 0.5, 4: None})
        other = APIClient()
        self.assertEqual(ratings(other), {1: None, 2: None, 3: None, 4: None})
        other.force_authenticate(friend)
        self.assertEqual(ratings(other), {1: 1, 2: None, 3: None, 4: None})
        self.assertEqual([self.library(user_rating=value) for value in ('4.5', '5', '5.0', '0.5', '3', 'none', 'x', '4.7')],
                         [[1], [2], [2], [3], [], [4], [4, 3, 2, 1], [4, 3, 2, 1]])
        self.assertEqual(self.library(sort='user_rating', order='desc'), [2, 1, 3, 4])
        self.assertEqual(self.library(sort='user_rating', order='asc'), [3, 1, 2, 4])

    def test_library_with_the_ratings_of_its_user(self):
        friend = User.objects.create_user('friend', password='x')
        zodiac, serie, existenz = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 2, 3))
        for user, media, half_stars in ((self.user, zodiac, 9), (self.user, existenz, 1), (friend, serie, 2)):
            LetterboxdAccount.objects.get_or_create(user=user, defaults={'username': user.username})
            self.give_opinion(user, media, half_stars)

        def library(client, **params):
            data = client.get(f'/api/v1/users/{self.user.id}/library/watchlist/', params).data
            return [(int(media['id']), media['owner_rating']) for media in data['results']], data['has_user_ratings'], data['has_owner_ratings']

        by_date = [(4, None), (3, 0.5), (2, None), (1, 4.5)]
        other = APIClient()
        self.assertEqual(library(self.client), (by_date, True, True))
        self.assertEqual(library(other), (by_date, False, True))
        other.force_authenticate(friend)
        self.assertEqual(library(other), (by_date, True, True))
        self.assertEqual(library(other, sort='owner_rating', order='desc')[0], [(1, 4.5), (3, 0.5), (4, None), (2, None)])
        self.assertEqual(library(other, sort='owner_rating', order='asc')[0], [(3, 0.5), (1, 4.5), (4, None), (2, None)])
        # only among the medias of this type
        self.assertEqual(library(other, type='movies')[1:], (False, True))
        self.assertEqual(library(other, type='series')[1:], (True, False))
        # the other filters don't change whose ratings can be displayed
        self.assertEqual(library(other, search='nothing'), ([], True, True))
        LetterboxdAccount.objects.filter(user=self.user).delete()
        self.assertEqual(library(other), ([(4, None), (3, None), (2, None), (1, None)], True, False))
        User.objects.filter(id=self.user.id).update(history_visibility='private')
        self.assertEqual(library(other), ([], False, False))

    def test_own_activity(self):
        friend, other = (User.objects.create_user(name, password='x') for name in ('friend', 'other'))
        UserFollow.objects.create(follower=self.user, followed=friend)
        # several followers: a view is still displayed once
        UserFollow.objects.create(follower=friend, followed=self.user)
        UserFollow.objects.create(follower=other, followed=self.user)
        movie = Media.objects.get(tmdb_id=1)
        for user in (friend, other, self.user):
            UserHistory.objects.create(user=user, media=movie, complete=True, watched_at=timezone.now())
        self.user.history_visibility = 'private'
        self.user.save()

        def watchers():
            urls = ('/api/v1/users/following/activity/', '/api/v1/movies/friends-activity/')
            first, second = ([view['user']['username'] for view in self.client.get(url).data['results']] for url in urls)
            self.assertEqual(first, second)
            return first

        self.assertFalse(self.client.get('/api/v1/users/me/').data['show_own_activity'])
        self.assertEqual(watchers(), ['friend'])
        for value, expected in ((True, ['user', 'friend']), (False, ['friend'])):
            response = self.client.patch(f'/api/v1/users/{self.user.id}/', {'show_own_activity': value}, format='json')
            self.assertEqual((response.status_code, response.data['show_own_activity']), (200, value))
            # read again at each request on the site, but not with force_authenticate
            self.user.refresh_from_db()
            self.assertEqual(watchers(), expected)
        # nobody else sees the choice
        self.assertNotIn('show_own_activity', self.client.get(f'/api/v1/users/{friend.id}/').data)

    def test_activity_has_every_episode(self):
        friend = User.objects.create_user('friend', password='x')
        UserFollow.objects.create(follower=self.user, followed=friend)
        serie = Media.objects.get(tmdb_id=2)
        season = Season.objects.create(serie=serie, season_number=1, rating=8)
        now = timezone.now()
        views = []
        for number in range(1, 46):
            episode = Episode.objects.create(serie=serie, season=season, episode_number=number, runtime=50, rating=8, release_date='2020-01-01')
            views.append(UserHistory.objects.create(user=friend, media=serie, episode=episode, complete=True, watched_at=now))
        found, page = [], 1
        while page:
            data = self.client.get('/api/v1/series/friends-activity/', {'page': page}).data
            found += [view['episode']['episode_number'] for view in data['results']]
            page = page + 1 if len(found) < data['count'] and data['results'] else None
        self.assertEqual(found, list(range(45, 0, -1)))

    def test_opinions_of_the_friends(self):
        friend = User.objects.create_user('friend', password='x')
        UserFollow.objects.create(follower=self.user, followed=friend)
        movie, serie = Media.objects.get(tmdb_id=1), Media.objects.get(tmdb_id=2)
        season = Season.objects.create(serie=serie, season_number=1, rating=8)
        episode = Episode.objects.create(serie=serie, season=season, episode_number=1, runtime=50, rating=8, release_date='2020-01-01')
        for user in (self.user, friend):
            UserHistory.objects.create(user=user, media=movie, complete=True, watched_at=timezone.now())
        UserHistory.objects.create(user=friend, media=serie, episode=episode, complete=True, watched_at=timezone.now())
        for media in (movie, serie):
            self.give_opinion(friend, media, 7, liked=True)
        for opinion in ((False, None), (True, 3.5)):
            watched_by = self.client.get('/api/v1/movies/1/').data['watched_by']
            self.assertEqual({user['username']: (user['has_like'], user['stars']) for user in watched_by}, {'user': (False, None), 'friend': opinion})
            self.assertEqual([(user['has_like'], user['stars']) for user in get_season_watched_by(self.user, season)[episode.id]], [opinion])
            activity = self.client.get('/api/v1/users/following/activity/').data['results']
            self.assertEqual([(int(view['id']), view['has_like'], view['stars'], view['has_comment']) for view in activity], [(2, *opinion, False), (1, *opinion, False)])
            # displayed once the friend is connected, whoever is looking at it
            LetterboxdAccount.objects.get_or_create(user=friend, defaults={'username': 'friend'})

    def test_original_title(self):
        media = Media.objects.get(tmdb_id=4)
        media.languages.update(title='The Fabulous Destiny')
        self.assertEqual((self.library(search='amelie'), self.library(search='fabulous')), ([4], [4]))
        self.assertEqual(self.library(sort='title'), [2, 3, 4, 1])

    def test_history_has_each_media_once(self):
        zodiac, amelie = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 4))
        for media in (zodiac, amelie, zodiac):
            UserHistory.objects.create(user=self.user, media=media, complete=True, pourcent=100)
        self.assertEqual(self.library('history'), [1, 4])
        self.assertEqual(self.library('history', genres='18,80'), [1])
        result = self.client.get(f'/api/v1/users/{self.user.id}/library/history/').data['results'][0]
        self.assertEqual((result['genres'], result['rating'], result['complete']), ([18, 80], 7.5, True))

    def test_years(self):
        self.assertEqual(self.library(year='2001'), [4])
        self.assertEqual(self.library(year='2000s'), [4, 1])
        self.assertEqual(self.library(year='200'), [4, 3, 2, 1])
        response = self.client.get(f'/api/v1/users/{self.user.id}/library/watchlist/', {'type': 'movies', 'year': '2001'})
        self.assertEqual(response.data['years'], ['2007', '2001', '1999'])

    def test_rating(self):
        self.assertEqual((self.library(rating='7'), self.library(rating='8'), self.library(rating='x')), ([4, 2, 1], [2], [4, 3, 2, 1]))

    def test_language(self):
        Media.objects.filter(tmdb_id=4).update(original_language='fr')
        Media.objects.filter(tmdb_id=2).update(original_language='es')
        self.assertEqual((self.library(language='fr'), self.library(language='en'), self.library(language='x')), ([4], [3, 1], [4, 3, 2, 1]))
        response = self.client.get(f'/api/v1/users/{self.user.id}/library/watchlist/', {'type': 'movies', 'language': 'fr'})
        self.assertEqual(response.data['languages'], ['en', 'fr'])

    def test_year_of_the_views(self):
        zodiac, amelie = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 4))
        for media, year in ((zodiac, 2024), (zodiac, 2026), (amelie, 2026)):
            UserHistory.objects.create(user=self.user, media=media, complete=True, watched_at=datetime(year, 6, 1, tzinfo=tz.utc))
        self.assertEqual((self.library('history', viewed='2024'), self.library('history', viewed='2025')), ([1], []))
        self.assertEqual(sorted(self.library('history', viewed='2026')), [1, 4])
        self.assertEqual(self.client.get(f'/api/v1/users/{self.user.id}/library/history/').data['viewed_years'], [2026, 2024])

    def test_watched_by_the_viewer(self):
        def watched():
            results = self.client.get(f'/api/v1/users/{self.user.id}/library/watchlist/').data['results']
            return [int(media['id']) for media in results if media['viewer_watched']]

        other = User.objects.create_user('other', password='x')
        zodiac, elite = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 2))
        UserHistory.objects.create(user=other, media=zodiac, complete=True)
        UserHistory.objects.create(user=self.user, media=Media.objects.get(tmdb_id=4), complete=True)
        # a series is watched with its last episode
        Media.objects.filter(id=elite.id).update(number_of_episodes=2)
        season = Season.objects.create(serie=elite, season_number=1, rating=8, release_date='2018-10-05')
        episodes = [Episode.objects.create(serie=elite, season=season, episode_number=number, runtime=50, rating=8) for number in (1, 2)]
        self.client.force_authenticate(other)
        self.assertEqual(watched(), [1])
        UserHistory.objects.create(user=other, media=elite, episode=episodes[0], complete=True)
        self.assertEqual(watched(), [1])
        UserHistory.objects.create(user=other, media=elite, episode=episodes[1], complete=True)
        self.assertEqual(watched(), [2, 1])
        self.client.force_authenticate(None)
        self.assertEqual(watched(), [])

    def test_watched_episodes(self):
        elite, amelie = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (2, 4))
        Media.objects.filter(id=elite.id).update(number_of_episodes=3)
        for season_number in (0, 1):
            season = Season.objects.create(serie=elite, season_number=season_number, rating=8, release_date='2018-10-05')
            for number in (1, 2):
                episode = Episode.objects.create(serie=elite, season=season, episode_number=number, runtime=50, rating=8)
                # watched twice, or not finished for the last one
                complete = season_number == 0 or number == 1
                for _ in range(2 if complete else 1):
                    UserHistory.objects.create(user=self.user, media=elite, episode=episode, complete=complete)
        UserHistory.objects.create(user=self.user, media=amelie, complete=True)
        # the ones of the user of the list, whoever looks at it
        self.client.force_authenticate(User.objects.create_user('other', password='x'))
        results = self.client.get(f'/api/v1/users/{self.user.id}/library/history/').data['results']
        self.assertEqual({media['id']: (media['watched_episodes'], media['number_of_episodes']) for media in results}, {'2': (1, 3), '4': (None, None)})

    def test_views(self):
        zodiac, amelie, existenz = (Media.objects.get(tmdb_id=tmdb_id) for tmdb_id in (1, 4, 3))
        for media, watched_at, complete in ((amelie, at(12), True), (zodiac, at(10), True), (zodiac, at(15), True), (existenz, None, False)):
            UserHistory.objects.create(user=self.user, media=media, complete=complete, watched_at=watched_at)
        UserHistory.objects.filter(media=existenz).update(updated_at=at(1))
        # sorted by the day of the views, not by the day they were added
        self.assertEqual((self.library('history'), self.library('history', order='asc')), ([1, 4, 3], [3, 4, 1]))
        results = self.client.get(f'/api/v1/users/{self.user.id}/library/history/').data['results']
        self.assertEqual([media['views'] for media in results], [[at(15), at(10)], [at(12)], []])

    def test_private(self):
        User.objects.filter(id=self.user.id).update(history_visibility='private')
        self.assertEqual(len(self.library()), 4)
        self.client.force_authenticate(User.objects.create_user('other', password='x'))
        self.assertEqual((self.library(), self.library('history')), ([], []))


@override_settings(NTFY_TOPIC='')
class AdminUsersTests(TestCase):
    def test_counts(self):
        admin = User.objects.create_superuser('admin', password='x')
        friends = [User.objects.create_user(f'friend{i}') for i in range(3)]
        fields = {'year': '2025', 'release_date': '2025-01-01', 'rating': 8, 'vote_count': 8, 'status': 'Released', 'original_language': 'en',
                  'original_title': 'Media'}
        movies = [Media.objects.create(type='movies', tmdb_id=i, **fields) for i in range(4)]
        serie = Media.objects.create(type='series', tmdb_id=1, **fields)
        season = serie.seasons.create(season_number=1, rating=8, release_date='2025-01-01')
        episodes = [season.episodes.create(serie=serie, episode_number=n, episode_type='standard', runtime=50, rating=8) for n in (1, 2)]
        for movie in movies[:3]:
            UserHistory.objects.create(user=admin, media=movie, complete=True)
        UserHistory.objects.create(user=admin, media=movies[3], progress=10)
        for episode in episodes:
            UserHistory.objects.create(user=admin, media=serie, episode=episode, complete=True)
        for movie in movies:
            admin.watchlist.create(media=movie)
        for friend in friends:
            admin.following.create(followed=friend)
        admin.followers.create(follower=friends[0])
        client = APIClient()
        client.force_authenticate(admin)
        with CaptureQueriesContext(connection) as queries:
            response = client.get('/api/v1/admin-panel/users/')
        users = {user['username']: user for user in response.data['results']}
        names = ('movies_watched', 'episodes_watched', 'watchlist_count', 'following_count', 'followers_count', 'downloads_count')
        self.assertEqual([users['admin'][name] for name in names], [3, 2, 4, 3, 1, 0])
        self.assertEqual([users['friend0'][name] for name in names], [0, 0, 0, 1, 1, 0])
        # the lists joined together multiply each other: the page never loaded with a long history
        self.assertFalse([q['sql'] for q in queries if 'JOIN "users_userwatchlist"' in q['sql']])
