from django.urls import path, include, re_path
from rest_framework.routers import DefaultRouter

from users.views import UserViewSet, UserHistoryApiView, UserFollowingActivityApiView, UserWatchlistApiView, \
    UserContinueWatchingApiView, UserComingSoonApiView, UserLibraryApiView, UserViewedEpisodesApiView

from users.letterboxd_api import LetterboxdApiView, LetterboxdDifferencesApiView, LetterboxdImportApiView, LetterboxdNotFoundApiView, \
    LetterboxdSuggestionsApiView
from medias.urls import get_media_path
from users.admin_api import AdminDownloadDeleteApiView, AdminDownloadImdbApiView, AdminDownloadsApiView, AdminRequestDeleteApiView, AdminRequestImportApiView, AdminRequestsApiView, \
    AdminRequestUserApiView, AdminSubtitleApiView, AdminSubtitlesApiView, AdminUsersApiView, AdminViewClearApiView, AdminViewWatchedApiView
from users.sessions import CloseSessionsView, PasswordView

router = DefaultRouter()
router.register('users', UserViewSet)

urlpatterns = [
    path('admin-panel/downloads/', AdminDownloadsApiView.as_view(), name='admin-downloads'),
    path('admin-panel/downloads/<path:pk>/imdb/', AdminDownloadImdbApiView.as_view(), name='admin-download-imdb'),
    path('admin-panel/downloads/<path:pk>/subtitles/', AdminSubtitlesApiView.as_view(), name='admin-subtitles'),
    path('admin-panel/downloads/<path:pk>/subtitles/<str:file>/', AdminSubtitleApiView.as_view(), name='admin-subtitle'),
    path('admin-panel/downloads/<path:pk>/', AdminDownloadDeleteApiView.as_view(), name='admin-download-delete'),
    path('admin-panel/views/<int:pk>/', AdminViewClearApiView.as_view(), name='admin-view-clear'),
    path('admin-panel/views/<int:pk>/watched/', AdminViewWatchedApiView.as_view(), name='admin-view-watched'),
    path('admin-panel/requests/', AdminRequestsApiView.as_view(), name='admin-requests'),
    path('admin-panel/requests/<int:pk>/', AdminRequestDeleteApiView.as_view(), name='admin-request-delete'),
    path('admin-panel/requests/<int:pk>/import/', AdminRequestImportApiView.as_view(), name='admin-request-import'),
    path('admin-panel/requests/<int:pk>/user/', AdminRequestUserApiView.as_view(), name='admin-request-user'),
    path('admin-panel/users/', AdminUsersApiView.as_view(), name='admin-users'),
    path('users/letterboxd/', LetterboxdApiView.as_view(), name='letterboxd'),
    path('users/letterboxd/differences/', LetterboxdDifferencesApiView.as_view(), name='letterboxd-differences'),
    path('users/letterboxd/not-found/', LetterboxdNotFoundApiView.as_view(), name='letterboxd-not-found'),
    path('users/letterboxd/suggestions/', LetterboxdSuggestionsApiView.as_view(), name='letterboxd-suggestions'),
    path('users/letterboxd/import/', LetterboxdImportApiView.as_view(), name='letterboxd-import'),
    path('users/me/password/', PasswordView.as_view(), name='password'),
    path('users/me/sessions/', CloseSessionsView.as_view(), name='sessions'),
    path('', include(router.urls)),
    path('users/<int:user_id>/history/', UserHistoryApiView.as_view(), name='user-history'),
    path('users/<int:user_id>/continue-watching/', UserContinueWatchingApiView.as_view(), name='user-continue-watching'),
    path('users/<int:user_id>/coming-soon/', UserComingSoonApiView.as_view(), name='user-coming-soon'),
    path('users/<int:user_id>/watchlist/', UserWatchlistApiView.as_view(), name='user-watchlist'),
    re_path(r'^users/(?P<user_id>\d+)/library/(?P<list>history|watchlist)/$', UserLibraryApiView.as_view(), name='user-library'),
    path('users/<int:user_id>/series/<int:media_id>/episodes/', UserViewedEpisodesApiView.as_view(), name='user-viewed-episodes'),
    get_media_path(UserContinueWatchingApiView, 'continue-watching', name='medias-continue-watching'),
    get_media_path(UserComingSoonApiView, 'upcoming', name='medias-upcoming'),
    get_media_path(UserFollowingActivityApiView, 'friends-activity', name='medias-friends-activity'),
    path('users/following/activity/', UserFollowingActivityApiView.as_view(), name='user-following-activity')
]
