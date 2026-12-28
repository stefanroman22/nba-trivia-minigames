"""Accounts follow-ups (t-20261213): banned players out of friends, photo upload throttle, unban clears the
cached boards."""
from io import BytesIO
from unittest import mock

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from trivia.models import GameSession
from trivia.wordle_daily import cet_today
from users import friends_cache, leaderboard, strikes
from users.models import BlockedUser, FriendRequest, Friendship
from users.test_leaderboard import FakeRedis

User = get_user_model()
PASSWORD = "Testpass123!"
LOCMEM = {
    "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "banned-players-out-tests"}
}


def make_user(name, **extra):
    return User.objects.create_user(username=name, email=f"{name.lower()}@example.com", password=PASSWORD, **extra)


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def ban(user):
    strikes.ban_user(user, strikes.BAN_REASON_ADMIN)


@override_settings(CACHES=LOCMEM)
class BannedFriendsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.me = make_user("MePlayer")
        self.other = make_user("OtherPlayer")
        self.third = make_user("ThirdPlayer")
        self.api = client_for(self.me)

    def befriend(self, user):
        lo, hi = Friendship.ordered_pair(self.me, user)
        return Friendship.objects.create(user_low=lo, user_high=hi)

    def are_friends(self, user):
        lo, hi = Friendship.ordered_pair(self.me, user)
        return Friendship.objects.filter(user_low=lo, user_high=hi).exists()

    def request_from_banned(self):
        fr = FriendRequest.objects.create(sender=self.other, receiver=self.me)
        ban(self.other)
        return fr

    def overview(self):
        resp = self.api.get(reverse("friends-overview"))
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def overview_rows(self):
        """A and D asked me, I asked B, I blocked C."""
        a, b, c, d = (make_user(f"Row{n}") for n in "ABCD")
        FriendRequest.objects.create(sender=a, receiver=self.me)
        FriendRequest.objects.create(sender=self.me, receiver=b)
        BlockedUser.objects.create(blocker=self.me, blocked=c)
        FriendRequest.objects.create(sender=d, receiver=self.me)
        return a, b, c, d

    def assert_answers_like_unknown_id(self, url_name, fr):
        resp = self.api.post(reverse(url_name), {"request_id": fr.pk}, format="json")
        unknown = self.api.post(reverse(url_name), {"request_id": 999999}, format="json")
        self.assertEqual(resp.status_code, 404, resp.content)
        self.assertEqual((resp.status_code, resp.json()), (unknown.status_code, unknown.json()))
        self.assertFalse(self.are_friends(self.other))
        self.assertTrue(FriendRequest.objects.filter(pk=fr.pk).exists())

    def test_accept_from_a_sender_banned_after_sending_answers_like_an_unknown_request(self):
        self.assert_answers_like_unknown_id("accept-friend-request", self.request_from_banned())

    def test_decline_from_a_banned_sender_answers_like_an_unknown_request(self):
        self.assert_answers_like_unknown_id("decline-friend-request", self.request_from_banned())

    def test_unban_restores_the_request(self):
        fr = self.request_from_banned()
        strikes.unban_user(self.other)
        resp = self.api.post(reverse("accept-friend-request"), {"request_id": fr.pk}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(self.are_friends(self.other))

    def test_banned_friend_is_absent_from_friend_search_and_its_total(self):
        self.befriend(self.other)
        self.befriend(self.third)
        ban(self.other)

        body = self.api.get(reverse("search-friends")).json()
        self.assertEqual([r["id"] for r in body["results"]], [self.third.public_id])
        self.assertEqual(body["total"], 1)

        body = self.api.get(reverse("search-friends"), {"q": self.other.username}).json()
        self.assertEqual(body, {"results": [], "total": 0})

    def test_banned_account_is_absent_from_player_search(self):
        params = {"q": self.other.username}
        before = self.api.get(reverse("search-users"), params).json()["results"]
        self.assertEqual([r["id"] for r in before], [self.other.public_id])
        ban(self.other)
        self.assertEqual(self.api.get(reverse("search-users"), params).json()["results"], [])

    def test_banned_accounts_are_absent_from_every_overview_list(self):
        a, b, c, d = self.overview_rows()
        for user in (a, b, c):
            ban(user)
        body = self.overview()
        self.assertEqual([r["id"] for r in body["incoming_requests"]], [d.public_id])
        self.assertEqual(body["outgoing_requests"], [])
        self.assertEqual(body["blocked_users"], [])

    def test_ban_hides_the_account_from_an_overview_cached_before_it(self):
        a, b, c, d = self.overview_rows()
        self.overview()
        key = friends_cache.overview_key(self.me.pk)
        self.assertIn(a.public_id, [r["id"] for r in cache.get(key)["incoming_requests"]])

        # Straight to the row: nothing gets the chance to invalidate a cache.
        User.objects.filter(pk=a.pk).update(banned_at=timezone.now())

        body = self.overview()
        self.assertEqual([r["id"] for r in body["incoming_requests"]], [d.public_id])
        self.assertEqual([r["id"] for r in body["outgoing_requests"]], [b.public_id])
        self.assertEqual([r["id"] for r in body["blocked_users"]], [c.public_id])
        self.assertIsNotNone(cache.get(key))

    def test_cached_overview_costs_no_query_when_empty_and_one_with_rows(self):
        self.overview()
        with self.assertNumQueries(0):
            self.overview()

        FriendRequest.objects.create(sender=self.other, receiver=self.me)
        friends_cache.invalidate_friends(self.me)
        self.overview()
        with self.assertNumQueries(1):
            self.overview()

    def test_remove_and_cancel_still_work_on_a_banned_account(self):
        self.befriend(self.other)
        fr = FriendRequest.objects.create(sender=self.me, receiver=self.third)
        ban(self.other)
        ban(self.third)

        resp = self.api.post(reverse("remove-friend"), {"public_id": self.other.public_id}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(self.are_friends(self.other))

        resp = self.api.post(reverse("cancel-friend-request"), {"request_id": fr.pk}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(FriendRequest.objects.filter(pk=fr.pk).exists())


@override_settings(CACHES=LOCMEM, MODERATION_REQUIRED=False, IMAGE_MODERATION_URL=None)
class PhotoUploadThrottleTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.me = make_user("MePlayer")
        self.api = client_for(self.me)
        patcher = mock.patch("users.photo_moderation.moderate_photo", return_value=None)
        self.moderate = patcher.start()
        self.addCleanup(patcher.stop)

    def upload(self, api=None):
        out = BytesIO()
        Image.new("RGB", (16, 16), (10, 20, 30)).save(out, format="PNG")
        photo = SimpleUploadedFile("me.png", out.getvalue(), content_type="image/png")
        return (api or self.api).post(reverse("update"), {"profile_photo": photo}, format="multipart")

    def rename(self, name):
        return self.api.post(reverse("update"), {"username": name}, format="json")

    def test_the_eleventh_upload_in_an_hour_is_refused_before_moderation(self):
        self.assertEqual(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["photo-upload"], "10/hour")
        self.assertEqual([self.upload().status_code for _ in range(11)], [200] * 10 + [429])
        self.me.refresh_from_db()
        self.assertEqual(self.me.profile_photo_version, 10)
        self.assertEqual(self.moderate.call_count, 10)

    def test_username_changes_are_not_counted(self):
        self.assertEqual([self.rename(f"Renamed{n}").status_code for n in range(3)], [200] * 3)
        self.assertEqual([self.upload().status_code for _ in range(11)], [200] * 10 + [429])
        self.assertEqual(self.rename("RenamedAgain").status_code, 200)

    def test_the_limit_is_per_account(self):
        self.assertEqual([self.upload().status_code for _ in range(11)][-1], 429)
        self.assertEqual(self.upload(client_for(make_user("OtherPlayer"))).status_code, 200)

    def test_a_refused_upload_counts(self):
        statuses = [self.api.post(reverse("update"), {}, format="multipart").status_code for _ in range(11)]
        self.assertEqual(statuses, [400] * 10 + [429])
        self.moderate.assert_not_called()


@override_settings(CACHES=LOCMEM)
class UnbanBoardCacheTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ann = make_user("AnnPlayer", points=500)
        GameSession.objects.create(user=self.ann, game="wordle", score=200, awarded=300)

    def board(self, **params):
        resp = APIClient().get(reverse("get-users"), params)
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def ban_and_cache_both_boards(self):
        ban(self.ann)
        self.assertEqual(self.board()["top_100_users"], [])
        self.assertEqual(self.board(scope="weekly")["top_100_users"], [])

    def assert_weekly_board_has_ann(self):
        weekly = self.board(scope="weekly")
        self.assertEqual([r["id"] for r in weekly["top_100_users"]], [self.ann.public_id])
        self.assertEqual(weekly["number_users"], 1)

    def test_unban_clears_the_cached_weekly_and_guest_boards(self):
        self.ban_and_cache_both_boards()
        with self.captureOnCommitCallbacks(execute=True):
            strikes.unban_user(self.ann)
        self.assert_weekly_board_has_ann()
        self.assertEqual([r["id"] for r in self.board()["top_100_users"]], [self.ann.public_id])

    def test_unban_through_the_admin_api_clears_the_cached_weekly_board(self):
        self.ban_and_cache_both_boards()
        admin = client_for(make_user("AdminPlayer", is_staff=True))
        key = leaderboard.WEEKLY_KEY.format(week=leaderboard._week_label(cet_today()))
        stale = cache.get(key)
        self.assertIsNotNone(stale)
        with self.captureOnCommitCallbacks(execute=True):
            resp = admin.post(reverse("admin-user-ban", args=[self.ann.public_id]), {"action": "unban"}, format="json")
            # A visitor reads the board before the admin's transaction commits: the old board is cached
            # again, and only a drop after the commit clears it.
            cache.set(key, stale)
        self.assertEqual(resp.status_code, 200, resp.content)
        # The admin account is on the all-time board but has played nothing this week.
        self.assert_weekly_board_has_ann()

    def test_unban_clears_the_boards_even_when_redis_fails(self):
        self.ban_and_cache_both_boards()
        with mock.patch("users.leaderboard.record_score", side_effect=ConnectionError):
            with self.captureOnCommitCallbacks(execute=True), self.assertRaises(ConnectionError):
                strikes.unban_user(self.ann)
        self.assert_weekly_board_has_ann()

    def test_unban_still_re_records_the_score(self):
        fake = FakeRedis()
        with mock.patch("users.leaderboard._redis", return_value=fake):
            ban(self.ann)
            strikes.unban_user(self.ann)
        self.assertIn(self.ann.public_id, fake.z[leaderboard.ZKEY])
