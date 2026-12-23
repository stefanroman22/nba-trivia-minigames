"""The hidden test players of the live match check: the one hiding rule (users.leaderboard.real_users) and the
command that opens and locks them (manage.py live_test_accounts)."""
import importlib.util
import io
import json
import os
import stat
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.db import connection
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from trivia.models import GameSession, GuessLog, SeenQuestion
from trivia.wordle_daily import cet_today
from users import consent, leaderboard
from users.models import BlockedUser, DailyActivity, FriendRequest, Friendship
from users.test_leaderboard import FakeRedis

User = get_user_model()
LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
EMAIL_A = "live-check-a@swishquest.invalid"
EMAIL_B = "live-check-b@swishquest.invalid"


@override_settings(CACHES=LOCMEM)
class HiddenEverywhereTests(TestCase):
    """A test account with the highest score of all, next to one real player."""

    def setUp(self):
        cache.clear()
        self.real = User.objects.create_user(username="Realname", email="real@example.com", password="x", points=100)
        self.ghost = User.objects.create_user(
            username="Ghosttest", email="ghost@example.com", password="x", points=90_000, rank="GOAT", is_test=True
        )
        self.admin = User.objects.create_user(username="Boss", email="boss@example.com", password="x", is_staff=True)
        for user, points in ((self.real, 10), (self.ghost, 500)):
            GameSession.objects.create(user=user, game="wordle", mode="single", score=points, awarded=points, duration_ms=1000)
            DailyActivity.objects.create(user=user, day=cet_today(), seconds=60, last_seen_at=timezone.now())
        low, high = Friendship.ordered_pair(self.real, self.ghost)
        Friendship.objects.create(user_low=low, user_high=high)

    def tearDown(self):
        cache.clear()

    def get(self, user, name, **params):
        api = APIClient()
        if user is not None:
            api.force_authenticate(user)
        resp = api.get(reverse(name), params)
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp

    def ids(self, rows):
        return [row["id"] for row in rows]

    def test_no_board_rank_or_total_from_postgres(self):
        self.assertEqual(self.ids(leaderboard.top()), [self.real.public_id, self.admin.public_id])
        self.assertEqual(leaderboard.total(), 2)
        self.assertEqual(leaderboard.rank_of(self.real), 1)
        self.assertIsNone(leaderboard.rank_of(self.ghost))
        rows, rank, count, _ = leaderboard.weekly_board(self.real)
        self.assertEqual((self.ids(rows), rank, count), ([self.real.public_id], 1, 1))
        self.assertEqual(leaderboard.weekly_board(self.ghost)[1:], (None, 1, 0))
        board, rank, count = leaderboard.friends_board(self.real)
        self.assertEqual((self.ids(board), rank, count), ([self.real.public_id], 1, 1))

    def test_never_in_the_redis_set(self):
        fake = FakeRedis()
        with patch.object(leaderboard, "_redis", return_value=fake):
            leaderboard.record_score(self.ghost)
            self.assertEqual(fake.z, {})
            call_command("sync_leaderboard", stdout=io.StringIO())
            self.assertEqual(set(fake.z[leaderboard.ZKEY]), {self.real.public_id, self.admin.public_id})
            self.assertEqual(self.ids(leaderboard.top()), [self.real.public_id, self.admin.public_id])
            self.assertEqual(leaderboard.rank_of(self.real), 1)

    def test_not_on_the_ladder(self):
        data = self.get(self.real, "ranks-ladder").json()
        self.assertEqual(data["total_players"], 2)
        self.assertEqual({row["name"]: row["players"] for row in data["ladder"]}["GOAT"], 0)

    def test_in_no_admin_statistic_or_list(self):
        for period in ("30d", "all"):
            data = self.get(self.admin, "admin-users-overview", period=period).json()
            self.assertEqual((data["users"]["total"], data["users"]["new"]), (2, 2))
            self.assertEqual((data["active"]["today"], data["active"]["period"]), (1, 1))
            self.assertEqual(data["time"]["all_time_seconds"], 60)
            self.assertEqual((data["games"]["total"], data["games"]["players"]), (1, 1))
            self.assertEqual({r["rank"]: r["count"] for r in data["ranks"]}["GOAT"], 0)
            self.assertEqual([t["public_id"] for t in data["top_time"]], [self.real.public_id])
        for params in ({}, {"q": "Ghosttest"}, {"q": self.ghost.public_id}):
            rows = self.get(self.admin, "admin-users", **params).json()["rows"]
            self.assertNotIn(self.ghost.public_id, [r["public_id"] for r in rows])

    def test_a_guests_plays_still_count_in_the_admin_overview(self):
        GameSession.objects.create(user=None, game="wordle", mode="single", score=1, duration_ms=1000)
        games = self.get(self.admin, "admin-users-overview").json()["games"]
        self.assertEqual((games["total"], games["guests"]), (2, 1))

    def test_friend_search_never_finds_it(self):
        for q in ("Ghosttest", "ghost", self.ghost.public_id, f"#{self.ghost.public_id}"):
            self.assertEqual(self.get(self.admin, "search-users", q=q).json()["results"], [], q)
        self.assertEqual(self.ids(self.get(self.admin, "search-users", q="Realname").json()["results"]), [self.real.public_id])

    def test_a_friend_request_or_block_does_not_find_it(self):
        api = APIClient()
        api.force_authenticate(self.admin)
        for name in ("send-friend-request", "block-user"):
            answers = [api.post(reverse(name), {"public_id": pid}, format="json") for pid in (self.ghost.public_id, "ZZZZZZ")]
            self.assertEqual(answers[0].status_code, 404, name)
            self.assertEqual(answers[0].json(), answers[1].json(), name)
        self.assertFalse(FriendRequest.objects.exists() or BlockedUser.objects.exists())

    @override_settings(MULTIPLAYER_SHARED_SECRET="relay-key")
    def test_nothing_it_does_is_stored_and_a_real_players_is(self):
        def rows():
            return [m.objects.count() for m in (GameSession, GuessLog, SeenQuestion, DailyActivity)]

        def play(user):
            api = APIClient()
            api.force_authenticate(user)
            entry = {"question_id": "q1", "answer": "a", "correct": True}
            result = {"public_id": user.public_id, "score": 10, "duration_ms": 9000}
            return [
                api.post("/trivia/log-session/", {"game": "series-winner", "mode": "single", "score": 10}, format="json"),
                api.post("/trivia/log-guesses/", {"game": "series-winner", "entries": [entry]}, format="json"),
                api.post(reverse("seen-add"), {"game": "series-winner", "qids": ["q1"]}, format="json"),
                api.post(reverse("activity"), {"seconds": 30}, format="json"),
                *(APIClient().post("/trivia/multiplayer-result/", {"game": "series-winner", "mode": mode, "results": [result]},
                                   format="json", HTTP_X_RELAY_KEY="relay-key") for mode in ("friend", "match")),
            ]

        before, points = rows(), self.ghost.points
        ghost = play(self.ghost)
        self.assertEqual(rows(), before)
        self.ghost.refresh_from_db()
        self.assertEqual(self.ghost.points, points)
        self.assertEqual(DailyActivity.objects.get(user=self.ghost).seconds, 60)
        real = play(self.real)
        self.assertEqual(rows(), [before[0] + 3, before[1] + 1, before[2] + 1, before[3]])
        self.assertEqual(DailyActivity.objects.get(user=self.real).seconds, 90)
        # The same answers, so the site behaves the same for both.
        self.assertEqual([r.status_code for r in ghost], [r.status_code for r in real])
        self.assertLessEqual(set(ghost[0].json()), set(real[0].json()))

    def test_in_no_marketing_number(self):
        spec = importlib.util.spec_from_file_location("product_stats", Path(settings.BASE_DIR).parent / "scripts" / "marketing" / "product_stats.py")
        stats = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(stats)
        with patch.object(stats, "read_only"):  # it would make the test's own connection read-only
            data = stats.collect(timezone.now())
        self.assertEqual((sum(data["plays"]["perWeek"]), sum(data["plays"]["signedInPlayersPerWeek"])), (1, 1))
        self.assertEqual((sum(data["signups"]["perWeek"]), sum(data["activePlayersPerWeek"])), (1, 1))

    def test_the_flag_is_only_in_its_own_me_answer(self):
        self.assertIs(self.get(self.ghost, "get_user").json()["user"]["is_test"], True)
        answers = [
            self.get(self.real, "get_user"),
            self.get(self.real, "get-users"),
            self.get(None, "get-users"),
            self.get(self.real, "get-users", scope="weekly"),
            self.get(self.real, "get-users", scope="friends"),
            self.get(self.real, "ranks-ladder"),
            self.get(self.real, "friends-overview"),
            self.get(self.real, "search-users", q="Ghosttest"),
        ]
        for resp in answers:
            self.assertNotIn("is_test", resp.content.decode())

    def test_an_insert_that_does_not_know_the_column_still_works(self):
        """The previous backend stays live while this deploys: the default is in the database."""
        with connection.cursor() as cur:
            cols = [c.name for c in connection.introspection.get_table_description(cur, "users_customuser") if c.name not in ("id", "is_test")]
            picked = ", ".join(
                {"email": "'old@example.com'", "public_id": "'OLD222'", "google_sub": "NULL"}.get(c, f'"{c}"') for c in cols
            )
            names = ", ".join(f'"{c}"' for c in cols)
            cur.execute(f"INSERT INTO users_customuser ({names}) SELECT {picked} FROM users_customuser WHERE id = %s", [self.real.pk])
        self.assertIs(User.objects.get(email="old@example.com").is_test, False)


@override_settings(CACHES=LOCMEM)
class LiveTestAccountsCommandTests(TestCase):
    def setUp(self):
        cache.clear()
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.out = Path(self.dir.name) / "accounts.json"

    def run_command(self, *args):
        out = io.StringIO()
        call_command("live_test_accounts", *args, stdout=out)
        return out.getvalue()

    def open(self):
        text = self.run_command("open", "--out", str(self.out))
        return json.loads(self.out.read_text()), text

    def login(self, row):
        return self.client.post(reverse("login"), {"id": row["email"], "password": row["password"]}, content_type="application/json")

    def test_open_creates_two_hidden_accounts_that_log_in_like_everyone_else(self):
        rows, _ = self.open()
        self.assertEqual([(r["label"], r["email"]) for r in rows], [("A", EMAIL_A), ("B", EMAIL_B)])
        self.assertEqual(User.objects.count(), 2)
        for row in rows:
            user = User.objects.get(email=row["email"])
            self.assertEqual((user.is_test, user.is_staff, user.is_superuser), (True, False, False))
            self.assertEqual((user.username, user.terms_version), (row["username"], consent.TERMS_VERSION))
            self.assertEqual(row["public_id"], user.public_id)
            self.assertEqual(self.login(row).status_code, 200)
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(self.out.stat().st_mode), 0o600)

    def test_nobody_can_sign_up_with_a_test_players_address_first(self):
        def signup(email):
            body = {"username": "Someone", "email": email, "password": "Hoops-2026-tip", "accepted_terms": True}
            return self.client.post(reverse("signup"), body, content_type="application/json")

        self.assertEqual(signup("someone@example.com").status_code, 201)
        taken = signup("someone@example.com")
        self.assertEqual(taken.status_code, 409)
        for email in (EMAIL_A, EMAIL_B.upper(), "anyone@swishquest.invalid"):
            answer = signup(email)
            self.assertEqual((answer.status_code, answer.json()), (409, taken.json()), email)
        self.assertEqual(User.objects.count(), 1)
        self.open()

    def test_every_open_gives_new_passwords(self):
        first, _ = self.open()
        second, _ = self.open()
        self.assertEqual(User.objects.count(), 2)
        for old, new in zip(first, second):
            self.assertNotEqual(old["password"], new["password"])
            self.assertEqual(self.login(old).status_code, 401)
            self.assertEqual(self.login(new).status_code, 200)

    def test_open_prints_each_login_only_as_a_mask_line_and_masks_come_first(self):
        rows, text = self.open()
        lines = text.splitlines()
        self.assertEqual(lines[-1], "opened 2 test accounts")
        self.assertTrue(all(line.startswith("::add-mask::") for line in lines[:-1]), lines)
        for row in rows:
            self.assertIn(f"::add-mask::{row['password']}", lines)
            self.assertIn(f"::add-mask::{row['email']}", lines)

    def test_a_normal_account_is_refused_and_nothing_changes(self):
        self.open()
        a = User.objects.get(email=EMAIL_A)
        # The second of the two is a normal account: the first must not have been written either.
        User.objects.filter(email=EMAIL_B).update(is_test=False)
        b = User.objects.get(email=EMAIL_B)
        self.out.unlink()
        with self.assertRaises(CommandError):
            self.run_command("open", "--out", str(self.out))
        self.assertFalse(self.out.exists())
        self.assertEqual(User.objects.get(pk=a.pk).password, a.password)
        self.assertEqual(User.objects.get(pk=b.pk).password, b.password)
        # lock leaves it alone too.
        self.assertIn("locked 1 test accounts", self.run_command("lock"))
        self.assertEqual(User.objects.get(pk=b.pk).password, b.password)

    def test_lock_ends_the_passwords_and_the_sessions(self):
        rows, _ = self.open()
        tokens = self.login(rows[0]).json()
        self.assertIn("locked 2 test accounts", self.run_command("lock"))
        for row in rows:
            self.assertFalse(User.objects.get(email=row["email"]).has_usable_password())
            self.assertEqual(self.login(row).status_code, 401)
        resp = self.client.post(reverse("token_refresh"), {"refresh": tokens["refresh"]}, content_type="application/json")
        self.assertEqual(resp.status_code, 401)

    def test_lock_without_accounts_is_not_an_error(self):
        self.assertIn("locked 0 test accounts", self.run_command("lock"))
