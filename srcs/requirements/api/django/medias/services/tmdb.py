from typing import Literal

import requests

from django.conf import settings
from rest_framework.exceptions import NotFound

from config.errors import MEDIA_NOT_FOUND

# The series whose TMDB seasons are not the ones of the streaming service and of the torrents:
# their seasons are read from one of their TMDB episode groups, each group of it being a season.
EPISODE_GROUPS = {
    # La casa de papel: TMDB has 3 seasons (the Spanish broadcast), Netflix and the torrents have 5 parts
    71446: '5eb730dfca7ec6001f7beb51',  # "Netflix Parts (edited version)"
}


class TMDBService:
    PER_PAGE = 20
    DEFAULT_LANGUAGE = 'en'
    LANGUAGES_CODE = {
        'en': 'en-US',
        'de': 'de-DE',
        'fr': 'fr-FR'
    }

    # Talk, News, Reality
    EXCLUDED_TV_GENRES = [10767, 10763, 10764]

    def __init__(self, language):
        self.headers = {
            'Authorization': f'Bearer {settings.TMDB_API_KEY}',
            'accept': 'application/json',
        }
        self.lang2 = language
        if not self.lang2:
            self.lang2 = self.DEFAULT_LANGUAGE
        self.lang4 = self.LANGUAGES_CODE.get(self.lang2)

    def ping(self):
        response = requests.get(f'{settings.TMDB_BASE_URL}/configuration', headers=self.headers, timeout=10)
        response.raise_for_status()
        response.json()['images']

    @staticmethod
    def get_type(type: Literal['movies', 'series']):
        if type == 'series':
            return 'tv'
        return 'movie'

    @staticmethod
    def format_serie(media_data):
        media_data['title'] = media_data['name']
        media_data['original_title'] = media_data['original_name']
        media_data['release_date'] = media_data['first_air_date']
        return media_data

    def search_medias(self, type, query, page=1):
        type = TMDBService.get_type(type)
        params = {
            'language': self.lang4,
            'page': page,
        }

        if query == 'popular' and type == 'tv':
            endpoint = 'discover/tv'
            params['sort_by'] = 'popularity.desc'
            params['without_genres'] = ','.join(str(genre) for genre in self.EXCLUDED_TV_GENRES)
        elif query == 'popular':
            endpoint = f'{type}/popular'
        elif query == 'top_rated':
            endpoint = f'{type}/top_rated'
        else:
            params['query'] = query
            endpoint = f'search/{type}'

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/{endpoint}',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        res = response.json()
        if type == 'tv':
            for media_data in res['results']:
                TMDBService.format_serie(media_data)
        return res

    def search_movie_by_year(self, title, year, include_adult=False):
        """The year is the one of any release date of the movie: a festival, another country..."""
        response = requests.get(
            f'{settings.TMDB_BASE_URL}/search/movie',
            headers=self.headers,
            params={'language': self.lang4, 'query': title, 'include_adult': include_adult, **({'year': year} if year else {})},
            timeout=10,
        )
        response.raise_for_status()
        return response.json()['results']

    def get_movie_titles(self, movie_id):
        """Every title of a movie, in all the countries and languages."""
        response = requests.get(
            f'{settings.TMDB_BASE_URL}/movie/{movie_id}',
            headers=self.headers,
            params={'append_to_response': 'alternative_titles,translations'},
            timeout=10,
        )
        response.raise_for_status()
        res = response.json()
        titles = [title['title'] for title in res['alternative_titles']['titles']]
        titles += [translation['data'].get('title') for translation in res['translations']['translations']]
        return [title for title in titles if title]

    def get_media(self, type, tmdb_id, get_credits=True):
        type = TMDBService.get_type(type)
        params = {
            'language': self.lang4
        }
        if get_credits:
            params['append_to_response'] = 'credits'

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/{type}/{tmdb_id}',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        res = response.json()
        if type == 'tv':
            TMDBService.format_serie(res)
            group_id = EPISODE_GROUPS.get(res['id'])
            if group_id:
                group = self.get_episode_group(group_id)
                res['number_of_seasons'] = group['group_count']
                res['number_of_episodes'] = group['episode_count']
        return res

    def get_images_media(self, type, tmdb_id):
        type = TMDBService.get_type(type)
        params = {
            'include_image_language': 'null'
        }

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/{type}/{tmdb_id}/images',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def get_season(self, tmdb_id, season_number, get_images=True):
        group_id = EPISODE_GROUPS.get(int(tmdb_id))
        if group_id is None:
            return self.get_tmdb_season(tmdb_id, season_number, get_images)
        season_number = int(season_number)
        part = next((part for part in self.get_episode_group(group_id)['groups'] if part['order'] == season_number), None)
        if part is None or not part['episodes']:
            raise NotFound(MEDIA_NOT_FOUND.format(type='season'))
        episodes = sorted(part['episodes'], key=lambda episode: episode['order'])
        # the overview, the rating and the poster are the ones of the TMDB season of its first episode
        season_data = self.get_tmdb_season(tmdb_id, episodes[0]['season_number'], get_images)
        return {
            **season_data,
            'season_number': season_number,
            'name': part['name'],
            'air_date': episodes[0]['air_date'],
            'episodes': [{**episode, 'episode_number': number} for number, episode in enumerate(episodes, 1)],
        }

    def get_tmdb_season(self, tmdb_id, season_number, get_images=True):
        params = {
            'language': self.lang4,
            'include_image_language': 'null'
        }
        if get_images:
            params['append_to_response'] = 'images'

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/tv/{tmdb_id}/season/{season_number}',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def get_episode_group(self, group_id):
        response = requests.get(
            f'{settings.TMDB_BASE_URL}/tv/episode_group/{group_id}',
            headers=self.headers,
            params={'language': self.lang4},
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def search_people(self, query, page=1):
        params = {
            'language': self.lang4,
            'page': page,
        }
        if query:
            params['query'] = query
            endpoint = 'search/person'
        else:
            endpoint = 'person/popular'

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/{endpoint}',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def get_person(self, person_id, get_credits=False):
        params = {
            'language': self.lang4
        }
        if get_credits:
            params['append_to_response'] = 'combined_credits'

        response = requests.get(
            f'{settings.TMDB_BASE_URL}/person/{person_id}',
            headers=self.headers,
            params=params,
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def get_person_short_movies(self, person_id, max_runtime):
        """The ids of the movies of a person that TMDB lists with a runtime of at most max_runtime minutes."""
        ids = set()
        page = total_pages = 1
        while page <= total_pages:
            response = requests.get(
                f'{settings.TMDB_BASE_URL}/discover/movie',
                headers=self.headers,
                params={
                    'with_people': person_id,
                    'with_runtime.gte': 1,
                    'with_runtime.lte': max_runtime,
                    'include_video': 'true',
                    'page': page,
                },
                timeout=10,
            )
            response.raise_for_status()
            res = response.json()
            ids.update(media_data['id'] for media_data in res['results'])
            total_pages = res['total_pages']
            page += 1
        return ids

    def get_collection(self, collection_id):
        response = requests.get(
            f'{settings.TMDB_BASE_URL}/collection/{collection_id}',
            headers=self.headers,
            params={'language': self.lang4},
            timeout=10,
        )
        response.raise_for_status()
        return response.json()
