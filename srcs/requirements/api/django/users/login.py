"""The sign in with a password, on the website and on the Django admin: blocked for a while after too many failures."""
from math import ceil

from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError
from rest_framework.exceptions import Throttled
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.views import TokenObtainPairView

from config.errors import TOO_MANY_LOGINS
from config.limits import Limit, get_visitor
from users.authentication import open_session

LOGIN_BLOCK = 15 * 60
# by visitor and account: a stranger can't block the account of someone else
ACCOUNT_LIMIT = Limit('login', 5, LOGIN_BLOCK)
# by visitor: the same password tried on many accounts
VISITOR_LIMIT = Limit('login-visitor', 20, LOGIN_BLOCK)


class LoginAttempt:
    """Counted before the password is checked, so simultaneous attempts are all counted, then forgotten when it's right."""
    def __init__(self, request, username):
        self.visitor = get_visitor(request)
        # the login ignores the case
        self.account = f'{self.visitor}:{username.strip().lower()}'
        slot, wait = ACCOUNT_LIMIT.take(self.account)
        if slot is not None:
            self.visitor_slot, wait = VISITOR_LIMIT.take(self.visitor)
        if wait:
            raise Throttled(wait, TOO_MANY_LOGINS)

    def succeeded(self):
        ACCOUNT_LIMIT.reset(self.account)
        VISITOR_LIMIT.release(self.visitor_slot)


class LoginSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        return open_session(user)

    def validate(self, attrs):
        attempt = LoginAttempt(self.context['request'], attrs[self.username_field])
        data = super().validate(attrs)
        attempt.succeeded()
        return data


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer


class AdminLoginForm(AdminAuthenticationForm):
    def clean(self):
        username = self.cleaned_data.get('username')
        if not username or not self.cleaned_data.get('password'):
            return super().clean()
        try:
            attempt = LoginAttempt(self.request, username)
        except Throttled as exc:
            raise ValidationError(f'{TOO_MANY_LOGINS} ({ceil(exc.wait / 60)} min)') from exc
        data = super().clean()
        attempt.succeeded()
        return data
