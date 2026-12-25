from datetime import timedelta

from django.core.cache import caches
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from users.authentication import delete_unused_sessions
from users.models import TvLogin, User, UserSession

LOCAL = {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}


@override_settings(CACHES={'default': {**LOCAL, 'LOCATION': 'sessions'}, 'local': {**LOCAL, 'LOCATION': 'sessions-local'}})
class SessionTests(TestCase):
    def setUp(self):
        for cache in ('default', 'local'):
            caches[cache].clear()
        self.user = User.objects.create_user('nino', password='right')

    def call(self, method, path, data=None, tokens=None):
        headers = {'Authorization': f'Bearer {tokens["access"]}'} if tokens else {}
        return getattr(self.client, method)(f'/api/v1/{path}', data or {}, 'application/json', headers=headers)

    def login(self, password='right'):
        return self.call('post', 'auth/login/', {'username': 'nino', 'password': password})

    def me(self, tokens):
        return self.client.get('/api/v1/users/me/', headers={'Authorization': f'Bearer {tokens["access"]}'}).status_code

    def refresh(self, tokens):
        return self.call('post', 'auth/refresh/', {'refresh': tokens['refresh']})

    def change_password(self, tokens, current='right', new='changed'):
        return self.call('post', 'users/me/password/', {'current_password': current, 'new_password': new}, tokens)

    def get_legacy_tokens(self):
        """The ones of the apps signed in before the sessions existed."""
        token = RefreshToken.for_user(self.user)
        return {'access': str(token.access_token), 'refresh': str(token)}

    def test_refresh_keeps_the_session(self):
        tokens = self.login().json()
        renewed = self.refresh(tokens)
        self.assertEqual(renewed.status_code, 200)
        self.assertNotEqual(renewed.json()['refresh'], tokens['refresh'])
        self.assertEqual(self.me(renewed.json()), 200)
        # the answer of the first one was lost: the same token is sent again
        self.assertEqual(self.refresh(tokens).status_code, 200)
        self.assertEqual(UserSession.objects.count(), 1)

    def test_logout_closes_one_session(self):
        phone, tv = self.login().json(), self.login().json()
        stolen = self.refresh(phone).json()
        self.assertEqual(self.call('post', 'auth/logout/', {'refresh': phone['refresh']}).status_code, 204)
        for tokens in (phone, stolen):
            self.assertEqual(self.me(tokens), 401)
            response = self.refresh(tokens)
            self.assertEqual((response.status_code, response.json()['code']), (401, 'token_not_valid'))
        self.assertEqual(self.me(tv), 200)

    def test_logout_without_a_session(self):
        for data in ({}, {'refresh': 'x'}, {'refresh': 5}, [], {'refresh': self.get_legacy_tokens()['refresh']}):
            self.assertEqual(self.call('post', 'auth/logout/', data).status_code, 204)

    def test_password_change(self):
        phone, tv, legacy = self.login().json(), self.login().json(), self.get_legacy_tokens()
        TvLogin.objects.create(code='AAAAAAAA', user=self.user)
        response = self.change_password(phone)
        self.assertEqual(response.status_code, 200)
        for tokens in (phone, tv, legacy):
            self.assertEqual((self.me(tokens), self.refresh(tokens).status_code), (401, 401))
        self.assertEqual(self.call('get', 'auth/tv/AAAAAAAA/').json()['status'], 'expired')
        # the device that changed it stays signed in
        self.assertEqual((self.me(response.json()), self.refresh(response.json()).status_code), (200, 200))
        self.assertEqual((self.login().status_code, self.login('changed').status_code), (401, 200))

    def test_password_refused(self):
        tokens = self.login().json()
        self.assertEqual(self.change_password(None).status_code, 401)
        self.assertEqual(list(self.change_password(tokens, new='ab').json()), ['new_password'])
        self.assertEqual(list(self.change_password(tokens, new='right').json()), ['new_password'])
        self.assertEqual(list(self.change_password(tokens, current='wrong').json()), ['current_password'])
        for _ in range(4):
            self.change_password(tokens, current='wrong')
        self.assertEqual(self.change_password(tokens).status_code, 429)
        self.assertEqual(self.me(tokens), 200)

    def test_close_every_session(self):
        phone, tv = self.login().json(), self.login().json()
        response = self.call('delete', 'users/me/sessions/', tokens=phone)
        self.assertEqual((self.me(phone), self.me(tv), self.me(response.json())), (401, 401, 200))

    def test_tokens_given_before_the_sessions(self):
        tokens = self.get_legacy_tokens()
        self.assertEqual(self.me(tokens), 200)
        renewed = self.refresh(tokens).json()
        self.assertEqual(self.me(renewed), 200)
        self.assertEqual(self.user.sessions.count(), 1)

    def test_every_sign_in_opens_a_session(self):
        register = self.call('post', 'users/', {'username': 'new', 'password': 'abc'}).json()
        TvLogin.objects.create(code='BBBBBBBB', user=self.user)
        tv = self.call('get', 'auth/tv/BBBBBBBB/').json()
        self.assertEqual((self.me(register), self.me(tv), UserSession.objects.count()), (200, 200, 2))

    def test_deactivated_or_deleted_user(self):
        tokens = self.login().json()
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.refresh(tokens).status_code, 401)
        self.user.delete()
        self.assertEqual(self.refresh(tokens).status_code, 401)

    def test_unused_sessions_are_deleted(self):
        self.login()
        self.login()
        UserSession.objects.filter(id=UserSession.objects.first().id).update(used_at=timezone.now() - timedelta(days=32))
        delete_unused_sessions()
        self.assertEqual(UserSession.objects.count(), 1)
