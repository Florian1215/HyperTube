from datetime import timedelta

from django.db.models import BooleanField, Count, Exists, ExpressionWrapper, Max, OuterRef, Q, Subquery, Value
from django.utils import timezone
from django.utils.translation import get_language_from_request
from rest_framework import viewsets, generics
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from comments.models import Comment
from config.errors import CANNOT_BLOCK_YOURSELF, CANNOT_FOLLOW_BLOCKED, CANNOT_FOLLOW_YOURSELF
from medias.context import LangHistoryContext
from medias.models import Media
from medias.serializers import MediaActivitySerializer, MediaComingSoonSerializer, MediaContinueWatchingSerializer, MediaHistorySerializer, \
    MediaLibrarySerializer, SmallMediaSerializer
from users.library import filter_library, get_library, get_options
from users.models import LETTERBOXD_OPINIONS, LetterboxdAccount, User, UserBlock, UserFollow, UserHistory, UserLike, UserRating
from users.permissions import IsUserOwner
from users.visibility import blocked_viewer, can_see_history, history_visible
from users.pictures import delete_profile_picture, save_profile_picture
from users.watching import get_coming_soon, get_continue_watching
from users.serializers import UserSerializer, RegisterSerializer, UserMeSerializer, UserProfileSerializer, \
    UserSettingsSerializer


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.order_by('username')
    serializer_class = UserSerializer
    lookup_field = 'id'
    search_fields = ['username']

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        if self.action == 'list' and self.request.user.is_authenticated:
            queryset = queryset.exclude(id=self.request.user.id)
            if not self.request.query_params.get('search', '').strip():
                new_q = queryset.filter(is_following=True)
                if new_q.exists():
                    return new_q
        return queryset

    def get_queryset(self, hide_blockers=True):
        user = self.request.user
        queryset = super().get_queryset().annotate(
            following_count=Count('following', distinct=True), followers_count=Count('followers', distinct=True),
            can_see_history=ExpressionWrapper(history_visible(user), output_field=BooleanField()))
        if not user.is_authenticated:
            return queryset.annotate(is_following=Value(False), is_blocked=Value(False))
        if hide_blockers:
            # the users who blocked the viewer don't exist for them: no profile, no search result
            queryset = queryset.exclude(blocked_viewer(user))
        return queryset.annotate(
            is_following=Exists(UserFollow.objects.filter(follower=user, followed=OuterRef('pk'))),
            is_blocked=Exists(UserBlock.objects.filter(blocker=user, blocked=OuterRef('pk'))),
        )

    def get_serializer_class(self):
        if self.action == 'create':
            return RegisterSerializer
        elif self.action in ['me', 'profile_picture']:
            return UserMeSerializer
        elif self.action in ['list', 'retrieve', 'follow', 'following', 'followers', 'block', 'blocked']:
            return UserProfileSerializer
        elif self.action in ['update', 'partial_update']:
            return UserSettingsSerializer
        return UserSerializer

    def get_permissions(self):
        if self.action in ['me', 'update', 'partial_update', 'destroy', 'profile_picture']:
            return [IsAuthenticated(), IsUserOwner()]
        elif self.action in ['follow', 'block', 'blocked']:
            return [IsAuthenticated()]
        return []

    @action(detail=False, methods=['get'], url_path='me')
    def me(self, request):
        serializer = self.get_serializer(request.user)
        return Response(serializer.data)

    def perform_destroy(self, instance):
        delete_profile_picture(instance)
        super().perform_destroy(instance)

    @action(detail=True, methods=['post', 'delete'], url_path='profile-picture',
            parser_classes=[MultiPartParser, FormParser, JSONParser])
    def profile_picture(self, request, id=None):
        user = self.get_object()
        if request.method == 'POST':
            save_profile_picture(user, request.FILES.get('file'))
        else:
            delete_profile_picture(user)
            user.profile_picture = None
            user.save(update_fields=['profile_picture'])
        return Response(self.get_serializer(user).data)

    @action(detail=True, methods=['post', 'delete'], url_path='follow')
    def follow(self, request, id=None):
        user = self.get_object()
        if user == request.user:
            raise ValidationError({'detail': CANNOT_FOLLOW_YOURSELF})
        if request.method == 'POST':
            if user.is_blocked:
                raise ValidationError({'detail': CANNOT_FOLLOW_BLOCKED})
            UserFollow.objects.get_or_create(follower=request.user, followed=user)
        else:
            UserFollow.objects.filter(follower=request.user, followed=user).delete()
        return Response(self.get_serializer(self.get_object()).data)

    def list_follows(self, filters):
        user = self.get_object()
        # the users followed by / following this user, the most recent first
        queryset = self.get_queryset().filter(**{filters: user}).order_by(f'-{filters.split("__")[0]}__created_at')
        page = self.paginate_queryset(queryset)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    @action(detail=True, methods=['get'], url_path='following')
    def following(self, request, id=None):
        return self.list_follows('followers__follower')

    @action(detail=True, methods=['get'], url_path='followers')
    def followers(self, request, id=None):
        return self.list_follows('following__followed')

    def get_any_user(self):
        """A user even if they blocked the viewer back: blocking and unblocking must always work."""
        queryset = self.get_queryset(hide_blockers=False)
        obj = generics.get_object_or_404(queryset, id=self.kwargs['id'])
        self.check_object_permissions(self.request, obj)
        return obj

    @action(detail=True, methods=['post', 'delete'], url_path='block')
    def block(self, request, id=None):
        user = self.get_any_user()
        if user == request.user:
            raise ValidationError({'detail': CANNOT_BLOCK_YOURSELF})
        if request.method == 'POST':
            UserBlock.objects.get_or_create(blocker=request.user, blocked=user)
            # neither of them follows the other anymore
            UserFollow.objects.filter(follower=user, followed=request.user).delete()
            UserFollow.objects.filter(follower=request.user, followed=user).delete()
        else:
            UserBlock.objects.filter(blocker=request.user, blocked=user).delete()
        return Response(self.get_serializer(self.get_any_user()).data)

    @action(detail=False, methods=['get'], url_path='blocked')
    def blocked(self, request):
        queryset = self.get_queryset(hide_blockers=False).filter(blocked_by__blocker=request.user).order_by('-blocked_by__created_at')
        page = self.paginate_queryset(queryset)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)


class UserHistoryApiView(LangHistoryContext, generics.ListAPIView):
    queryset = UserHistory.objects.all()
    serializer_class = MediaHistorySerializer

    def is_series(self):
        return self.request.query_params.get('type') == 'series'

    def get_serializer_class(self):
        if self.is_series():
            return SmallMediaSerializer
        return super().get_serializer_class()

    def filter_queryset(self, queryset):
        if not can_see_history(self.request.user, self.kwargs['user_id']):
            return Media.objects.none() if self.is_series() else queryset.none()
        if self.is_series():
            return Media.objects.filter(type='series', history__user=self.kwargs['user_id']).annotate(
                last_watch=Max('history__updated_at')
            ).order_by('-last_watch')
        queryset = queryset.filter(user=self.kwargs['user_id'])
        media_type = self.request.query_params.get('type')
        if media_type == 'movies':
            queryset = queryset.filter(media__type=media_type)
        return queryset.order_by('-updated_at')


class UserMediasApiView(LangHistoryContext, generics.ListAPIView):
    get_medias = None

    def get_queryset(self):
        user_id = self.kwargs.get('user_id') or self.request.user.id
        if user_id is None or not can_see_history(self.request.user, user_id):
            return []
        medias = type(self).get_medias(self.request, user_id)
        media_type = self.kwargs.get('type')
        if media_type:
            medias = [media for media in medias if getattr(media, 'media', media).type == media_type]
        return medias

    def filter_queryset(self, queryset):
        return queryset


class UserContinueWatchingApiView(UserMediasApiView):
    serializer_class = MediaContinueWatchingSerializer
    get_medias = get_continue_watching


class UserComingSoonApiView(UserMediasApiView):
    serializer_class = MediaComingSoonSerializer
    get_medias = get_coming_soon


class UserWatchlistApiView(LangHistoryContext, generics.ListAPIView):
    serializer_class = SmallMediaSerializer

    def get_queryset(self):
        if not can_see_history(self.request.user, self.kwargs['user_id']):
            return Media.objects.none()
        queryset = Media.objects.filter(watchlist__user=self.kwargs['user_id'])
        media_type = self.request.query_params.get('type')
        if media_type in ('movies', 'series'):
            queryset = queryset.filter(type=media_type)
        return queryset.order_by('-watchlist__created_at')


class UserLibraryApiView(LangHistoryContext, generics.ListAPIView):
    """The medias of the history or of the watchlist, each one once, searched, filtered and sorted."""
    serializer_class = MediaLibrarySerializer

    def get_queryset(self):
        library = get_library(self.kwargs['user_id'], self.kwargs['list'])
        return library if can_see_history(self.request.user, self.kwargs['user_id']) else library.none()

    def filter_queryset(self, queryset):
        return filter_library(queryset, self.request.query_params, get_language_from_request(self.request), self.request.user,
                              self.kwargs['user_id'])

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        user_id = self.kwargs['user_id']
        response.data.update(get_options(self.get_queryset(), request.query_params, request.user, user_id))
        # without an account, the user has no like and no rating
        response.data['has_letterboxd'] = can_see_history(request.user, user_id) and LetterboxdAccount.objects.filter(user=user_id).exists()
        return response


class UserFollowingActivityApiView(LangHistoryContext, generics.ListAPIView):
    # whether the friend also commented, liked or rated the media, whenever it was
    queryset = UserHistory.objects.select_related('user', 'media', 'episode').annotate(
        has_comment=Exists(Comment.objects.filter(user=OuterRef('user'), media=OuterRef('media'))),
        has_like=Exists(UserLike.objects.filter(user=OuterRef('user'), media=OuterRef('media'), **LETTERBOXD_OPINIONS)),
        half_stars=Subquery(UserRating.objects.filter(user=OuterRef('user'), media=OuterRef('media'), **LETTERBOXD_OPINIONS).values('half_stars')))
    serializer_class = MediaActivitySerializer
    permission_classes = [IsAuthenticated]

    def filter_queryset(self, queryset):
        viewer = self.request.user
        filters = {'complete': True, 'watched_at__gte': timezone.now() - timedelta(days=7)}
        watchers = Q(Exists(UserFollow.objects.filter(follower=viewer, followed=OuterRef('user'))))
        if viewer.show_own_activity:
            watchers |= Q(user=viewer)
        queryset = queryset.filter(watchers, history_visible(viewer, 'user'), **filters)
        if 'type' in self.kwargs:
            queryset = queryset.filter(media__type=self.kwargs['type'])
        # by id too: the episodes marked as watched together have the same date, their order must not change from one page to the other
        return queryset.order_by('-watched_at', '-id')
