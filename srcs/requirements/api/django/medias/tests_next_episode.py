from datetime import date, datetime, timedelta, timezone as tz

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from medias.models import Media
from users.models import User, UserHistory

DAY = timedelta(days=1)


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class NextEpisodeTests(TestCase):
    """The episode offered by the page of the series, and the one of "Continue watching"."""

    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.client = APIClient(headers={'Accept-Language': 'en'})
        self.client.force_authenticate(self.user)
        self.now = timezone.now()
        self.saved = 0

    def create(self, *counts, coming=0, specials=0, seasons=None):
        """A series with this number of episodes by season, the last ones not released yet."""
        self.media = Media.objects.create(
            type='series', tmdb_id=5, original_title='Series', year='2020', release_date='2020-01-01', rating=7, vote_count=1, status='Ended',
            original_language='en', in_production=False, number_of_seasons=seasons or len(counts), number_of_episodes=sum(counts), fetched_at=self.now)
        self.media.languages.create(lang='en', title='Series', summary='')
        for number, count in [(0, specials)] * bool(specials) + list(enumerate(counts, 1)):
            season = self.media.seasons.create(season_number=number, rating=7, release_date='2020-01-01', fetched_at=self.now)
            season.languages.create(lang='en', name='', overview='')
            for n in range(1, count + 1):
                released = not (number == len(counts) and n > count - coming)
                season.episodes.create(serie=self.media, episode_number=n, episode_type='standard', runtime=50, rating=7,
                                       release_date='2020-01-01' if released else (date.today() + 10 * DAY).isoformat())

    def add(self, season, episode, saved_at, **fields):
        view = UserHistory.objects.create(user=self.user, media=self.media,
                                          episode=self.media.episodes.get(season__season_number=season, episode_number=episode), **fields)
        UserHistory.objects.filter(id=view.id).update(created_at=saved_at, updated_at=saved_at)

    def watch(self, season, *episodes, on=None, saved_at=None):
        """on: the date of the first view, one day by episode, or None when it's unknown. They are saved in this order: now, or at saved_at."""
        for index, episode in enumerate(episodes):
            self.saved += 1
            self.add(season, episode, (saved_at or self.now) + timedelta(seconds=self.saved), complete=True, pourcent=100,
                     watched_at=on and datetime.combine(on + index * DAY, datetime.min.time(), tz.utc))

    def start(self, season, episode, saved_at, progress=20):
        self.add(season, episode, saved_at, progress=progress, pourcent=40)

    def check(self, season, episode, progress=0, continued=True):
        self.assertEqual(self.client.get('/api/v1/series/5/').data['next_episode'],
                         {'season_number': season, 'episode_number': episode, 'progress': progress})
        medias = self.client.get(f'/api/v1/users/{self.user.id}/continue-watching/').data['results']
        self.assertEqual([(m['episode']['season_number'], m['episode']['episode_number'], m['progress']) for m in medias],
                         [(season, episode, progress)] if continued else [])

    # without any date
    def test_import_in_the_wrong_order(self):
        """The episode 5 is saved last: it says nothing of the last one watched."""
        self.create(10)
        self.watch(1, 8, 7, 6, 4, 3, 2, 1, 5)
        self.check(1, 9)

    def test_nothing_watched(self):
        self.create(3)
        self.check(1, 1, continued=False)

    def test_season_watched(self):
        self.create(3, 3)
        self.watch(1, 3, 2, 1)
        self.check(2, 1)

    def test_next_season_not_fetched_yet(self):
        """The page offers it without waiting for TMDB."""
        self.create(3, seasons=2)
        self.watch(1, 3, 2, 1)
        data = self.client.get('/api/v1/series/5/').data['next_episode']
        self.assertEqual((data['season_number'], data['episode_number']), (2, 1))

    def test_series_watched(self):
        self.create(3, 3)
        self.watch(2, 3, 2, 1)
        self.watch(1, 3, 2, 1)
        self.check(1, 1, continued=False)

    def test_skipped_episodes(self):
        self.create(8)
        self.watch(1, 5, 1, 2)
        self.check(1, 6)

    def test_only_a_skipped_episode_left(self):
        """Offered by the page, but the series is not in "Continue watching" for it."""
        self.create(4)
        self.watch(1, 4, 2, 1)
        self.check(1, 3, continued=False)

    # with dates
    def test_date_before_the_order_of_import(self):
        self.create(8)
        self.watch(1, 3, on=date(2024, 1, 3))
        self.watch(1, 1, 2, on=date(2024, 1, 1))
        self.check(1, 4)

    def test_dated_and_undated_views(self):
        """The episodes watched after the last one with a date are not offered again."""
        self.create(10)
        self.watch(1, 8, 7, 6, 4, 3, 2, 1)
        self.watch(1, 5, on=date(2024, 1, 5))
        self.check(1, 9)

    def test_date_more_accurate_than_the_furthest_episode(self):
        self.create(5, 5)
        self.watch(2, 4)
        self.watch(1, 2, on=date(2024, 1, 5))
        self.check(1, 3)

    def test_season_logged_on_the_same_day(self):
        self.create(5)
        for episode in (3, 1, 2):
            self.watch(1, episode, on=date(2024, 1, 1))
        self.check(1, 4)

    def test_import_saved_twice(self):
        """The same episode with and without its date is not a series watched again."""
        self.create(10)
        self.watch(1, 5, on=date(2024, 1, 5))
        self.watch(1, *range(1, 9))
        self.check(1, 9)

    # watched again
    def test_rewatch_with_dates(self):
        self.create(3, 3)
        self.watch(1, 1, 2, 3, on=date(2023, 1, 1))
        self.watch(2, 1, 2, 3, on=date(2023, 2, 1))
        self.watch(1, 1, 2, on=date(2024, 1, 1))
        self.check(1, 3)
        self.watch(1, 3, on=date(2024, 1, 3))
        self.check(2, 1)
        self.watch(2, 1, 2, 3, on=date(2024, 2, 1))
        self.check(1, 1, continued=False)

    def test_rewatch_after_an_import_without_dates(self):
        self.create(5)
        self.watch(1, 5, 4, 3, 2, 1, saved_at=self.now - 30 * DAY)
        self.watch(1, 1, 2, on=self.now.date() - 5 * DAY)
        self.check(1, 3)

    # in progress
    def test_episode_in_progress(self):
        self.create(5)
        self.watch(1, 1, 2, on=date(2024, 1, 1))
        self.start(1, 3, self.now)
        self.check(1, 3, progress=20)

    def test_episode_in_progress_before_an_import(self):
        self.create(8)
        self.start(1, 6, self.now - 5 * DAY)
        self.watch(1, 5, 4, 3, 2, 1)
        self.check(1, 6, progress=20)

    def test_episode_in_progress_then_imported_as_watched(self):
        self.create(8)
        self.start(1, 2, self.now - 5 * DAY)
        self.watch(1, 3, 2, 1)
        self.check(1, 4)

    def test_episode_given_up(self):
        """Another one was finished since."""
        self.create(8)
        self.start(1, 2, datetime(2024, 1, 1, tzinfo=tz.utc))
        self.watch(1, 4, on=date(2024, 2, 1))
        self.check(1, 5)

    def test_rewatch_in_progress(self):
        self.create(3)
        self.watch(1, 1, 2, 3, on=date(2023, 1, 1))
        self.start(1, 1, self.now)
        self.check(1, 1, progress=20)

    # not released
    def test_episode_not_released(self):
        """The page displays the next one, that can't be continued yet."""
        self.create(4, coming=1)
        self.watch(1, 3, 2, 1)
        self.check(1, 4, continued=False)

    # specials
    def test_special_does_not_move_the_series(self):
        self.create(5, specials=3)
        self.watch(1, 1, 2, on=date(2024, 1, 1))
        self.watch(0, 1, on=date(2024, 2, 1))
        self.check(1, 3)

    def test_only_a_special_watched(self):
        self.create(5, specials=3)
        self.watch(0, 1)
        self.check(1, 1, continued=False)

    def test_specials_are_not_missing(self):
        self.create(2, specials=3)
        self.watch(1, 2, 1)
        self.check(1, 1, continued=False)

    def test_special_in_progress(self):
        self.create(5, specials=3)
        self.watch(1, 1, on=date(2024, 1, 1))
        self.start(0, 2, self.now)
        self.check(0, 2, progress=20)
