import datetime
import json
import os
from io import StringIO

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from trivia.data_pipeline.validate import validate_pool
from trivia.models import FanFavoritesQuestion, GameSession, GuessLog, RollupWatermark
from trivia.utils.fan_favorites import (
    LIVE_STANDINGS_MIN_GUESSES,
    MAX_SHOWN,
    live_standings,
    load_seed,
    player_guesses,
    published_board,
    refresh_live_standings,
)
from users.retention import GUESS_LOG_DAYS, prune_personal_data


def _answers(n=6, prefix="Player"):
    return [
        {"answer": f"{prefix} {i}", "count": 40 - i, "aliases": []} for i in range(n)
    ]


class FanFavoritesEndpointTests(TestCase):
    def test_empty_db_serves_seed_fallback(self):
        res = self.client.get(reverse("fan-favorites"))
        self.assertEqual(res.status_code, 200)
        series = res.json()["series"]
        self.assertEqual(len(series), 1)
        q = series[0]
        self.assertTrue(q["qid"])
        self.assertTrue(q["prompt"])
        self.assertGreaterEqual(len(q["answers"]), 6)
        for a in q["answers"]:
            self.assertIn("answer", a)
            self.assertIn("count", a)

    def test_db_question_is_served(self):
        FanFavoritesQuestion.objects.create(
            qid="ff-test", prompt="Name a test player", survey_date="2026-07-01",
            answers=_answers(),
        )
        res = self.client.get(reverse("fan-favorites"))
        self.assertEqual(res.status_code, 200)
        q = res.json()["series"][0]
        self.assertEqual(q["qid"], "ff-test")
        self.assertEqual(q["survey_date"], "2026-07-01")
        self.assertEqual(len(q["answers"]), 6)


class LogGuessesEndpointTests(TestCase):
    def _post(self, body):
        return self.client.post(
            reverse("log-guesses"), json.dumps(body), content_type="application/json"
        )

    def test_creates_rows(self):
        res = self._post({
            "game": "fan-favorites",
            "entries": [
                {"question_id": "ff-001", "answer": "LeBron James",
                 "correct": True, "elapsed_ms": 1200},
                {"question_id": "ff-001", "answer": "Zzz Wrong", "correct": False},
            ],
        })
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["logged"], 2)
        self.assertEqual(GuessLog.objects.count(), 2)
        row = GuessLog.objects.get(answer="LeBron James")
        self.assertTrue(row.correct)
        self.assertEqual(row.elapsed_ms, 1200)
        self.assertIsNone(row.user)

    def test_caps_entries_at_100(self):
        entries = [{"answer": f"a{i}"} for i in range(150)]
        res = self._post({"game": "wordle", "entries": entries})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["logged"], 100)
        self.assertEqual(GuessLog.objects.count(), 100)

    def test_missing_game_is_400(self):
        res = self._post({"entries": [{"answer": "x"}]})
        self.assertEqual(res.status_code, 400)
        res = self._post({"game": "", "entries": [{"answer": "x"}]})
        self.assertEqual(res.status_code, 400)

    def test_junk_entries_are_skipped_not_500(self):
        res = self._post({
            "game": "fan-favorites",
            "entries": [
                "not-a-dict", 42, None,
                {"answer": ""}, {"answer": "   "}, {"no_answer": True},
                {"answer": "Good One", "elapsed_ms": "junk"},
                {"answer": "Neg Time", "elapsed_ms": -5},
            ],
        })
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["logged"], 2)
        self.assertIsNone(GuessLog.objects.get(answer="Good One").elapsed_ms)
        self.assertIsNone(GuessLog.objects.get(answer="Neg Time").elapsed_ms)

    def test_entries_must_be_a_list(self):
        res = self._post({"game": "wordle", "entries": "nope"})
        self.assertEqual(res.status_code, 400)


class LogSessionEndpointTests(TestCase):
    def _post(self, body):
        return self.client.post(
            reverse("log-session"), json.dumps(body), content_type="application/json"
        )

    def test_creates_session(self):
        res = self._post({
            "game": "fan-favorites", "mode": "match", "score": 200,
            "duration_ms": 61_000,
        })
        self.assertEqual(res.status_code, 200)
        s = GameSession.objects.get()
        self.assertEqual(s.game, "fan-favorites")
        self.assertEqual(s.mode, "match")
        self.assertEqual(s.score, 200)
        self.assertEqual(s.duration_ms, 61_000)
        self.assertIsNone(s.user)

    def test_clamps_score_and_duration(self):
        res = self._post({
            "game": "wordle", "mode": "bogus", "score": -50,
            "duration_ms": 999_999_999_999,
        })
        self.assertEqual(res.status_code, 200)
        s = GameSession.objects.get()
        self.assertEqual(s.mode, "single")  # unknown mode falls back
        self.assertEqual(s.score, 0)
        self.assertEqual(s.duration_ms, 86_400_000)

    def test_junk_score_and_duration_default_to_zero(self):
        res = self._post({"game": "wordle", "score": "junk", "duration_ms": None})
        self.assertEqual(res.status_code, 200)
        s = GameSession.objects.get()
        self.assertEqual(s.score, 0)
        self.assertEqual(s.duration_ms, 0)

    def test_difficulty_is_stored(self):
        res = self._post({"game": "tictactoe", "score": 100, "difficulty": "hard"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(GameSession.objects.get().difficulty, "hard")

    def test_unknown_difficulty_is_stored_empty(self):
        res = self._post({"game": "tictactoe", "score": 100, "difficulty": "extreme"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(GameSession.objects.get().difficulty, "")

    def test_missing_difficulty_is_stored_empty(self):
        res = self._post({"game": "tictactoe", "score": 100})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(GameSession.objects.get().difficulty, "")

    def test_difficulty_is_normalised_for_case_and_padding(self):
        self._post({"game": "tictactoe", "score": 1, "difficulty": "HARD"})
        self._post({"game": "tictactoe", "score": 2, "difficulty": " medium "})
        stored = dict(GameSession.objects.values_list("score", "difficulty"))
        self.assertEqual(stored, {1: "hard", 2: "medium"})

    def test_non_string_difficulty_is_stored_empty_and_never_an_error(self):
        for bad in (5, ["hard"], None, {"level": "hard"}, "x" * 500):
            GameSession.objects.all().delete()
            res = self._post({"game": "tictactoe", "score": 100, "difficulty": bad})
            self.assertEqual(res.status_code, 200, bad)
            self.assertEqual(GameSession.objects.get().difficulty, "", bad)

    def test_missing_game_is_400(self):
        res = self._post({"score": 100})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(GameSession.objects.count(), 0)


class SeedLoaderTests(TestCase):
    def test_load_seed_returns_40_normalized_questions(self):
        seed = load_seed()
        self.assertEqual(len(seed), 40)
        for q in seed:
            self.assertTrue(q["qid"])
            self.assertTrue(q["prompt"])
            self.assertIn("survey_date", q)
            self.assertGreaterEqual(len(q["answers"]), 6)


class SeedCommandTests(TestCase):
    def test_seed_command_writes_category(self):
        call_command("seed_fan_favorites")
        self.assertEqual(FanFavoritesQuestion.objects.get(qid="ff-002").category, "team")
        self.assertEqual(FanFavoritesQuestion.objects.get(qid="ff-001").category, "player")


class RefreshLiveStandingsTests(TestCase):
    def _seed_question(self):
        return FanFavoritesQuestion.objects.create(
            qid="ff-live", prompt="Name a live player", answers=_answers(),
        )

    def _log(self, answer, n):
        GuessLog.objects.bulk_create([
            GuessLog(game="fan-favorites", question_id="ff-live",
                     answer=answer, correct=True)
            for _ in range(n)
        ])

    def test_reranks_once_threshold_reached(self):
        q = self._seed_question()
        # Skew the guesses hard toward the last-ranked seed answer.
        self._log("Player 5", 400)
        self._log("Player 0", 100)
        self.assertGreaterEqual(GuessLog.objects.count(), LIVE_STANDINGS_MIN_GUESSES)
        updated = refresh_live_standings()
        self.assertEqual(updated, 1)
        q.refresh_from_db()
        self.assertEqual(q.answers[0]["answer"], "Player 5")
        self.assertEqual(q.answers[0]["count"], 80)  # 400/500 -> /100 scale
        self.assertEqual(q.answers[1]["answer"], "Player 0")
        self.assertEqual(q.answers[1]["count"], 20)

    def test_below_threshold_is_untouched(self):
        q = self._seed_question()
        before = q.answers
        self._log("Player 5", LIVE_STANDINGS_MIN_GUESSES - 1)
        updated = refresh_live_standings()
        self.assertEqual(updated, 0)
        q.refresh_from_db()
        self.assertEqual(q.answers, before)

    def test_only_correct_guesses_count(self):
        q = self._seed_question()
        before = q.answers
        GuessLog.objects.bulk_create([
            GuessLog(game="fan-favorites", question_id="ff-live",
                     answer="Player 5", correct=False)
            for _ in range(LIVE_STANDINGS_MIN_GUESSES)
        ])
        self.assertEqual(refresh_live_standings(), 0)
        q.refresh_from_db()
        self.assertEqual(q.answers, before)


class LiveStandingsRollupTests(TestCase):
    """live_standings() counts the roll-ups plus the raw rows above the watermark, so
    rollup_answers followed by the 30-day prune never changes a board."""

    OLD = GUESS_LOG_DAYS + 5  # days back: old enough for the prune once rolled up

    def _seed_question(self, qid="ff-live"):
        return FanFavoritesQuestion.objects.create(
            qid=qid, prompt="Name a live player", answers=_answers(),
        )

    def _log(self, answer, n, days_ago=OLD, qid="ff-live", correct=True):
        first = GuessLog.objects.order_by("-id").values_list("id", flat=True).first() or 0
        GuessLog.objects.bulk_create([
            GuessLog(game="fan-favorites", question_id=qid, answer=answer, correct=correct)
            for _ in range(n)
        ])
        # created_at is auto_now_add: back-date the rows just inserted.
        GuessLog.objects.filter(id__gt=first).update(
            created_at=timezone.now() - datetime.timedelta(days=days_ago)
        )

    def _rollup_then_prune(self):
        call_command("rollup_answers", stdout=StringIO())
        return prune_personal_data()["guess_logs"]

    def test_same_board_before_and_after_rollup_and_prune(self):
        q = self._seed_question()
        self._log("Player 5", 300)
        self._log("Player 2", 150)
        self._log("Player 0", 53)
        self._log("Player 3", 7, days_ago=1)  # young: rolled up, but kept raw by the prune
        self._log("Player 1", 40, correct=False)  # wrong answers never count
        before = live_standings(q)
        self.assertIsNotNone(before)
        self.assertEqual(self._rollup_then_prune(), 543)
        self.assertEqual(GuessLog.objects.count(), 7)
        self.assertEqual(live_standings(q), before)
        self.assertEqual(
            [(a["answer"], a["count"]) for a in before],
            [("Player 5", 59), ("Player 2", 29), ("Player 0", 10), ("Player 3", 1),
             ("Player 1", 0), ("Player 4", 0)],
        )

    def test_threshold_counts_rolled_up_and_raw_together(self):
        q = self._seed_question()
        self._log("Player 4", 400)
        self._rollup_then_prune()
        self.assertFalse(GuessLog.objects.exists())
        self._log("Player 0", 99, days_ago=0)  # above the watermark: raw, not rolled yet
        self.assertGreater(
            GuessLog.objects.order_by("id").first().pk,
            RollupWatermark.objects.get(name="guess_log").last_id,
        )
        self.assertIsNone(live_standings(q))  # 400 + 99 = one short
        self._log("Player 0", 1, days_ago=0)
        board = live_standings(q)  # 400 + 100 reaches the threshold
        self.assertEqual(
            [(a["answer"], a["count"]) for a in board][:2], [("Player 4", 80), ("Player 0", 20)]
        )

    def test_a_board_reachable_only_through_the_rollup_survives_the_prune(self):
        q = self._seed_question()
        other = self._seed_question(qid="ff-other")
        self._log("Player 3", LIVE_STANDINGS_MIN_GUESSES)
        self._log("Player 3", 10, qid="ff-other")
        before, other_before = live_standings(q), live_standings(other)
        self._rollup_then_prune()
        self.assertFalse(GuessLog.objects.exists())  # every raw row is gone...
        self.assertEqual(live_standings(q), before)  # ...and the board is unchanged
        self.assertEqual(before[0], {"answer": "Player 3", "count": 100, "aliases": []})
        self.assertIsNone(other_before)
        self.assertIsNone(live_standings(other))
        self.assertEqual(refresh_live_standings(), 1)
        q.refresh_from_db()
        self.assertEqual(q.answers, before)

    def test_off_board_answers_do_not_count_toward_the_threshold(self):
        q = self._seed_question()
        self._log("Player 0", 400)
        self._log("Not On Board", 300)
        self._rollup_then_prune()
        self.assertFalse(GuessLog.objects.exists())
        self._log("Player 0", 99, days_ago=0)
        self._log("Another Stray", 200, days_ago=0)
        self.assertIsNone(live_standings(q))  # 499 on the board, rolled up and raw
        self.assertEqual(refresh_live_standings(), 0)
        self._log("Player 0", 1, days_ago=0)
        board = live_standings(q)
        self.assertEqual((board[0]["answer"], board[0]["count"]), ("Player 0", 100))
        self.assertEqual(
            sorted(a["answer"] for a in board), [a["answer"] for a in _answers()]
        )

    def test_only_an_on_board_answer_changes_the_board(self):
        q = self._seed_question()
        self._log("Player 0", 400, days_ago=0)
        self._log("Player 1", 100, days_ago=0)
        before = live_standings(q)
        # 100 rows: a single stray would be hidden by the rounding.
        self._log("Not On Board", 100, days_ago=0)
        self._log("player 2", 1, days_ago=0)  # different case: not the board's answer
        self.assertEqual(live_standings(q), before)
        self._log("Player 2", 1, days_ago=0)
        old = {a["answer"]: a["count"] for a in before}
        new = {a["answer"]: a["count"] for a in live_standings(q)}
        self.assertEqual((old["Player 2"], new["Player 2"]), (0, 1))
        self.assertEqual((new["Player 0"], new["Player 1"]), (80, 20))


class FanFavoritesValidateTests(TestCase):
    def test_bundled_pool_is_valid(self):
        path = os.path.join(
            settings.BASE_DIR, "trivia", "data", "fan-favorites.json"
        )
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(validate_pool("fan-favorites", data), [])

    def test_five_answers_is_rejected(self):
        bad = [{"qid": "ff-bad", "prompt": "Name someone", "answers": _answers(5)}]
        self.assertTrue(validate_pool("fan-favorites", bad))

    def test_missing_qid_is_rejected(self):
        bad = [{"prompt": "Name someone", "answers": _answers()}]
        self.assertTrue(validate_pool("fan-favorites", bad))

    def test_nine_answers_is_rejected(self):
        bad = [{"qid": "ff-bad", "prompt": "Name someone", "answers": _answers(9)}]
        self.assertTrue(validate_pool("fan-favorites", bad))


class PublishedBoardTests(TestCase):
    """At most 8 answers on a board, 6 when the 7th and 8th are not popular (owner, 2026-12-31)."""

    def _row(self, counts):
        return {"qid": "ff-x", "prompt": "Name someone", "answers": [
            {"answer": f"Player {i}", "count": c, "aliases": [f"p{i}"]} for i, c in enumerate(counts)]}

    def test_a_list_of_up_to_eight_is_the_board(self):
        row = self._row([30, 20, 15, 12, 10, 7, 4, 2])
        self.assertEqual(published_board(row), row)

    def test_a_longer_list_keeps_six_and_popular_sevenths_and_eighths(self):
        for counts, n in (([20, 18, 16, 14, 12, 10, 5, 3, 2], 6), ([18, 16, 14, 12, 11, 10, 8, 6, 5], 7),
                          ([15, 14, 13, 12, 11, 10, 9, 8, 8], 8)):
            board = published_board(self._row(counts))
            self.assertEqual([a["count"] for a in board["answers"]], counts[:n])
            self.assertEqual([a["answer"] for a in board["also"]], [f"Player {i}" for i in range(n, 9)])
            self.assertEqual(board["also"][0]["aliases"], [f"p{n}"])

    def test_real_guesses_can_put_an_answer_on_the_board(self):
        row = self._row([20, 18, 16, 14, 12, 7, 5, 4, 4])
        board = published_board(row, {"Player 8": 4})
        self.assertEqual([a["answer"] for a in board["answers"]][-1], "Player 8")
        self.assertIn("Player 5", [a["answer"] for a in board["also"]])

    def test_player_guesses_leave_out_admins_and_wrong_answers(self):
        admin = get_user_model().objects.create_user(username="boss", email="b@x.test", password="x", is_staff=True)
        for user, correct in ((None, True), (None, False), (admin, True)):
            GuessLog.objects.create(game="fan-favorites", question_id="ff-x", answer="A", correct=correct, user=user)
        self.assertEqual(player_guesses(), {"ff-x": {"A": 1}})

    def test_a_typed_short_form_counts_unless_another_answer_has_the_word(self):
        def board(*names):
            return published_board({"qid": "x", "prompt": "p", "answers": [
                {"answer": n, "count": 1, "aliases": []} for n in names]})["answers"][0]["aliases"]
        self.assertEqual(board("Kobe Bryant", "Tim Duncan"), ["kobe"])
        self.assertEqual(board("Kobe Bryant", "Kobe Brown"), [])

    def test_every_seed_board_fits(self):
        for q in load_seed():
            self.assertLessEqual(len(published_board(q)["answers"]), MAX_SHOWN)
