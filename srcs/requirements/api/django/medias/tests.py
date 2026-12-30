from datetime import timedelta
from unittest.mock import patch

import requests
from django.contrib.auth.models import Permission
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from redis.exceptions import RedisError
from rest_framework.test import APIClient

from medias.models import Media
from users.models import User, UserHistory


def movie(id, **fields):
    return {'id': id, 'title': f'Movie {id}', 'vote_count': 8, 'release_date': '2025-12-31', 'poster_path': '/p.jpg', 'backdrop_path': '/b.jpg',
            'genre_ids': [], 'vote_average': 6.8, **fields}


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class SearchTests(TestCase):
    def setUp(self):
        cache.clear()

    def search(self, *results, runtimes=None, type='movies', error=None):
        asked = []

        def get_media(tmdb, type, movie_id, get_credits=True):
            asked.append(movie_id)
            if error:
                raise error
            return {'runtime': (runtimes or {}).get(movie_id)}

        page = {'results': list(results), 'total_results': len(results), 'total_pages': 1}
        with patch('medias.fetch.TMDBService.search_medias', return_value=page), patch('medias.fetch.TMDBService.get_media', get_media):
            response = self.client.get(f'/api/v1/{type}/?search=movie')
        self.assertEqual(response.status_code, 200)
        return [result['id'] for result in response.json()['results']], sorted(asked)

    def test_small_feature_films_are_kept(self):
        found = self.search(movie(1), movie(2), movie(3), movie(4), runtimes={1: 110, 2: 59, 3: 60, 4: 0})
        self.assertEqual(found, ([1, 3], [1, 2, 3, 4]))

    def test_images_are_needed_with_few_votes(self):
        self.assertEqual(self.search(movie(1, backdrop_path=None), movie(2, poster_path=None), runtimes={1: 110, 2: 110}), ([], []))

    def test_known_or_unreleased_movies_are_not_checked(self):
        found = self.search(movie(1, vote_count=11), movie(2, release_date='2999-01-01'), movie(3, release_date=''))
        self.assertEqual(found, ([1, 2, 3], []))

    def test_series_are_not_filtered(self):
        self.assertEqual(self.search(movie(1, first_air_date='2025-12-31'), type='series'), ([1], []))

    def test_runtimes_are_asked_once(self):
        runtimes = {1: 110, 2: 7}
        self.assertEqual(self.search(movie(1), movie(2), runtimes=runtimes), ([1], [1, 2]))
        self.assertEqual(self.search(movie(1), movie(2), runtimes=runtimes), ([1], []))

    def test_saved_movies_are_not_asked(self):
        Media.objects.create(type='movies', tmdb_id=1, original_title='Movie', year='2025', release_date='2025-12-31', rating=8, vote_count=8,
                             status='Released', original_language='fr', runtime=110)
        self.assertEqual(self.search(movie(1)), ([1], []))

    def test_tmdb_error_hides_nothing_and_is_not_cached(self):
        self.assertEqual(self.search(movie(1), error=requests.Timeout()), ([1], [1]))
        self.assertEqual(self.search(movie(1), runtimes={1: 7}), ([], [1]))

    def test_redis_down(self):
        with patch('medias.fetch.cache.get_many', side_effect=RedisError), patch('medias.fetch.cache.set', side_effect=RedisError):
            self.assertEqual(self.search(movie(1), movie(2), runtimes={1: 110, 2: 7}), ([1], [1, 2]))


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class DeleteProgressTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.media = Media.objects.create(type='movies', tmdb_id=1, original_title='Movie', year='2025', release_date='2025-12-31', rating=8,
                                          vote_count=8, status='Released', original_language='en', runtime=110, fetched_at=timezone.now(),
                                          collection_id=0)
        self.media.languages.create(lang='en', title='Movie', summary='')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def delete(self):
        return self.client.delete('/api/v1/movies/1/progress/').status_code

    def test_progress_of_a_movie_already_watched(self):
        watched = UserHistory.objects.create(user=self.user, media=self.media, complete=True, pourcent=100, watched_at=timezone.now())
        UserHistory.objects.create(user=self.user, media=self.media, progress=600, pourcent=10)
        self.assertEqual(self.delete(), 204)
        self.assertEqual(list(UserHistory.objects.all()), [watched])

    def test_views_are_deleted_from_the_last_one(self):
        first, _ = [UserHistory.objects.create(user=self.user, media=self.media, complete=True, pourcent=100) for _ in range(2)]
        self.assertEqual(self.delete(), 204)
        self.assertEqual(list(UserHistory.objects.all()), [first])
        self.assertEqual(self.delete(), 204)
        self.assertEqual(self.delete(), 404)


@override_settings(NTFY_TOPIC='', CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class FeatureTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('user', password='x')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        now = timezone.now()
        for id, days in ((1, 2), (2, 1)):
            media = Media.objects.create(type='movies', tmdb_id=id, original_title='Movie', year='2025', release_date='2025-12-31', rating=8,
                                         vote_count=8, status='Released', original_language='en', runtime=110, fetched_at=now,
                                         collection_id=0, feature=True, feature_at=now - timedelta(days=days))
            media.languages.create(lang='en', title='Movie', summary='')

    def feature(self):
        return self.client.patch('/api/v1/movies/1/feature/', {'feature': True, 'feature_at': '2000-01-01T00:00:00Z'}, format='json')

    def featured(self):
        return list(Media.objects.filter(feature=True).order_by('-feature_at').values_list('tmdb_id', flat=True))

    def test_featuring_again_moves_to_the_top(self):
        self.user.user_permissions.add(Permission.objects.get(codename='can_recommend_medias'))
        self.user = User.objects.get(pk=self.user.pk)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.featured(), [2, 1])
        response = self.feature()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.featured(), [1, 2])
        self.assertEqual(parse_datetime(response.json()['feature_at']), Media.objects.get(tmdb_id=1).feature_at)

    def test_permission_is_needed(self):
        self.assertEqual(self.feature().status_code, 403)
        self.assertEqual(self.featured(), [2, 1])
