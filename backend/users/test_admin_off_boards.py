"""Admin accounts have no place on the global and weekly boards or the ladder (owner, 2027-01-01)."""
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from trivia.awarding import award
from trivia.models import GameSession
from users import ladder, leaderboard
from users.models import Friendship
from users.test_leaderboard import FakeRedis

User = get_user_model()


def _names(rows):
    return [r["username"] for r in rows]


class AdminOffBoardsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        make = User.objects.create_user
        self.admin = make(username="admin", email="admin@example.com", password="x", points=900, age_group="adult", is_staff=True)
        self.first = make(username="first", email="first@example.com", password="x", points=300, age_group="adult")
        self.second = make(username="second", email="second@example.com", password="x", points=200, age_group="adult")
        for user, points in ((self.admin, 90), (self.first, 30), (self.second, 20)):
            GameSession.objects.create(user=user, game="wordle", score=points, awarded=points)

    def _get(self, user=None, scope=""):
        client = APIClient()
        if user:
            client.force_authenticate(user)
        response = client.get("/api/get-users/", {"scope": scope} if scope else {})
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_nobody_sees_an_admin_on_the_global_and_weekly_boards(self):
        for viewer in (None, self.first, self.admin):
            for scope in ("", "weekly"):
                with self.subTest(viewer=viewer and viewer.username, scope=scope or "global"):
                    data = self._get(viewer, scope)
                    self.assertEqual(_names(data["top_100_users"]), ["first", "second"])
                    self.assertEqual(data["number_users"], 2)

    def test_players_below_an_admin_move_up_and_the_admin_has_no_place(self):
        for scope in ("", "weekly"):
            with self.subTest(scope=scope or "global"):
                self.assertEqual(self._get(self.first, scope)["user_rank"], 1)
                self.assertEqual(self._get(self.second, scope)["user_rank"], 2)
                self.assertIsNone(self._get(self.admin, scope)["user_rank"])

    def test_the_friends_board_keeps_an_admin(self):
        low, high = sorted((self.admin, self.first), key=lambda u: u.pk)
        Friendship.objects.create(user_low=low, user_high=high)
        for viewer, rank in ((self.first, 2), (self.admin, 1)):
            data = self._get(viewer, "friends")
            self.assertEqual(_names(data["top_100_users"]), ["admin", "first"])
            self.assertEqual(data["user_rank"], rank)

    def test_the_ladder_counts_players_only_and_still_answers_an_admin(self):
        dist = ladder.distribution()
        self.assertEqual(dist["total_players"], 2)
        you = ladder.you_block(self.admin, dist)
        self.assertEqual((you["rank"], you["position"]), (self.admin.rank, 1))

    def test_an_admin_still_earns_points(self):
        fake = FakeRedis()
        with patch("users.leaderboard._redis", return_value=fake):
            award(self.admin, "series-winner", "single", 50, 1000)
        self.admin.refresh_from_db()
        self.assertGreater(self.admin.points, 900)
        self.assertNotIn(self.admin.public_id, fake.z.get(leaderboard.ZKEY, {}))

    def test_a_member_left_in_the_zset_is_hidden_and_goes_with_the_next_score(self):
        fake = FakeRedis()
        fake.zadd(leaderboard.ZKEY, {u.public_id: u.points for u in (self.admin, self.first, self.second)})
        with patch("users.leaderboard._redis", return_value=fake):
            self.assertEqual(_names(leaderboard.top(10)), ["first", "second"])
            self.assertEqual(leaderboard.rank_of(self.second), 2)
            leaderboard.record_score(self.admin)
            self.assertTrue(leaderboard._in_sync(fake))
            self.assertEqual(_names(leaderboard.top(10)), ["first", "second"])

    def test_granting_and_revoking_admin_rights_updates_the_boards_at_once(self):
        fake = FakeRedis()
        with patch("users.leaderboard._redis", return_value=fake):
            call_command("sync_leaderboard", stdout=StringIO())
            self._get(), self._get(scope="weekly")  # both boards are cached now
            with self.captureOnCommitCallbacks(execute=True):
                call_command("promote_admin", self.first.email, stdout=StringIO())
            for scope in ("", "weekly"):
                self.assertEqual(_names(self._get(scope=scope)["top_100_users"]), ["second"])
            with self.captureOnCommitCallbacks(execute=True):
                call_command("promote_admin", self.first.email, "--revoke", stdout=StringIO())
            for scope in ("", "weekly"):
                self.assertEqual(_names(self._get(scope=scope)["top_100_users"]), ["first", "second"])
            self.assertEqual(set(fake.z[leaderboard.ZKEY]), {self.first.public_id, self.second.public_id})
