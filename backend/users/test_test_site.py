import os
import subprocess
import sys
from io import StringIO
from unittest import mock

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings

from trivia.models import GameSession

User = get_user_model()


class SeedTestSiteTests(TestCase):
    def seed(self, password="Test-pass-123"):
        with mock.patch.dict(os.environ, {"TEST_PLAYER_PASSWORD": password} if password else {}):
            if not password:
                os.environ.pop("TEST_PLAYER_PASSWORD", None)
            call_command("seed_test_site", stdout=StringIO())

    def test_does_nothing_outside_the_test_site(self):
        self.seed()
        self.assertEqual(User.objects.count(), 0)

    @override_settings(TEST_SITE=True)
    def test_creates_players_once(self):
        self.seed()
        users, games = User.objects.count(), GameSession.objects.count()
        self.assertGreater(users, 3)
        self.seed()
        self.assertEqual((User.objects.count(), GameSession.objects.count()), (users, games))
        two = User.objects.get(username="TestPlayerTwo")
        self.assertEqual((two.points, two.active_days), (120, 3))
        self.assertTrue(two.check_password("Test-pass-123"))

    @override_settings(TEST_SITE=True)
    def test_takes_out_what_the_checks_left_and_nothing_else(self):
        self.seed()
        one, two = (User.objects.get(username=n) for n in ("TestPlayerOne", "TestPlayerTwo"))
        for user in (one, two):
            GameSession.objects.create(user=user, game="series-winner", score=90, awarded=90)
        User.objects.filter(pk=one.pk).update(points=90)
        User.objects.create(username="SignupCheckab12", email="signupcheckab12@swishquest.test")
        User.objects.create(username="SignupCheckFan", email="fan@example.com")
        self.seed()
        one.refresh_from_db()
        self.assertEqual((one.points, one.active_days, GameSession.objects.filter(user=one).count()), (0, 0, 0))
        self.assertEqual(GameSession.objects.filter(user=two).count(), 4)
        self.assertEqual(list(User.objects.filter(username__startswith="SignupCheck").values_list("email", flat=True)), ["fan@example.com"])

    @override_settings(TEST_SITE=True)
    def test_no_password_means_no_login(self):
        self.seed(password=None)
        self.assertFalse(User.objects.first().has_usable_password())


class LiveDatabaseGuardTests(SimpleTestCase):
    """settings.py is read in a process of its own: the guard runs at import."""

    def settings_under(self, **env):
        base = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "VERCEL_ENV", "TEST_SITE")}
        base.update(DJANGO_SETTINGS_MODULE="backend.settings", DJANGO_SECRET_KEY="test-only", **env)
        code = "from django.conf import settings; print('TEST_SITE', settings.TEST_SITE)"
        return subprocess.run([sys.executable, "-c", code], cwd=settings.BASE_DIR, env=base, capture_output=True, text=True)

    LIVE = "postgresql://postgres.roscfxiuxsbrymdtqmth:x@example.invalid:6543/postgres"
    OTHER = "postgresql://someone:x@example.invalid:5432/test"

    def test_preview_refuses_the_live_database(self):
        run = self.settings_under(VERCEL_ENV="preview", DATABASE_URL=self.LIVE)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("must not use the live database", run.stderr)

    def test_preview_accepts_another_database_and_production_the_live_one(self):
        test = self.settings_under(VERCEL_ENV="preview", DATABASE_URL=self.OTHER, TEST_SITE="True")
        self.assertIn("TEST_SITE True", test.stdout, test.stderr)
        live = self.settings_under(VERCEL_ENV="production", DATABASE_URL=self.LIVE, TEST_SITE="True")
        self.assertIn("TEST_SITE False", live.stdout, live.stderr)

    def test_the_live_database_is_never_a_test_site_from_a_laptop_either(self):
        run = self.settings_under(DATABASE_URL=self.LIVE, TEST_SITE="True")
        self.assertIn("TEST_SITE False", run.stdout, run.stderr)
