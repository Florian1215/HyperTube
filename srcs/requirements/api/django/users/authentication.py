"""The sessions of the website and of the apps. A refresh token is renewed for ever: it only stops when its session is closed.

Every token holds the id of its session (sid), kept when it's refreshed. An old refresh token still works while its session
is open: its answer can be lost (network cut, another tab, API restarting), and the user must not be signed out for that.
Closing the session refuses all its tokens at once, the stolen ones too."""
from datetime import timedelta

from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from config.errors import SESSION_CLOSED
from users.models import UserSession

SESSION_CLAIM = 'sid'


def open_session(user):
    """The refresh token of a new session."""
    token = RefreshToken.for_user(user)
    token[SESSION_CLAIM] = str(UserSession.objects.create(user=user).id)
    return token


def get_tokens(refresh):
    return {'access': str(refresh.access_token), 'refresh': str(refresh)}


def is_session_open(token, user):
    session_id = token.get(SESSION_CLAIM)
    if session_id is None:
        # given before the sessions existed: they are all refused once the user closes their sessions
        return user.sessions_closed_at is None
    return UserSession.objects.filter(id=session_id, user=user).exists()


def close_sessions(user):
    """Signs the user out everywhere."""
    user.sessions.all().delete()
    # a TV approved a few seconds ago, that doesn't have its tokens yet
    user.tv_logins.all().delete()
    user.sessions_closed_at = timezone.now()
    user.save(update_fields=['sessions_closed_at'])


class SessionAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if not is_session_open(validated_token, user):
            # the clients then try to refresh the token, and sign out when it's refused too
            raise InvalidToken(SESSION_CLOSED)
        return user


def delete_unused_sessions():
    """Their last refresh token has expired."""
    UserSession.objects.filter(used_at__lt=timezone.now() - api_settings.REFRESH_TOKEN_LIFETIME - timedelta(days=1)).delete()
