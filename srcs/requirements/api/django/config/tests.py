from unittest.mock import patch

import requests
from django.test import TestCase, override_settings


@override_settings(NTFY_TOPIC='', HEALTH_TOKEN='token')
class HealthTests(TestCase):
    def test_backend(self):
        with patch('config.health.check_redis'):
            self.assertEqual(self.client.get('/api/v1/health/').status_code, 200)
        with patch('config.health.check_redis', side_effect=OSError):
            response = self.client.get('/api/v1/health/')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'database': None, 'redis': 'unexpected response'})

    @patch('config.health.C411Client.ping')
    @patch('config.health.TMDBService.ping')
    @patch('config.health.check_transcode', side_effect=requests.ConnectionError)
    def test_services(self, transcode, tmdb, c411):
        refused = requests.Response()
        refused.status_code = 401
        c411.side_effect = requests.HTTPError('https://c411.org/?apikey=secret', response=refused)
        with patch('config.health.get_free_space', return_value=20 * 1024 ** 3):
            response = self.client.get('/api/v1/health/services/', headers={'X-Health-Token': 'token'})
        self.assertEqual(response.json(), {'transcode': 'unreachable', 'c411': 'HTTP 401', 'tmdb': None, 'free_gb': 20.0})

    def test_services_need_the_token(self):
        for headers in ({}, {'X-Health-Token': 'wrong'}):
            self.assertEqual(self.client.get('/api/v1/health/services/', headers=headers).status_code, 404)
        with override_settings(HEALTH_TOKEN=''):
            self.assertEqual(self.client.get('/api/v1/health/services/', headers={'X-Health-Token': ''}).status_code, 404)
