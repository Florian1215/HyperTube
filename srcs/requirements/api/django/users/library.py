import re
import unicodedata

from django.db.models import BooleanField, CharField, Count, Exists, ExpressionWrapper, F, Func, IntegerField, Max, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce, Collate

from medias.models import Media, MediaLanguage
from users.models import LETTERBOXD_OPINIONS, UserHistory, UserLike, UserRating

# the date that puts a media at the top of each list
LIST_DATES = {'history': Coalesce('history__watched_at', 'history__updated_at'), 'watchlist': F('watchlist__created_at')}
SORTS = {'title': 'sort_title', 'year': 'release_date', 'grade': 'rating'}
# the stars given by the viewer, or by the user of the list
STARS_SORTS = {'user_rating': 'viewer_half_stars', 'owner_rating': 'owner_half_stars'}


class WithoutAccents(Func):
    """The letters without their accents: 'amelie' finds 'Amélie'."""
    template = "regexp_replace(normalize(%(expressions)s, NFD), '[\u0300-\u036f]', '', 'g')"
    output_field = CharField()


def remove_accents(text):
    return ''.join(c for c in unicodedata.normalize('NFD', text) if not unicodedata.combining(c))


def get_library(user_id, list_name):
    return Media.objects.filter(**{f'{list_name}__user': user_id}).annotate(listed_at=Max(LIST_DATES[list_name]))


def watched_by(viewer):
    """Condition on the medias entirely watched: a series needs all its episodes, without the specials."""
    if not viewer.is_authenticated:
        return Value(False)
    views = UserHistory.objects.filter(user=viewer, media=OuterRef('pk'), complete=True)
    episodes = views.filter(episode__season__season_number__gte=1).order_by().values('media').annotate(
        count=Count('episode', distinct=True)).values('count')
    return ExpressionWrapper(Q(Exists(views), type='movies') | Q(type='series', number_of_episodes__gt=0, number_of_episodes__lte=Coalesce(Subquery(episodes), 0)),
                             output_field=BooleanField())


def rated_by(user_id):
    """The half stars given to the media, None without a rating."""
    if user_id is None:
        return Value(None, output_field=IntegerField())
    return Subquery(UserRating.objects.filter(user=user_id, media=OuterRef('pk'), **LETTERBOXD_OPINIONS).values('half_stars'), output_field=IntegerField())


def filter_type(queryset, params):
    if params.get('type') in ('movies', 'series'):
        return queryset.filter(type=params['type'])
    return queryset


def get_options(queryset, params, viewer, user_id):
    """What the medias can be filtered by, and whose ratings can be displayed, whatever the other filters."""
    medias = filter_type(queryset, params)
    values = list(medias.values_list('year', 'original_language'))
    views = UserHistory.objects.filter(user=user_id, complete=True, watched_at__isnull=False, media__in=medias.values('pk'))
    ratings = UserRating.objects.filter(media__in=medias.values('pk'), **LETTERBOXD_OPINIONS)
    return {
        'years': sorted({year for year, _ in values if year}, reverse=True),
        'languages': sorted({language for _, language in values if language}),
        'viewed_years': [date.year for date in views.dates('watched_at', 'year', order='DESC')],
        'has_user_ratings': viewer.is_authenticated and ratings.filter(user=viewer).exists(),
        'has_owner_ratings': ratings.filter(user=user_id).exists(),
    }


def filter_library(queryset, params, lang, viewer, user_id):
    """params: search, type, genres (ids separated by commas, the medias have all of them), year (2024, or 2020s for the decade),
    rating (the lowest one, out of 10), user_rating (the stars given by the viewer, from 0.5 to 5, or none), language (the original one), viewed (the year of a view of the user of the list),
    liked (1: only the ones liked by the user of the list), sort (the date in the list by default) and order (asc or desc)"""
    title = MediaLanguage.objects.filter(media=OuterRef('pk'), lang=lang).values('title')[:1]
    queryset = queryset.annotate(lang_title=Coalesce(Subquery(title), 'original_title'))

    queryset = filter_type(queryset, params).annotate(viewer_watched=watched_by(viewer), viewer_half_stars=rated_by(viewer.id),
                                                     owner_half_stars=rated_by(user_id))
    year = params.get('year', '')
    if re.fullmatch(r'[0-9]{4}', year):
        queryset = queryset.filter(year=year)
    elif re.fullmatch(r'[0-9]{3}0s', year):
        queryset = queryset.filter(year__startswith=year[:3])
    if re.fullmatch(r'[0-9]{1,2}', params.get('rating', '')):
        queryset = queryset.filter(rating__gte=int(params['rating']))
    user_rating = params.get('user_rating', '')
    if user_rating == 'none':
        queryset = queryset.filter(viewer_half_stars__isnull=True)
    elif re.fullmatch(r'[0-5](\.[05])?', user_rating):
        queryset = queryset.filter(viewer_half_stars=int(float(user_rating) * 2))
    if re.fullmatch(r'[a-z]{2}', params.get('language', '')):
        queryset = queryset.filter(original_language=params['language'])
    if re.fullmatch(r'[1-9][0-9]{3}', params.get('viewed', '')):
        queryset = queryset.filter(Exists(UserHistory.objects.filter(user=user_id, media=OuterRef('pk'), complete=True,
                                                                     watched_at__year=int(params['viewed']))))
    if params.get('liked') == '1':
        queryset = queryset.filter(Exists(UserLike.objects.filter(user=user_id, media=OuterRef('pk'), **LETTERBOXD_OPINIONS)))
    search = remove_accents(params.get('search', '').replace('\x00', '').strip())
    if search:
        queryset = queryset.annotate(search_title=WithoutAccents('lang_title'), search_original=WithoutAccents('original_title')).filter(
            Q(search_title__icontains=search) | Q(search_original__icontains=search))
    for genre in params.get('genres', '').split(','):
        if genre.isdecimal():
            queryset = queryset.filter(pk__in=Media.objects.filter(genres__genre_id=genre).values('pk'))

    order = ['listed_at', 'id'] if params.get('order') == 'asc' and params.get('sort') not in (*SORTS, *STARS_SORTS) else ['-listed_at', '-id']
    if params.get('sort') in SORTS:
        # the database sorts the accents and the lower case after Z
        queryset = queryset.annotate(sort_title=Collate('lang_title', 'und-x-icu'))
        order.insert(0, ('-' if params.get('order') == 'desc' else '') + SORTS[params['sort']])
    elif params.get('sort') in STARS_SORTS:
        # the medias without a rating are always at the end
        stars = F(STARS_SORTS[params['sort']])
        order.insert(0, stars.desc(nulls_last=True) if params.get('order') == 'desc' else stars.asc(nulls_last=True))
    return queryset.order_by(*order).prefetch_related('genres')
