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
    token = RefreshToken.for_user(user)
    token[SESSION_CLAIM] = str(UserSession.objects.create(user=user).id)
    return token


def get_tokens(refresh):
    return {'access': str(refresh.access_token), 'refresh': str(refresh)}


def is_session_open(token, user):
    session_id = token.get(SESSION_CLAIM)
    if session_id is None:
        return user.sessions_closed_at is None
    return UserSession.objects.filter(id=session_id, user=user).exists()


def close_sessions(user):
    user.sessions.all().delete()
    user.tv_logins.all().delete()
    user.sessions_closed_at = timezone.now()
    user.save(update_fields=['sessions_closed_at'])


class SessionAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if not is_session_open(validated_token, user):
            raise InvalidToken(SESSION_CLOSED)
        return user


def delete_unused_sessions():
    UserSession.objects.filter(used_at__lt=timezone.now() - api_settings.REFRESH_TOKEN_LIFETIME - timedelta(days=1)).delete()
