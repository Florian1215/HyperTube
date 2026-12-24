from datetime import date
from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from users.letterboxd import get_differences, get_media, noon, parse_export
from users.models import LetterboxdAccount, LetterboxdMatch, User, UserHistory, UserWatchlist
from users.tasks import import_letterboxd_export

USERNAME = 'letterboxd_test'
# only for a local database: the command is refused without DEBUG
PASSWORD = 'letterboxd-local-2026'
# a hyphen is refused by Letterboxd: the feed of a real member can never be imported
LETTERBOXD_USERNAME = 'hypertube-test'
EXPORT_DIR = Path(__file__).resolve().parents[2] / 'fixtures' / 'letterboxd'

# watched on HyperTube: (tmdb_id, date, or None when it's unknown)
VIEWS = (
    (348, date(2026, 11, 1)),  # Alien, logged the day after on Letterboxd: the same view
    (550, date(2026, 12, 12)),  # Fight Club, only its first view is logged
    (157336, date(2026, 12, 20)),  # Interstellar
    (129, date(2026, 10, 5)),  # Spirited Away
    (244786, None),  # Whiplash
)
WATCHLIST = ((438631, date(2026, 12, 1)), (670, date(2026, 9, 18)))  # Dune, Oldboy


def read_export():
    files = [SimpleUploadedFile(path.name, path.read_bytes()) for path in sorted(EXPORT_DIR.glob('*.csv'))]
    return parse_export(files)


class Command(BaseCommand):
    help = f'Creates the user {USERNAME}, whose Letterboxd and HyperTube accounts are different, or resets it. Local only.'

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('Only for a local database: DEBUG is off.')
        # before the transaction: it can be long
        medias = {tmdb_id: get_media('movies', tmdb_id, 'fr') for tmdb_id, _ in VIEWS + WATCHLIST}
        films, files = read_export()
        with transaction.atomic():
            user, _ = User.objects.get_or_create(username=USERNAME, defaults={'history_visibility': User.HISTORY_PRIVATE})
            user.set_password(PASSWORD)
            user.save()
            UserHistory.objects.filter(user=user).delete()
            UserWatchlist.objects.filter(user=user).delete()
            LetterboxdAccount.objects.filter(user=user).delete()
            # its titles must not be found by the next import
            LetterboxdMatch.objects.filter(user=user).delete()
            for tmdb_id, day in VIEWS:
                view = UserHistory.objects.create(user=user, media=medias[tmdb_id], complete=True, pourcent=100, watched_at=day and noon(day))
                UserHistory.objects.filter(id=view.id).update(updated_at=noon(day or date(2026, 8, 1)))
            for tmdb_id, day in WATCHLIST:
                item = UserWatchlist.objects.create(user=user, media=medias[tmdb_id])
                UserWatchlist.objects.filter(id=item.id).update(created_at=noon(day))
            account = LetterboxdAccount.objects.create(user=user, username=LETTERBOXD_USERNAME, status=LetterboxdAccount.IMPORTING,
                                                       total=len(films))
        import_letterboxd_export(account.id, films, 'fr', files)
        account.refresh_from_db()
        to_log, to_watchlist = get_differences(account)
        self.stdout.write(f'{USERNAME}: {len(account.not_found)} titles not found, {len(to_log)} films to log, {len(to_watchlist)} to add to the watchlist')
