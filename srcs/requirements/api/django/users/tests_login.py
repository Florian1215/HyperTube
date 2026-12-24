from unittest.mock import patch

from django.core.cache import caches
from django.test import TestCase, override_settings
from redis.exceptions import RedisError

from users.models import User

LOCAL = {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}


@override_settings(NTFY_TOPIC='', CACHES={'default': {**LOCAL, 'LOCATION': 'login'}, 'local': {**LOCAL, 'LOCATION': 'login-local'}})
class LoginTests(TestCase):
    def setUp(self):
        for cache in ('default', 'local'):
            caches[cache].clear()
        self.user = User.objects.create_superuser('Nino', password='right')

    def login(self, username='nino', password='wrong', ip='1.1.1.1'):
        return self.client.post('/api/v1/auth/login/', {'username': username, 'password': password}, 'application/json',
                                headers={'X-Forwarded-For': ip})

    def register(self, password):
        return self.client.post('/api/v1/users/', {'username': f'user_{len(password)}', 'password': password}, 'application/json')

    def test_password_length(self):
        response = self.register('ab')
        self.assertEqual((response.status_code, list(response.data)), (400, ['password']))
        self.assertEqual(self.register('abc').status_code, 201)

    def test_blocked_after_too_many_failures(self):
        self.assertEqual([self.login().status_code for _ in range(5)], [401] * 5)
        # even with the right password, and whatever the case
        response = self.login('NINO', 'right')
        self.assertEqual(response.status_code, 429)
        self.assertTrue(0 < int(response['Retry-After']) <= 900)
        # a stranger doesn't block the account for everyone, nor by lying about their address
        self.assertEqual(self.login(password='right', ip='2.2.2.2').status_code, 200)
        self.assertEqual(self.login(password='right', ip='3.3.3.3, 1.1.1.1').status_code, 429)

    def test_success_forgets_the_failures(self):
        for _ in range(3):
            self.assertEqual([self.login().status_code for _ in range(4)], [401] * 4)
            self.assertEqual(self.login(password='right').status_code, 200)

    def test_one_password_on_many_accounts(self):
        self.assertEqual({self.login(f'user{i}').status_code for i in range(20)}, {401})
        self.assertEqual(self.login('another').status_code, 429)

    def test_ipv6_network(self):
        for i in range(5):
            self.login(ip=f'2001:db8:0:1::{i}')
        self.assertEqual(self.login(ip='2001:db8:0:1::ffff').status_code, 429)
        self.assertEqual(self.login(ip='2001:db8:0:2::1').status_code, 401)

    def test_redis_down(self):
        with patch.object(caches['default'], 'add', side_effect=RedisError), patch.object(caches['default'], 'delete_many', side_effect=RedisError):
            self.assertEqual(self.login(password='right').status_code, 200)
            self.assertEqual([self.login().status_code for _ in range(6)], [401] * 5 + [429])

    def test_admin_login(self):
        def login(password):
            return self.client.post('/admin/login/', {'username': 'nino', 'password': password}, headers={'X-Forwarded-For': '1.1.1.1'})

        self.assertEqual(login('right').status_code, 302)
        self.client.logout()
        for _ in range(5):
            self.assertNotContains(login('wrong'), 'Too many')
        self.assertContains(login('right'), 'Too many failed sign in attempts')
        self.assertEqual(self.login(password='right').status_code, 429)
