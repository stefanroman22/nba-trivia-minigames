"""Points may only be earned by finishing a game — never claimed by the client.

These lock in AUTH-6 and AUTH-10. Until 2026-08-29 the browser told the backend how
many points it deserved and the backend added them, so a single request could top
the leaderboard. Each test below fails if that door reopens.
"""
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from trivia.models import GameSession
from trivia.awarding import FIRST_GAME_BONUS, cap_for

User = get_user_model()


class ScoreAwardTests(TestCase):
    def setUp(self):
        # Throttle counters live in the cache and would leak between tests.
        cache.clear()
        self.user = User.objects.create_user(
            username="Baller", email="baller@example.com", password="Str0ng!Passw0rd"
        )
        self.client = Client()
        tokens = self.client.post(
            "/api/login/",
            {"id": "baller@example.com", "password": "Str0ng!Passw0rd"},
            content_type="application/json",
        ).json()
        self.auth = {"HTTP_AUTHORIZATION": f"Bearer {tokens['access']}"}

    def tearDown(self):
        cache.clear()

    def _finish(self, **overrides):
        body = {"game": "wordle", "mode": "single", "score": 250, "duration_ms": 5000}
        body.update(overrides)
        return self.client.post(
            "/trivia/log-session/", body, content_type="application/json", **self.auth
        )

    def points(self):
        return User.objects.get(pk=self.user.pk).points

    def test_update_profile_refuses_client_supplied_points(self):
        """The original vulnerability: naming your own total."""
        res = self.client.post(
            "/api/update-profile/",
            {"points": 999_999_999},
            content_type="application/json",
            **self.auth,
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.points(), 0)

    def test_update_profile_still_updates_username(self):
        res = self.client.post(
            "/api/update-profile/",
            {"username": "NewName"},
            content_type="application/json",
            **self.auth,
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(User.objects.get(pk=self.user.pk).username, "NewName")

    def test_finishing_a_game_awards_its_score(self):
        res = self._finish(score=250)
        self.assertEqual(res.json()["awarded"], 250 + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), 350)
        # The award is backed by an audit row.
        self.assertEqual(GameSession.objects.filter(user=self.user, score=250, awarded=350).count(), 1)

    def test_a_friends_shared_round_is_logged_and_adds_no_points(self):
        for _ in range(2):
            res = self._finish(game="series-winner", mode="challenge", score=200, difficulty="hard")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["awarded"], 0)
        self.assertEqual(self.points(), 0)
        rows = GameSession.objects.filter(user=self.user, mode="challenge", score=200, awarded=0, difficulty="hard")
        self.assertEqual(rows.count(), 2)
        # It does not use up the first-game bonus of the day either.
        self.assertEqual(self._finish(game="series-winner", score=100).json()["awarded"], 100 + FIRST_GAME_BONUS)

    def test_difficulty_is_stored_on_the_credited_row_and_changes_no_points(self):
        res = self._finish(game="tictactoe", score=100, difficulty="hard")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(GameSession.objects.get(user=self.user).difficulty, "hard")
        # The same play by a second account, without the field, is paid the same.
        other = User.objects.create_user(username="Other", email="other@example.com", password="Str0ng!Passw0rd")
        tokens = self.client.post(
            "/api/login/", {"id": "other@example.com", "password": "Str0ng!Passw0rd"}, content_type="application/json"
        ).json()
        plain = self.client.post(
            "/trivia/log-session/", {"game": "tictactoe", "mode": "single", "score": 100, "duration_ms": 5000},
            content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {tokens['access']}",
        )
        self.assertEqual(res.json()["awarded"], plain.json()["awarded"])
        self.assertGreater(plain.json()["awarded"], 0)
        self.assertEqual(GameSession.objects.get(user=other).difficulty, "")

    def test_response_carries_the_receipt(self):
        res = self._finish(score=250).json()
        self.assertEqual(res["rank_up"], {"from": "Rookie", "to": "Role Player"})
        self.assertEqual(res["progress"]["rank"], "Role Player")
        self.assertEqual(res["streak"]["days"], 1)
        self.assertEqual(res["first_game_bonus"], FIRST_GAME_BONUS)

    def test_inflated_score_is_clamped(self):
        res = self._finish(score=999_999_999)
        self.assertEqual(res.json()["awarded"], cap_for("wordle", "single") + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), 600)

    def test_who_would_win_is_capped_at_its_own_ceiling(self):
        res = self._finish(game="who-would-win", score=999)
        self.assertEqual(res.json()["awarded"], 100 + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), 200)

    def test_who_would_win_honest_max_is_awarded_in_full(self):
        res = self._finish(game="who-would-win", score=100)
        self.assertEqual(res.json()["awarded"], 100 + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), 200)

    def test_unknown_game_is_logged_but_awarded_nothing(self):
        """LC-GAMEDATA-02: an unknown or hidden id used to be credited DEFAULT_MAX_POINTS."""
        res = self._finish(game="lc-no-such-game", score=1_000_000)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["awarded"], 0)
        self.assertEqual(self.points(), 0)
        self.assertEqual(
            GameSession.objects.filter(user=self.user, game="lc-no-such-game", score=0, awarded=0).count(), 1
        )

    def test_hidden_game_is_awarded_nothing(self):
        res = self._finish(game="heatmap", score=300)
        self.assertEqual(res.json()["awarded"], 0)
        self.assertEqual(self.points(), 0)

    def test_classic_game_is_credited_its_cap(self):
        cap = cap_for("series-winner", "single")
        res = self._finish(game="series-winner", score=10**6)
        self.assertEqual(res.json()["awarded"], cap + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), cap + FIRST_GAME_BONUS)

    def test_unknown_game_does_not_eat_the_first_game_bonus(self):
        self._finish(game="lc-no-such-game", score=300)
        res = self._finish(score=250)
        self.assertEqual(res.json()["awarded"], 250 + FIRST_GAME_BONUS)
        self.assertEqual(self.points(), 350)

    def test_multiplayer_results_award_nothing(self):
        """AUTH-7: a win or loss online never touches account points."""
        res = self._finish(mode="match", score=300)
        self.assertEqual(res.json()["awarded"], 0)
        self.assertEqual(self.points(), 0)

    def test_guests_are_awarded_nothing_but_still_logged(self):
        res = Client().post(
            "/trivia/log-session/",
            {"game": "wordle", "mode": "single", "score": 100, "duration_ms": 900},
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["awarded"], 0)
        self.assertEqual(GameSession.objects.filter(user=None, score=100).count(), 1)

    def test_non_numeric_score_does_not_error(self):
        res = self._finish(score="lots")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["awarded"], 0)

    def test_score_submission_is_rate_limited(self):
        """AUTH-10: bounds how fast a forged score can be replayed."""
        codes = [self._finish(score=1).status_code for _ in range(62)]
        self.assertIn(429, codes, "score submission must be throttled")
        self.assertEqual(codes.count(200), 60)


class LoginThrottleTests(TestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_user(
            username="Victim", email="victim@example.com", password="Str0ng!Passw0rd"
        )

    def tearDown(self):
        cache.clear()

    def test_password_guessing_is_throttled(self):
        client = Client()
        codes = [
            client.post(
                "/api/login/",
                {"id": "victim@example.com", "password": f"guess{i}"},
                content_type="application/json",
            ).status_code
            for i in range(33)
        ]
        self.assertEqual(codes.count(401), 30)
        self.assertIn(429, codes)

    def test_a_normal_login_is_unaffected(self):
        res = Client().post(
            "/api/login/",
            {"id": "victim@example.com", "password": "Str0ng!Passw0rd"},
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200)


@override_settings(MULTIPLAYER_SHARED_SECRET="relay-key")
class MultiplayerResultTests(TestCase):
    """Online matches are credited only through the relay's authenticated call (AUTH-7)."""

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user(username="Ann", email="ann@example.com", password="Str0ng!Passw0rd")
        self.b = User.objects.create_user(username="Bob", email="bob@example.com", password="Str0ng!Passw0rd")
        self.client = Client()

    def _post(self, body, key="relay-key"):
        headers = {"HTTP_X_RELAY_KEY": key} if key is not None else {}
        return self.client.post("/trivia/multiplayer-result/", body, content_type="application/json", **headers)

    def _body(self, **overrides):
        body = {"game": "wordle", "mode": "match", "results": [
            {"public_id": self.a.public_id, "score": 200, "duration_ms": 9000},
            {"public_id": self.b.public_id, "score": 50, "duration_ms": 12000},
        ]}
        body.update(overrides)
        return body

    def points(self, user):
        return User.objects.get(pk=user.pk).points

    def test_credits_every_player_and_logs_sessions(self):
        res = self._post(self._body())
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.points(self.a), 300)
        self.assertEqual(self.points(self.b), 150)
        self.assertEqual(GameSession.objects.filter(mode="match").count(), 2)
        awarded = {r["public_id"]: r["awarded"] for r in res.json()["results"]}
        self.assertEqual(awarded, {self.a.public_id: 300, self.b.public_id: 150})

    def test_rows_carry_the_receipt_for_the_relay(self):
        row = self._post(self._body()).json()["results"][0]
        for key in ("awarded", "points", "rank", "rank_up", "progress", "streak"):
            self.assertIn(key, row)

    def test_wrong_or_missing_key_is_refused(self):
        self.assertEqual(self._post(self._body(), key="nope").status_code, 403)
        self.assertEqual(self._post(self._body(), key=None).status_code, 403)
        self.assertEqual(self.points(self.a), 0)

    @override_settings(MULTIPLAYER_SHARED_SECRET=None)
    def test_unconfigured_secret_refuses_everything(self):
        self.assertEqual(self._post(self._body(), key="").status_code, 403)

    def test_a_signed_in_browser_cannot_credit_itself(self):
        tokens = self.client.post(
            "/api/login/", {"id": "ann@example.com", "password": "Str0ng!Passw0rd"}, content_type="application/json"
        ).json()
        res = self.client.post(
            "/trivia/multiplayer-result/", self._body(), content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {tokens['access']}",
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(self.points(self.a), 0)

    def test_scores_are_clamped_and_banned_players_skipped(self):
        User.objects.filter(pk=self.b.pk).update(banned_at=timezone.now())
        body = self._body(results=[
            {"public_id": self.a.public_id, "score": 10**9},
            {"public_id": self.b.public_id, "score": 100},
            {"public_id": "NOBODY", "score": 100},
        ])
        res = self._post(body)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.points(self.a), cap_for("wordle", "match") + FIRST_GAME_BONUS)
        self.assertEqual(self.points(self.b), 0)
        self.assertEqual(len(res.json()["results"]), 1)

    def test_friend_rooms_log_but_never_credit(self):
        res = self._post(self._body(mode="friend"))
        self.assertEqual(res.status_code, 200)
        self.assertEqual((self.points(self.a), self.points(self.b)), (0, 0))
        self.assertEqual(list(GameSession.objects.filter(mode="friend").values_list("awarded", flat=True)), [0, 0])
        row = res.json()["results"][0]
        self.assertEqual(row, {"public_id": self.a.public_id, "awarded": 0, "points": 0, "rank": "Rookie", "rank_up": None})
        self.assertEqual(User.objects.get(pk=self.a.pk).active_days, 0)

    def test_match_rows_store_the_level_when_the_payload_carries_one(self):
        self.assertEqual(self._post(self._body(difficulty="easy")).status_code, 200)
        self.assertEqual(list(GameSession.objects.filter(mode="match").values_list("difficulty", flat=True)), ["easy", "easy"])

    def test_friend_rows_store_the_level_when_the_payload_carries_one(self):
        self.assertEqual(self._post(self._body(mode="friend", difficulty="easy")).status_code, 200)
        self.assertEqual(list(GameSession.objects.filter(mode="friend").values_list("difficulty", flat=True)), ["easy", "easy"])

    def test_a_bad_or_missing_level_is_stored_empty(self):
        for mode in ("match", "friend"):
            GameSession.objects.all().delete()
            for extra in ({"difficulty": "extreme"}, {"difficulty": 3}, {}):
                self.assertEqual(self._post(self._body(mode=mode, **extra)).status_code, 200)
            self.assertEqual(set(GameSession.objects.values_list("difficulty", flat=True)), {""})

    def test_bad_mode_and_oversized_results_are_400(self):
        self.assertEqual(self._post(self._body(mode="single")).status_code, 400)
        self.assertEqual(self._post(self._body(results=[{}] * 9)).status_code, 400)
