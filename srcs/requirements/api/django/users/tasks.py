import logging

from celery import shared_task
from django.db import DataError
from django.utils import timezone
from rest_framework.exceptions import APIException

from users.authentication import delete_unused_sessions
from users.letterboxd import correct_watched, find_exact_matches, finish_import, get_film_key, import_film, sync_feed
from users.models import LetterboxdAccount

logger = logging.getLogger(__name__)

# read together, but not all at once: the progress would be stuck during minutes
LINKS_READ = 100


@shared_task
def delete_old_sessions():
    delete_unused_sessions()


@shared_task
def sync_letterboxd_accounts():
    for account in LetterboxdAccount.objects.filter(user__is_active=True).select_related('user'):
        try:
            sync_feed(account)
        except APIException as exc:
            logger.warning('Letterboxd of %s not synced: %s', account.user, exc)


@shared_task
def sync_letterboxd_account(account_id, language):
    account = LetterboxdAccount.objects.select_related('user').filter(id=account_id).first()
    if account:
        sync_feed(account, language)


@shared_task
def import_letterboxd_export(account_id, films, language, files=()):
    accounts = LetterboxdAccount.objects.filter(id=account_id)
    account = accounts.select_related('user').first()
    if account is None:
        return
    not_found, watchlist, watched = [], {}, set()
    try:
        for done, film in enumerate(films, 1):
            if done % LINKS_READ == 1:
                exact_matches = find_exact_matches(films[done - 1:done - 1 + LINKS_READ])
            try:
                media = import_film(account, film, language, exact_matches.get(film.get('link')))
                if media and film['watchlist']:
                    watchlist[media.id] = film['watchlist']
                if media and (film['logs'] or film['watched']):
                    watched.add(media.id)
            except (APIException, DataError) as exc:
                logger.warning('Letterboxd film not imported: %s: %s', get_film_key(film), exc)
                not_found.append(film)
            # updated_at tells that the import is still running. Disconnected meanwhile: nothing more to import
            if not accounts.update(done=done, updated_at=timezone.now()):
                return
        if {'diary', 'watched', 'watchlist'} <= set(files):
            correct_watched(account, {id: day for id, day in watchlist.items() if id not in watched})
        finish_import(account, files, watchlist)
    except Exception:
        accounts.update(status=LetterboxdAccount.ERROR, not_found=not_found)
        raise
    accounts.update(status=LetterboxdAccount.IDLE, not_found=not_found, imported_at=timezone.now())
