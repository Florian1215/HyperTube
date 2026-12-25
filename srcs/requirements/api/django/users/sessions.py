"""The endpoints that renew and close the sessions (users/authentication.py)."""
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from config.errors import PASSWORD_INVALID, PASSWORD_UNCHANGED, SESSION_CLOSED
from users.authentication import SESSION_CLAIM, close_sessions, get_tokens, is_session_open, open_session
from users.login import LoginAttempt
from users.models import UserSession


class SessionRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        refresh = self.token_class(attrs['refresh'])
        user = get_user_model().objects.filter(**{api_settings.USER_ID_FIELD: refresh.get(api_settings.USER_ID_CLAIM)}).first()
        if not api_settings.USER_AUTHENTICATION_RULE(user):
            raise AuthenticationFailed(self.error_messages['no_active_account'], 'no_active_account')
        if not is_session_open(refresh, user):
            raise TokenError(SESSION_CLOSED)
        if SESSION_CLAIM not in refresh:
            return get_tokens(open_session(user))
        UserSession.objects.filter(id=refresh[SESSION_CLAIM]).update(used_at=timezone.now())
        refresh.set_jti()
        refresh.set_exp()
        refresh.set_iat()
        return get_tokens(refresh)


class LogoutView(APIView):
    """POST auth/logout/: closes the session of a refresh token. An unknown or expired one is already signed out."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        try:
            token = RefreshToken(request.data.get('refresh'))
        except (AttributeError, TokenError):
            token = {}
        if token.get(SESSION_CLAIM):
            UserSession.objects.filter(id=token[SESSION_CLAIM]).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CloseSessionsView(APIView):
    """DELETE users/me/sessions/: signs out every device but this one, that gets the tokens of a new session."""
    permission_classes = [IsAuthenticated]

    def delete(self, request):
        close_sessions(request.user)
        return Response(get_tokens(open_session(request.user)))


class PasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField()
    # the same rule as the registration
    new_password = serializers.CharField(min_length=3)

    def validate(self, attrs):
        user = self.context['request'].user
        # a stolen session must not be used to guess the password
        attempt = LoginAttempt(self.context['request'], user.username)
        if not user.check_password(attrs['current_password']):
            raise serializers.ValidationError({'current_password': [PASSWORD_INVALID]})
        attempt.succeeded()
        if attrs['current_password'] == attrs['new_password']:
            raise serializers.ValidationError({'new_password': [PASSWORD_UNCHANGED]})
        return attrs


class PasswordView(APIView):
    """POST users/me/password/: changes the password, and signs out every device but this one."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = PasswordSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data['new_password'])
        request.user.save(update_fields=['password'])
        close_sessions(request.user)
        return Response(get_tokens(open_session(request.user)))
