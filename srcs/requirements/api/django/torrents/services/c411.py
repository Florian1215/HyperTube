import requests
import xmltodict
from rest_framework.exceptions import NotFound

from config.errors import TORRENT_NOT_FOUND
from config.settings import C411_BASE_URL, C411_API_KEY


class C411Client:
    # the maximum C411 accepts
    PAGE_SIZE = 100
    MAX_PAGES = 5

    @staticmethod
    def ping():
        """A real search (The Matrix), limited to one result: a wrong API key fails too."""
        params = {'t': 'movie', 'apikey': C411_API_KEY, 'tmdbid': 603, 'limit': 1}
        response = requests.get(f'{C411_BASE_URL}/torznab', params=params, timeout=20)
        response.raise_for_status()
        # C411 may answer 200 with an <error> instead of the results
        xmltodict.parse(response.text)['rss']['channel']

    @staticmethod
    def search_medias(tmdbId, seasonNumber=None, tv=False):
        url = f'{C411_BASE_URL}/torznab?'
        params = {
            't': 'tvsearch' if tv or seasonNumber is not None else 'movie',
            'apikey': C411_API_KEY,
            'tmdbid': tmdbId,
        }
        if seasonNumber is not None:
            params['season'] = seasonNumber
        # C411 gives 25 results by default, in no useful order: every page is needed to get the last episodes
        params['limit'] = C411Client.PAGE_SIZE
        res = []
        for page in range(C411Client.MAX_PAGES):
            params['offset'] = page * C411Client.PAGE_SIZE
            response = requests.get(url, params=params, headers={'Accept': 'application/json'}, timeout=30)
            response.raise_for_status()
            data = xmltodict.parse(response.text)
            items = (data['rss']['channel'] or {}).get('item', [])
            if isinstance(items, dict):
                items = [items]
            for obj in items:
                for i in obj['torznab:attr']:
                    obj[i['@name']] = i['@value']
            res += items
            if len(items) < C411Client.PAGE_SIZE:
                break
        if not res:
            raise NotFound(TORRENT_NOT_FOUND)
        return res
