import re
from concurrent.futures import ThreadPoolExecutor

import requests
from django.conf import settings
from django.core.cache import cache

from config.errors import MEDIA_NOT_FOUND
from config.exceptions import external_service

LINK = re.compile(r'https://boxd\.it/[A-Za-z0-9]+')
PAGE = re.compile(r'https://letterboxd\.com/(?:[\w-]+/)?film/([\w-]+)/(?:\d+/)?', re.ASCII)
QUERY = 'SELECT ?name ?movie ?serie WHERE { VALUES ?name { %s } ?film wdt:P6127 ?name. ' \
        'OPTIONAL { ?film wdt:P4947 ?movie } OPTIONAL { ?film wdt:P4983 ?serie } }'
HEADERS = {'User-Agent': 'HyperTube/1.0 (self-hosted media server)', 'Accept': 'application/sparql-results+json'}
THREADS = 5
WIKIDATA_TIMEOUT = 15
WIKIDATA_ATTEMPTS = 3
LIFETIME = 30 * 24 * 3600


def get_film_name(link):
    response = requests.head(link, allow_redirects=False, timeout=10)
    response.raise_for_status()
    page = PAGE.fullmatch(response.headers.get('Location') or '')
    return page and page[1]


def query_wikidata(query):
    for attempt in range(1, WIKIDATA_ATTEMPTS + 1):
        try:
            response = requests.post(settings.WIKIDATA_URL, data={'query': query}, headers=HEADERS, timeout=WIKIDATA_TIMEOUT)
            response.raise_for_status()
            return response.json()['results']['bindings']
        except requests.Timeout:
            if attempt == WIKIDATA_ATTEMPTS:
                raise


def fetch_wikidata_ids(names):
    ids = {}
    for row in query_wikidata(QUERY % ' '.join(f'"{name}"' for name in names)):
        for field, type in (('movie', 'movies'), ('serie', 'series')):
            if field in row:
                ids.setdefault(row['name']['value'], {}).setdefault(type, set()).add(int(row[field]['value']))
    found = {name: next((type, types[type]) for type in ('movies', 'series') if type in types) for name, types in ids.items()}
    return {name: (type, *tmdb_ids) for name, (type, tmdb_ids) in found.items() if len(tmdb_ids) == 1}


def find_linked_medias(links):
    keys = {f'letterboxd:link:{link}': link for link in links if link and LINK.fullmatch(link)}
    res = {keys[key]: tuple(match) for key, match in cache.get_many(keys).items()}
    missing = [link for link in keys.values() if link not in res]
    if not missing:
        return res
    with external_service('Letterboxd', MEDIA_NOT_FOUND.format(type='movies')), ThreadPoolExecutor(THREADS) as executor:
        names = {link: name for link, name in zip(missing, executor.map(get_film_name, missing)) if name}
    if names:
        with external_service('Wikidata', MEDIA_NOT_FOUND.format(type='movies')):
            ids = fetch_wikidata_ids(sorted(set(names.values())))
        found = {link: ids[name] for link, name in names.items() if name in ids}
        cache.set_many({f'letterboxd:link:{link}': match for link, match in found.items()}, LIFETIME)
        res.update(found)
    return res
