from django.conf import settings
from django.contrib import admin
from django.urls import path, include, re_path
from django.views.static import serve

from config.health import HealthApiView, ServicesHealthApiView
from users.last_login import LastLoginTokenRefreshView
from users.login import AdminLoginForm, LoginView
from users.sessions import LogoutView

from users.tv_cast import TvCastView, TvPollView, TvStatusView
from users.tv_login import TvLoginApproveView, TvLoginStartView, TvLoginStatusView

admin.site.login_form = AdminLoginForm

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/health/', HealthApiView.as_view(), name='health'),
    path('api/v1/health/services/', ServicesHealthApiView.as_view(), name='health_services'),
    path('api/v1/auth/login/', LoginView.as_view(), name='token_obtain_pair'),
    path('api/v1/auth/refresh/', LastLoginTokenRefreshView.as_view(), name='token_refresh'),
    path('api/v1/auth/logout/', LogoutView.as_view(), name='logout'),
    path('api/v1/auth/tv/', TvLoginStartView.as_view(), name='tv_login'),
    path('api/v1/auth/tv/<str:code>/', TvLoginStatusView.as_view(), name='tv_login_status'),
    path('api/v1/auth/tv/<str:code>/approve/', TvLoginApproveView.as_view(), name='tv_login_approve'),
    path('api/v1/tv/', TvStatusView.as_view(), name='tv_status'),
    path('api/v1/tv/cast/', TvCastView.as_view(), name='tv_cast'),
    path('api/v1/tv/poll/', TvPollView.as_view(), name='tv_poll'),
    path('api/v1/', include('medias.urls')),
    path('api/v1/', include('series.urls')),
    path('api/v1/', include('comments.urls')),
    path('api/v1/', include('users.urls')),
    path('api/v1/', include('people.urls')),
    path('api/v1/', include('torrents.urls')),
    path('api/v1/', include('updates.urls')),
    re_path(r'^api/v1/media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}, name='media')
]
