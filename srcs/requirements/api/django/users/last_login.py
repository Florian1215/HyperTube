"""last_login is only set by the Django admin login: every way to sign in to the website sets it too."""
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import AccessToken
from rest_framework_simplejwt.views import TokenRefreshView

from users.sessions import SessionRefreshSerializer


def set_last_login(user_id):
    get_user_model().objects.filter(pk=user_id).update(last_login=timezone.now())


class LastLoginTokenRefreshView(TokenRefreshView):
    serializer_class = SessionRefreshSerializer

    """A session stays open 30 days with its refresh token: each refresh counts as a login,
    otherwise a user who never signs out would stay 'never logged in'."""
    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        if response.status_code == 200 and 'access' in response.data:
            set_last_login(AccessToken(response.data['access'])[api_settings.USER_ID_CLAIM])
        return response
