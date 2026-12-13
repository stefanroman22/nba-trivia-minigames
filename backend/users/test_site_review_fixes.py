"""Regression tests for the site review of 2026-12-07: S-02 (server half), S-08, S-14, S-15, S-16."""
from unittest import mock

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.parsers import JSONParser
from rest_framework.request import Request
from rest_framework.test import APIClient, APIRequestFactory

from backend.throttles import LeaderboardRateThrottle, _refresh_token_user_id
from trivia.models import GameSession
from users import leaderboard, strikes
from users.models import BlockedUser, FriendRequest
from users.tokens import issue_session_tokens

User = get_user_model()
REFRESH_LIMIT = 60  # settings: "auth-refresh": "60/hour"


def _user(name, points=0):
    return User.objects.create_user(username=name, email=f"{name.lower()}@example.com", password="x", points=points)


class RefreshThrottlePerAccountTests(TestCase):
    """S-02: the refresh throttle counts per account, not per shared IP."""

    def setUp(self):
        cache.clear()

    def _refresh(self, token, ip="10.0.0.1"):
        return APIClient(REMOTE_ADDR=ip).post("/api/token/refresh/", {"refresh": token}, format="json")

    def test_many_players_behind_one_address_are_not_throttled_together(self):
        statuses = [self._refresh(str(issue_session_tokens(_user(f"Nat{i}")))).status_code for i in range(REFRESH_LIMIT + 2)]
        self.assertEqual(set(statuses), {200})

    def test_one_account_is_still_bounded_whatever_its_address(self):
        token = str(issue_session_tokens(_user("Busy")))
        for i in range(REFRESH_LIMIT):
            res = self._refresh(token, ip=f"10.0.{i}.1")
            self.assertEqual(res.status_code, 200)
            token = res.json()["refresh"]  # rotated
        self.assertEqual(self._refresh(token, ip="10.9.9.9").status_code, 429)
        # Another player behind the same address is unaffected.
        self.assertEqual(self._refresh(str(issue_session_tokens(_user("Other"))), ip="10.9.9.9").status_code, 200)

    def test_an_unreadable_token_is_counted_per_address(self):
        statuses = [self._refresh("not-a-token").status_code for _ in range(REFRESH_LIMIT + 1)]
        self.assertEqual(statuses[:REFRESH_LIMIT], [401] * REFRESH_LIMIT)
        self.assertEqual(statuses[-1], 429)
        # A real account behind that address still refreshes.
        self.assertEqual(self._refresh(str(issue_session_tokens(_user("Real")))).status_code, 200)

    def test_the_key_reads_the_cookie_and_refuses_forged_or_access_tokens(self):
        user = _user("Cookie")
        refresh = issue_session_tokens(user)

        def drf_request(body=None, cookie=None):
            raw = APIRequestFactory().post("/", body or {}, format="json")
            if cookie:
                raw.COOKIES[settings.REFRESH_COOKIE_NAME] = cookie
            return Request(raw, parsers=[JSONParser()])

        self.assertEqual(_refresh_token_user_id(drf_request(cookie=str(refresh))), str(user.pk))
        self.assertEqual(_refresh_token_user_id(drf_request({"refresh": str(refresh)})), str(user.pk))
        self.assertIsNone(_refresh_token_user_id(drf_request({"refresh": str(refresh.access_token)})))
        forged = str(refresh)[:-4] + ("AAAA" if not str(refresh).endswith("AAAA") else "BBBB")
        self.assertIsNone(_refresh_token_user_id(drf_request({"refresh": forged})))


class BoardCacheTests(TestCase):
    """S-08: the guest board and the weekly board are served from a short cache."""

    def setUp(self):
        cache.clear()
        self.ann = _user("Ann", points=500)
        GameSession.objects.create(user=self.ann, game="wordle", score=200, awarded=300)

    def test_the_guest_board_is_cached(self):
        first = self.client.get(reverse("get-users")).json()
        _user("Late", points=9_000)
        with self.assertNumQueries(0):
            again = self.client.get(reverse("get-users")).json()
        self.assertEqual(again, first)
        cache.clear()
        self.assertEqual(self.client.get(reverse("get-users")).json()["top_100_users"][0]["username"], "Late")

    def test_a_signed_in_player_sees_the_live_board(self):
        c = APIClient()
        c.force_authenticate(self.ann)
        c.get(reverse("get-users"))
        _user("Late", points=9_000)
        res = c.get(reverse("get-users")).json()
        self.assertEqual((res["top_100_users"][0]["username"], res["user_rank"]), ("Late", 2))

    def test_the_weekly_board_is_cached_but_my_total_is_live(self):
        self.client.get(reverse("get-users"), {"scope": "weekly"})
        with self.assertNumQueries(0):
            self.client.get(reverse("get-users"), {"scope": "weekly"})
        GameSession.objects.create(user=self.ann, game="career-path", score=100, awarded=100)
        c = APIClient()
        c.force_authenticate(self.ann)
        res = c.get(reverse("get-users"), {"scope": "weekly"}).json()
        self.assertEqual(res["top_100_users"][0]["points"], 300)  # the cached row (<= 60 s old)
        self.assertEqual((res["user_points"], res["user_rank"], res["number_users"]), (400, 1, 1))

    def test_a_ban_drops_the_cached_boards(self):
        self.client.get(reverse("get-users"))
        self.client.get(reverse("get-users"), {"scope": "weekly"})
        strikes.ban_user(self.ann, strikes.BAN_REASON_ADMIN)
        self.assertEqual(self.client.get(reverse("get-users")).json()["top_100_users"], [])
        self.assertEqual(self.client.get(reverse("get-users"), {"scope": "weekly"}).json()["top_100_users"], [])

    def test_a_cache_outage_is_a_miss(self):
        with mock.patch.object(leaderboard.cache, "get", side_effect=RuntimeError("down")), \
                mock.patch.object(leaderboard.cache, "set", side_effect=RuntimeError("down")), \
                self.assertLogs("users.leaderboard", "WARNING"):
            self.assertEqual(leaderboard.weekly_board()[2], 1)
            self.assertEqual(leaderboard.guest_top()[1], 1)


class WeeklyBoardTieTests(TestCase):
    """Review follow-up 2026-12-07: players with equal weekly totals share a rank (guard: already strict)."""

    def setUp(self):
        cache.clear()

    def test_tied_weekly_totals_share_a_rank(self):
        ann, bob, cy = _user("Ann"), _user("Bob"), _user("Cy")
        for user, awarded in ((ann, 300), (bob, 300), (cy, 100)):
            GameSession.objects.create(user=user, game="career-path", score=awarded, awarded=awarded)
        self.assertEqual(leaderboard.weekly_board(ann)[1], 1)
        self.assertEqual(leaderboard.weekly_board(bob)[1], 1)
        self.assertEqual(leaderboard.weekly_board(cy)[1], 3)


class LeaderboardThrottleTests(TestCase):
    """S-08: the leaderboard list is throttled (lightly)."""

    def setUp(self):
        cache.clear()

    def test_the_list_is_throttled(self):
        with mock.patch.dict(LeaderboardRateThrottle.THROTTLE_RATES, {"leaderboard": "3/hour"}):
            codes = [self.client.get(reverse("get-users"), REMOTE_ADDR="10.1.1.1").status_code for _ in range(4)]
        self.assertEqual(codes, [200, 200, 200, 429])

    def test_the_configured_rate_leaves_room_for_shared_addresses(self):
        # 5-minute refresh per tab = 12/hour, so 3000/hour is ~250 tabs behind one address.
        self.assertEqual(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["leaderboard"], "3000/hour")

    def test_a_throttle_cache_outage_still_serves_the_list(self):
        broken = mock.Mock()
        broken.get.side_effect = RuntimeError("down")
        broken.set.side_effect = RuntimeError("down")
        with mock.patch.object(LeaderboardRateThrottle, "cache", broken):
            res = self.client.get(reverse("get-users"), REMOTE_ADDR="10.1.1.2")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(broken.get.called)


class LeaderboardIndexTests(TestCase):
    """S-08: the board's sort and the weekly window are indexed (migrations users 0016, trivia 0020)."""

    def _indexes(self, model):
        with connection.cursor() as cursor:
            return set(connection.introspection.get_constraints(cursor, model._meta.db_table))

    def test_indexes_exist(self):
        self.assertIn("user_points_desc_idx", self._indexes(User))
        self.assertTrue({"gamesession_finished_idx", "gamesession_user_finished_idx"} <= self._indexes(GameSession))


class BannedFriendTargetTests(TestCase):
    """S-14: a friend request can't reach a banned account; it answers like an unknown id."""

    def setUp(self):
        cache.clear()
        self.me = _user("Me")
        self.target = _user("Target")
        self.c = APIClient()
        self.c.force_authenticate(self.me)

    def test_a_banned_account_is_not_found(self):
        User.objects.filter(pk=self.target.pk).update(banned_at=timezone.now())
        res = self.c.post(reverse("send-friend-request"), {"public_id": self.target.public_id}, format="json")
        unknown = self.c.post(reverse("send-friend-request"), {"public_id": "ZZZZZZ"}, format="json")
        self.assertEqual((res.status_code, res.json()), (unknown.status_code, unknown.json()))
        self.assertEqual(res.status_code, 404)
        self.assertFalse(FriendRequest.objects.exists())

    def test_a_banned_account_can_still_be_unblocked(self):
        BlockedUser.objects.create(blocker=self.me, blocked=self.target)
        User.objects.filter(pk=self.target.pk).update(banned_at=timezone.now())
        self.assertEqual(self.c.post(reverse("unblock-user"), {"public_id": self.target.public_id}, format="json").status_code, 200)

    def test_an_active_account_still_gets_the_request(self):
        res = self.c.post(reverse("send-friend-request"), {"public_id": self.target.public_id}, format="json")
        self.assertEqual(res.status_code, 201)


class FriendLookupCaseTests(TestCase):
    """Review follow-up 2026-12-07: a friend lookup ignores case. Requests resolve by public id (usernames are
    display names, not unique: users/identity.py), and search matches the display name."""

    def setUp(self):
        cache.clear()
        self.me = _user("Me")
        self.target = _user("Stefan")
        # A fixed id with letters: a random one can be all digits, and then lower() changes nothing.
        User.objects.filter(pk=self.target.pk).update(public_id="K7F3QD")
        self.target.refresh_from_db()
        self.c = APIClient()
        self.c.force_authenticate(self.me)

    def test_get_target_ignores_case(self):
        from users import friends

        lower = self.target.public_id.lower()
        self.assertNotEqual(lower, self.target.public_id)
        self.assertEqual(friends._get_target(lower), self.target)
        self.assertEqual(friends._get_target(friends._clean_public_id("#" + lower)), self.target)

    def test_a_request_to_a_lower_case_id_reaches_the_account(self):
        res = self.c.post(reverse("send-friend-request"), {"public_id": self.target.public_id.lower()}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertTrue(FriendRequest.objects.filter(sender=self.me, receiver=self.target).exists())

    def test_search_by_name_ignores_case(self):
        res = self.c.get(reverse("search-users"), {"q": "stefan"})
        self.assertEqual([r["id"] for r in res.json()["results"]], [self.target.public_id])


class UsernameChangeThrottleTests(TestCase):
    """S-15: 20 username changes an hour per account; other update-profile requests don't count."""

    def setUp(self):
        cache.clear()
        self.user = _user("Renamer")
        self.c = APIClient()
        self.c.force_authenticate(self.user)

    def _rename(self, name):
        return self.c.post(reverse("update"), {"username": name}, format="json")

    def test_the_21st_rename_in_an_hour_is_throttled(self):
        for i in range(20):
            self.assertEqual(self._rename(f"Renamer{i}").status_code, 200, i)
        self.assertEqual(self._rename("OneTooMany").status_code, 429)
        self.assertEqual(User.objects.get(pk=self.user.pk).username, "Renamer19")
        # Requests that don't ask for a new name are not throttled by it.
        self.assertEqual(self.c.post(reverse("update"), {"points": 5}, format="json").status_code, 400)
        self.assertEqual(self._rename("Renamer19").status_code, 400)  # same name: "Nothing to update"


class ServerFailureStatusTests(TestCase):
    """S-16: a failure on the server's side answers 503, not 400."""

    def setUp(self):
        cache.clear()
        self.user = _user("Ann")
        self.c = APIClient()
        self.c.force_authenticate(self.user)

    def test_leaderboard_failure_is_503(self):
        with mock.patch("users.views.leaderboard.top", side_effect=RuntimeError("db down")), self.assertLogs("users.views", "ERROR"):
            self.assertEqual(self.c.get(reverse("get-users")).status_code, 503)

    def test_ladder_failure_is_503(self):
        with mock.patch("users.views.ladder.distribution", side_effect=RuntimeError("db down")), self.assertLogs("users.views", "ERROR"):
            self.assertEqual(self.c.get(reverse("ranks-ladder")).status_code, 503)

    def test_me_failure_is_503(self):
        with mock.patch("users.views.user_payload", side_effect=RuntimeError("db down")), self.assertLogs("users.views", "ERROR"):
            self.assertEqual(self.c.get(reverse("get_user")).status_code, 503)
