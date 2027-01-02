"""GET /api/health/google/: does Google still accept our sign-in client (the uptime monitor reads it)."""
import os
from unittest import mock

import requests
from django.test import SimpleTestCase
from django.urls import reverse

from backend import health


class GoogleHealthTests(SimpleTestCase):
    def setUp(self):
        health._google_check = None
        env = mock.patch.dict(os.environ, {"CLIENT_ID": "id", "CLIENT_SECRET": "top-secret"})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(setattr, health, "_google_check", None)

    def ask(self, **post):
        with mock.patch("requests.post", **post) as sent:
            return self.client.get(reverse("health-google")), sent

    def answer(self, body):
        return {"return_value": mock.Mock(json=lambda: body)}

    def test_client_accepted(self):
        res, _ = self.ask(**self.answer({"error": "invalid_grant"}))
        self.assertEqual((res.status_code, res.json()), (200, {"ok": True, "problem": None}))
        self.assertEqual(res["Cache-Control"], "no-store")

    def test_client_refused(self):
        res, _ = self.ask(**self.answer({"error": "invalid_client"}))
        self.assertEqual((res.status_code, res.json()["problem"]), (503, "invalid_client"))
        self.assertNotIn("top-secret", res.content.decode())

    def test_google_unreachable(self):
        res, _ = self.ask(side_effect=requests.ConnectionError())
        self.assertEqual((res.status_code, res.json()["problem"]), (503, "google unreachable"))

    def test_not_configured(self):
        with mock.patch.dict(os.environ, {"CLIENT_SECRET": ""}):
            res, sent = self.ask()
        self.assertEqual((res.status_code, res.json()["problem"]), (503, "not configured"))
        sent.assert_not_called()

    def test_google_is_asked_once_a_minute(self):
        self.ask(**self.answer({"error": "invalid_grant"}))
        _, sent = self.ask(**self.answer({"error": "invalid_client"}))
        sent.assert_not_called()
