"""Fill the test site's database with made-up players (docs/TEST_SITE.md).

Runs in every backend build (backend/vercel.json) and does nothing unless settings.TEST_SITE is on, which
production can never be. Safe to repeat: a player that exists is left alone, except for the password.
"""
import os
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from trivia.models import GameSession
from users.consent import stamp_consent
from users.progression_recount import recount_progression
from users.tokens import revoke_sessions

User = get_user_model()

# name, number of played days, points per day. `.test` is a reserved ending: no such address can exist.
PLAYERS = [
    ("TestPlayerOne", 0, 0),
    ("TestPlayerTwo", 3, 40),
    ("TestRookie", 1, 10),
    ("TestStarter", 12, 90),
    ("TestAllStar", 30, 120),
    ("TestVeryLongName2020", 6, 60),  # 20 characters: the longest a player can choose (users/views.py USERNAME_RE)
]


class Command(BaseCommand):
    help = "Test site only: create the made-up players, their games and points."

    def handle(self, *args, **opts):
        if not settings.TEST_SITE:
            self.stdout.write("seed_test_site: not the test site, nothing to do.")
            return
        password = os.environ.get("TEST_PLAYER_PASSWORD")
        created = 0
        for name, days, points in PLAYERS:
            created += self._player(name, days, points, password)
        self._admin(os.environ.get("TEST_ADMIN_EMAIL"))
        self._tidy_up()
        recount_progression(User, GameSession)
        self.stdout.write(self.style.SUCCESS(f"seed_test_site: {created} new, {len(PLAYERS)} players in all."))

    def _tidy_up(self):
        """The test-site checks (scripts/test-site/run.mjs) play as TestPlayerOne and sign up a `SignupCheck…` player.
        Take their traces out, so the database never fills up. Reached only with TEST_SITE on (handle)."""
        User.objects.filter(username__startswith="SignupCheck", email__startswith="signupcheck", email__endswith="@swishquest.test").delete()
        # An earlier seed had a name of 34 characters, longer than any player can have.
        User.objects.filter(email="testverylongplayernameforthelayout@swishquest.test").delete()
        GameSession.objects.filter(user__email="testplayerone@swishquest.test").delete()
        User.objects.filter(email="testplayerone@swishquest.test").update(points=0)

    @transaction.atomic
    def _admin(self, email):
        """The one account that may open the admin panel here; nobody without the setting. It has no password: only
        Google can prove the address is theirs (views._user_for_google_identity links by the verified email), and
        the sign-up here is open to anybody, so a password somebody chose for this address is taken away too."""
        email = User.objects.normalize_login_email(email)
        email = email if "@" in email else ""  # a placeholder in Vercel is no address
        User.objects.filter(is_staff=True).exclude(email__iexact=email).update(is_staff=False)
        if not email:
            return
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            user = User(email=email, username="TestAdmin")
            stamp_consent(user, "signup_text")
        if user.has_usable_password():
            user.set_unusable_password()
            if user.pk:
                revoke_sessions(user)
        user.is_staff = True
        user.save()

    @transaction.atomic
    def _player(self, name, days, points, password):
        user, new = User.objects.get_or_create(email=f"{name.lower()}@swishquest.test", defaults={"username": name})
        # No password set in the environment: the account exists on the boards but nobody can log in to it.
        user.set_password(password)
        if new:
            stamp_consent(user, "signup_text")
            user.points = days * points
        user.save()
        if new:
            now = timezone.now()
            for back in range(days):
                row = GameSession.objects.create(
                    user=user, game="starting-five", score=points, awarded=points, duration_ms=60_000,
                )
                # finished_at is auto_now_add: only an update can set a day in the past.
                GameSession.objects.filter(pk=row.pk).update(finished_at=now - timedelta(days=back))
        return int(new)
