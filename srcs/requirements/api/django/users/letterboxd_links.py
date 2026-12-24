"""The exact media of the films of a Letterboxd export, from their links and without searching their title.

The short link of a film redirects to its page, whose address has the unique name of the film: https://boxd.it/4O24 ->
https://letterboxd.com/film/her/. The page has its TMDB id, but Letterboxd blocks the programs that read a few of them:
only the redirection is read, and Wikidata, open and made for this, gives the TMDB id of the unique name."""
import re
from concurrent.futures import ThreadPoolExecutor

import requests
from django.conf import settings
from django.core.cache import cache

from config.errors import MEDIA_NOT_FOUND
from config.exceptions import external_service

# the links come from a file sent by the user: no other address is ever requested
LINK = re.compile(r'https://boxd\.it/[A-Za-z0-9]+')
# a link of the diary goes to the log of the member: /user/film/her/1/
PAGE = re.compile(r'https://letterboxd\.com/(?:[\w-]+/)?film/([\w-]+)/(?:\d+/)?', re.ASCII)
# Letterboxd film ID, TMDB movie ID and TMDB TV series ID
QUERY = 'SELECT ?name ?movie ?serie WHERE { VALUES ?name { %s } ?film wdt:P6127 ?name. ' \
        'OPTIONAL { ?film wdt:P4947 ?movie } OPTIONAL { ?film wdt:P4983 ?serie } }'
# Wikidata refuses the requests without a name
HEADERS = {'User-Agent': 'HyperTube/1.0 (self-hosted media server)', 'Accept': 'application/sparql-results+json'}
THREADS = 5
# answered in 1 or 2 seconds, but some requests never are: the same one asked again is
WIKIDATA_TIMEOUT = 15
WIKIDATA_ATTEMPTS = 3
LIFETIME = 30 * 24 * 3600


def get_film_name(link):
    """'her', None when the link isn't the one of a film."""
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
    """{name: (type, tmdb_id)}, without the films Wikidata doesn't know or has several ids for."""
    ids = {}
    for row in query_wikidata(QUERY % ' '.join(f'"{name}"' for name in names)):
        for field, type in (('movie', 'movies'), ('serie', 'series')):
            if field in row:
                ids.setdefault(row['name']['value'], {}).setdefault(type, set()).add(int(row[field]['value']))
    # a TV movie can have both
    found = {name: next((type, types[type]) for type in ('movies', 'series') if type in types) for name, types in ids.items()}
    return {name: (type, *tmdb_ids) for name, (type, tmdb_ids) in found.items() if len(tmdb_ids) == 1}


def find_linked_medias(links):
    """{link: (type, tmdb_id)} of the links whose film is known for sure."""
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
