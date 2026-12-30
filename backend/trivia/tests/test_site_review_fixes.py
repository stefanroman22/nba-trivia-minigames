"""Regression tests for the site review of 2026-12-07 (S-01) and the games reviews (C-02, C-19, A-27).

S-01: online rounds were credited without any bound, so two accounts paired with each other could farm the
board through the relay while solo play is throttled at 60 submissions an hour.
C-02: a daily Wordle started before Paris midnight and finished after it was credited to the next day, and
that day's own Wordle then paid 0.
C-19: the relay's results credited hidden games, which log_session already refuses.
A-27: a second solo Contexto of the same day must pay 0 (already true; kept here as a guard).
"""
import datetime
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db.models import QuerySet
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from trivia import awarding
from trivia.models import GameSession, GuessLog, WordleDailyWord
from trivia.wordle_daily import CET

User = get_user_model()
DAY = datetime.date(2026, 10, 16)  # a Friday


def _paris(day, hour, minute=0):
    return datetime.datetime.combine(day, datetime.time(hour, minute), tzinfo=CET).astimezone(datetime.timezone.utc)


@override_settings(MULTIPLAYER_SHARED_SECRET="relay-key")
class MatchCreditBoundTests(TestCase):
    """S-01: at most MATCH_CREDITS_PER_HOUR paying online rounds per account in any rolling hour."""

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user(username="Ann", email="ann@example.com", password="x")
        self.b = User.objects.create_user(username="Bob", email="bob@example.com", password="x")
        self.client = APIClient()

    def _round(self, *players, game="series-winner", score=100):
        body = {"game": game, "mode": "match",
                "results": [{"public_id": p.public_id, "score": score, "duration_ms": 30_000} for p in players]}
        res = self.client.post("/trivia/multiplayer-result/", body, format="json", HTTP_X_RELAY_KEY="relay-key")
        self.assertEqual(res.status_code, 200)
        return {r["public_id"]: r for r in res.json()["results"]}

    def test_the_bound_is_the_solo_bound(self):
        self.assertEqual(awarding.MATCH_CREDITS_PER_HOUR, 60)

    def test_rounds_past_the_hourly_bound_are_logged_and_pay_nothing(self):
        for _ in range(awarding.MATCH_CREDITS_PER_HOUR):
            self.assertGreater(self._round(self.a, self.b)[self.a.public_id]["awarded"], 0)
        before = User.objects.get(pk=self.a.pk).points
        row = self._round(self.a, self.b)[self.a.public_id]
        self.assertEqual(row["awarded"], 0)
        self.assertEqual(row["points"], before)
        self.assertEqual(User.objects.get(pk=self.a.pk).points, before)
        # Still recorded, with its score.
        last = GameSession.objects.filter(user=self.a, mode="match").latest("id")
        self.assertEqual((last.score, last.awarded), (100, 0))
        self.assertEqual(GameSession.objects.filter(user=self.a, mode="match").count(), awarding.MATCH_CREDITS_PER_HOUR + 1)

    def test_the_bound_is_per_account(self):
        for _ in range(awarding.MATCH_CREDITS_PER_HOUR):
            self._round(self.a)
        self.assertEqual(self._round(self.a)[self.a.public_id]["awarded"], 0)
        self.assertGreater(self._round(self.b)[self.b.public_id]["awarded"], 0)

    def test_zero_score_rounds_do_not_use_up_the_bound(self):
        for _ in range(awarding.MATCH_CREDITS_PER_HOUR):
            self._round(self.a, score=0)
        self.assertGreater(self._round(self.a)[self.a.public_id]["awarded"], 0)

    def test_the_window_rolls(self):
        start = _paris(DAY, 12)
        with patch("django.utils.timezone.now", return_value=start):
            for _ in range(awarding.MATCH_CREDITS_PER_HOUR):
                self._round(self.a)
            self.assertEqual(self._round(self.a)[self.a.public_id]["awarded"], 0)
        with patch("django.utils.timezone.now", return_value=start + datetime.timedelta(minutes=61)):
            self.assertGreater(self._round(self.a)[self.a.public_id]["awarded"], 0)

    def test_solo_play_is_not_counted_against_the_online_bound(self):
        for _ in range(awarding.MATCH_CREDITS_PER_HOUR):
            awarding.award(self.a, "series-winner", "single", 100, 5_000)
        self.assertGreater(self._round(self.a)[self.a.public_id]["awarded"], 0)


@override_settings(MULTIPLAYER_SHARED_SECRET="relay-key")
class HiddenGameMatchTests(TestCase):
    """C-19: a 1v1 round of a hidden game is logged with score 0 and credits nothing, as in log_session."""

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user(username="Ann", email="ann@example.com", password="x")

    def _post(self, game, mode="match"):
        body = {"game": game, "mode": mode, "results": [{"public_id": self.a.public_id, "score": 200}]}
        return APIClient().post("/trivia/multiplayer-result/", body, format="json", HTTP_X_RELAY_KEY="relay-key")

    def test_hidden_and_unknown_games_credit_nothing(self):
        for game in ("heatmap", "pack-five", "no-such-game"):
            res = self._post(game)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["results"][0]["awarded"], 0, game)
        self.assertEqual(User.objects.get(pk=self.a.pk).points, 0)
        self.assertEqual(set(GameSession.objects.values_list("score", "awarded")), {(0, 0)})

    def test_a_visible_game_still_credits(self):
        self.assertEqual(self._post("career-path").json()["results"][0]["awarded"], 200 + awarding.FIRST_GAME_BONUS)

    def test_friend_rooms_keep_logging_their_score(self):
        self._post("imposter", mode="friend")
        self.assertEqual(list(GameSession.objects.values_list("mode", "awarded")), [("friend", 0)])


class ClaimedPlayDayTests(TestCase):
    """C-02: which day a solo daily play may be credited to."""

    def claimed(self, raw, now):
        with patch("django.utils.timezone.now", return_value=now):
            return awarding.claimed_play_day(raw, today=now.astimezone(CET).date())

    def test_yesterday_is_accepted_shortly_after_midnight(self):
        self.assertEqual(self.claimed(DAY.isoformat(), _paris(DAY + datetime.timedelta(days=1), 0, 10)), DAY)

    def test_yesterday_after_the_grace_counts_as_today(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        late = _paris(tomorrow, 0) + awarding.DAILY_CLAIM_GRACE + datetime.timedelta(minutes=1)
        self.assertEqual(self.claimed(DAY.isoformat(), late), tomorrow)

    def test_anything_else_counts_as_today(self):
        now = _paris(DAY, 0, 10)
        for raw in (None, "", "garbage", "2026-13-40", (DAY - datetime.timedelta(days=2)).isoformat(),
                    (DAY + datetime.timedelta(days=1)).isoformat(), DAY.isoformat(), 20261016):
            self.assertEqual(self.claimed(raw, now), DAY, raw)


class DailyPlayAcrossMidnightTests(TestCase):
    """C-02 end to end: daily-play names the day, log-session credits the play to it, and that day's
    once-a-day rule (not the finish day's) decides; A-27: a second credited play of one day pays 0."""

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(username="Ann", email="ann@example.com", password="x")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _finish(self, now, game="wordle", score=300, day=None):
        body = {"game": game, "mode": "single", "score": score, "duration_ms": 120_000}
        if day is not None:
            body["day"] = day.isoformat()
        today = now.astimezone(CET).date()
        with patch("django.utils.timezone.now", return_value=now), patch("trivia.awarding.cet_today", return_value=today):
            res = self.client.post("/trivia/log-session/", body, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.json()

    def test_wordle_daily_play_names_its_day(self):
        with patch("trivia.wordle_daily.cet_today", return_value=DAY):
            WordleDailyWord.objects.create(date=DAY, word="DUNKS")
            res = self.client.post("/trivia/wordle/daily-play/", {"device_id": "dev-1"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["day"], DAY.isoformat())
        self.assertEqual(res.json()["series"], ["DUNKS"])

    def test_a_wordle_finished_after_midnight_counts_for_its_day_and_the_next_day_still_scores(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        crossing = self._finish(_paris(tomorrow, 0, 5), day=DAY)
        self.assertEqual(crossing["base"], 300)
        self.assertEqual(GameSession.objects.get().play_day, DAY)
        # The next day's own Wordle pays in full (it paid 0 before the fix).
        own = self._finish(_paris(tomorrow, 12), score=400, day=tomorrow)
        self.assertEqual(own["base"], 400)

    def test_one_claimed_day_never_scores_twice(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        self._finish(_paris(tomorrow, 0, 5), day=DAY)
        again = self._finish(_paris(tomorrow, 0, 20), score=500, day=DAY)
        self.assertEqual((again["base"], again["awarded"]), (0, 0))

    def test_a_stale_claim_counts_as_today(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        self._finish(_paris(tomorrow, 9), day=DAY)  # past the grace: credited to tomorrow
        self.assertEqual(GameSession.objects.get().play_day, tomorrow)
        self.assertEqual(self._finish(_paris(tomorrow, 12), day=tomorrow)["base"], 0)

    def test_a_play_with_no_day_counts_for_today(self):
        self._finish(_paris(DAY, 12))
        self.assertEqual(GameSession.objects.get().play_day, DAY)
        self.assertEqual(self._finish(_paris(DAY, 13), day=DAY)["base"], 0)

    def test_rows_without_a_play_day_still_count_for_the_day_they_finished(self):
        GameSession.objects.create(user=self.user, game="wordle", mode="single", score=300, awarded=400)
        GameSession.objects.update(finished_at=_paris(DAY, 9))
        self.assertEqual(self._finish(_paris(DAY, 12), day=DAY)["base"], 0)

    def test_contexto_follows_the_same_rule(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        self.assertEqual(self._finish(_paris(tomorrow, 0, 30), game="contexto", score=350, day=DAY)["base"], 350)
        self.assertEqual(self._finish(_paris(tomorrow, 12), game="contexto", score=350, day=tomorrow)["base"], 350)

    def test_a_second_solo_contexto_of_the_day_pays_nothing(self):
        """A-27 (guard: already enforced by awarding._repeat_blocked before this change)."""
        self.assertEqual(self._finish(_paris(DAY, 10), game="contexto", score=350, day=DAY)["base"], 350)
        again = self._finish(_paris(DAY, 11), game="contexto", score=350, day=DAY)
        self.assertEqual((again["base"], again["awarded"]), (0, 0))
        self.assertEqual(GameSession.objects.filter(game="contexto").count(), 2)

    def test_a_blocked_repeat_does_not_take_the_days_first_game_bonus(self):
        tomorrow = DAY + datetime.timedelta(days=1)
        self._finish(_paris(DAY, 12), day=DAY)
        self._finish(_paris(tomorrow, 0, 10), score=200, day=DAY)  # repeat for DAY, finishes tomorrow: pays 0
        r = self._finish(_paris(tomorrow, 12), game="series-winner", score=80)
        self.assertEqual(r["first_game_bonus"], awarding.FIRST_GAME_BONUS)


class DailyPlayCreditsItsClaimedDayTests(TestCase):
    """Review follow-up 2026-12-07: a daily play started before Paris midnight and finished after it credits the
    first-game bonus and the streak to its claimed day, like the session log (not to the finish day)."""

    setUp_session = DailyPlayAcrossMidnightTests.setUp
    _finish = DailyPlayAcrossMidnightTests._finish

    def setUp(self):
        self.setUp_session()
        self.tomorrow = DAY + datetime.timedelta(days=1)
        self._set_activity(DAY - datetime.timedelta(days=1), streak=3)

    def _set_activity(self, last, streak, freezes=0):
        User.objects.filter(pk=self.user.pk).update(last_active_day=last, streak_days=streak, streak_best=streak,
                                                    active_days=streak, streak_freezes=freezes)

    def _account(self):
        u = User.objects.get(pk=self.user.pk)
        return u.last_active_day, u.streak_days, u.active_days

    def test_a_play_finished_at_0001_credits_yesterdays_streak_day_once(self):
        crossing = self._finish(_paris(self.tomorrow, 0, 1), day=DAY)
        self.assertEqual(crossing["first_game_bonus"], awarding.FIRST_GAME_BONUS)
        self.assertEqual(crossing["streak"]["days"], 4)
        self.assertEqual(self._account(), (DAY, 4, 4))
        # A second daily play claimed for the same day pays no second bonus and does not count the day again.
        again = self._finish(_paris(self.tomorrow, 0, 5), game="contexto", score=350, day=DAY)
        self.assertEqual((again["base"], again["first_game_bonus"], again["streak"]["days"]), (350, 0, 4))
        self.assertEqual(self._account(), (DAY, 4, 4))

    def test_the_finish_days_first_game_still_gets_its_bonus_and_streak(self):
        self._finish(_paris(self.tomorrow, 0, 1), day=DAY)
        own = self._finish(_paris(self.tomorrow, 12), game="series-winner", score=80)
        self.assertEqual(own["first_game_bonus"], awarding.FIRST_GAME_BONUS)
        self.assertEqual(own["streak"]["days"], 5)
        self.assertEqual(self._account(), (self.tomorrow, 5, 5))

    def test_a_crossing_play_after_a_paid_game_of_its_day_pays_no_second_bonus(self):
        """The commonest honest path: a normal game on DAY (a row without play_day), then the daily Wordle
        dealt on DAY and finished at 00:01: DAY's bonus and streak step are already taken."""
        first = self._finish(_paris(DAY, 22), game="series-winner", score=80)
        self.assertEqual((first["first_game_bonus"], first["streak"]["days"]), (awarding.FIRST_GAME_BONUS, 4))
        crossing = self._finish(_paris(self.tomorrow, 0, 1), day=DAY)
        self.assertEqual(crossing["base"], 300)
        self.assertEqual(crossing["first_game_bonus"], 0)
        self.assertEqual(crossing["streak"]["days"], 4)
        self.assertEqual(self._account(), (DAY, 4, 4))

    def test_a_held_freeze_covers_the_gap_to_the_claimed_day(self):
        self._set_activity(DAY - datetime.timedelta(days=2), streak=3, freezes=1)
        crossing = self._finish(_paris(self.tomorrow, 0, 1), day=DAY)
        self.assertEqual(crossing["streak"], {"days": 4, "best": 4, "freezes": 0, "next": awarding.next_milestone(4)})
        self.assertEqual(self._account(), (DAY, 4, 4))

    def test_a_crossing_play_never_moves_the_streak_backwards(self):
        self._set_activity(self.tomorrow, streak=7)
        self._finish(_paris(self.tomorrow, 0, 1), day=DAY)
        self.assertEqual(self._account(), (self.tomorrow, 7, 7))


class WhoWouldWinVoteStuffingTests(TestCase):
    """B-08: one log-guesses request used to add up to 100 votes to one matchup's split."""

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(username="Ann", email="ann@example.com", password="x")

    def _vote(self, client, entries, ip="10.2.2.2"):
        return client.post("/trivia/log-guesses/", {"game": "who-would-win", "entries": entries},
                           format="json", REMOTE_ADDR=ip)

    def _tally(self, qid="www-001"):
        return APIClient().get("/trivia/who-would-win/tally/", {"qid": qid}).json()

    def test_a_batch_counts_once_per_matchup_and_only_a_or_b(self):
        entries = [{"question_id": "www-001", "answer": "a"}] * 50 + [
            {"question_id": "www-002", "answer": "zzz"}, {"question_id": "", "answer": "b"},
            {"question_id": "www-003", "answer": "b"},
        ]
        res = self._vote(APIClient(), entries)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"logged": 2})  # same response shape, the rows actually stored
        self.assertEqual((self._tally()["a"], self._tally("www-003")["b"]), (1, 1))

    def test_a_signed_in_account_votes_once_per_matchup(self):
        c = APIClient()
        c.force_authenticate(self.user)
        self.assertEqual(self._vote(c, [{"question_id": "www-001", "answer": "a"}]).json(), {"logged": 1})
        for _ in range(5):
            self.assertEqual(self._vote(c, [{"question_id": "www-001", "answer": "b"}]).json(), {"logged": 0})
        self.assertEqual(self._tally(), {"qid": "www-001", "a": 1, "b": 0, "total": 1})
        # Another matchup is a new vote.
        self.assertEqual(self._vote(c, [{"question_id": "www-002", "answer": "b"}]).json(), {"logged": 1})

    def test_a_signed_in_vote_holds_the_account_lock(self):
        """Two simultaneous requests of one account serialize on its row lock (Postgres; SQLite emits no FOR
        UPDATE, so the call is what this proves), and the second sees the first's vote."""
        c = APIClient()
        c.force_authenticate(self.user)
        original = QuerySet.select_for_update
        with patch.object(QuerySet, "select_for_update", autospec=True, side_effect=original) as lock:
            self.assertEqual(self._vote(c, [{"question_id": "www-001", "answer": "a"}]).json(), {"logged": 1})
            self.assertEqual(self._vote(c, [{"question_id": "www-001", "answer": "a"}]).json(), {"logged": 0})
        self.assertEqual(lock.call_count, 2)
        self.assertTrue(all(call.args[0].model is User for call in lock.call_args_list))
        self.assertEqual(GuessLog.objects.filter(game="who-would-win", question_id="www-001").count(), 1)

    def test_guests_and_other_games_take_no_lock(self):
        c = APIClient()
        c.force_authenticate(self.user)
        with patch.object(QuerySet, "select_for_update", autospec=True) as lock:
            self.assertEqual(self._vote(APIClient(), [{"question_id": "www-001", "answer": "a"}]).json(), {"logged": 1})
            c.post("/trivia/log-guesses/", {"game": "career-path", "entries": [{"question_id": "cp-1", "answer": "x"}]},
                   format="json")
        lock.assert_not_called()

    def test_guest_votes_are_capped_per_address(self):
        c = APIClient()
        codes = [self._vote(c, [{"question_id": "www-001", "answer": "a"}]).status_code for _ in range(31)]
        self.assertEqual(codes[:30], [200] * 30)
        self.assertEqual(codes[30], 429)
        self.assertEqual(self._tally()["a"], 30)
        # Other games' answers from that address are not held by the vote cap.
        res = c.post("/trivia/log-guesses/", {"game": "career-path", "entries": [{"question_id": "cp-1", "answer": "x"}]},
                     format="json", REMOTE_ADDR="10.2.2.2")
        self.assertEqual(res.status_code, 200)

    def test_other_games_still_log_whole_batches(self):
        entries = [{"question_id": "q1", "answer": f"Player {i}"} for i in range(10)]
        res = APIClient().post("/trivia/log-guesses/", {"game": "fan-favorites", "entries": entries}, format="json")
        self.assertEqual(res.json(), {"logged": 10})
