"""Wordle's words (trivia/data_static/wordle_names.json), how they repeat, and the clue
(POST /trivia/wordle/clue/ { word, guesses } -> {} | { clue } | { clue?, name, person_id })."""
import datetime
import re
import unicodedata
from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from trivia import wordle_daily
from trivia.data_pipeline.live_pool import load_dataset
from trivia.models import WordleDailyWord

DAY = datetime.date(2026, 12, 28)


def _fold(text):
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).upper()


class WordListTests(TestCase):
    def setUp(self):
        self.rows = list(wordle_daily._names().values())

    def test_a_word_is_the_last_name_of_a_real_player(self):
        players = {r["person_id"]: r for r in load_dataset()}
        for row in self.rows:
            with self.subTest(row["word"]):
                self.assertRegex(row["word"], r"^[A-Z]{5,6}$")
                self.assertEqual(_fold(row["name"]).split()[-1], row["word"])
                self.assertIn(row["word"], _fold(players[row["person_id"]]["full_name"]).split())

    def test_a_clue_names_a_team_and_years_the_player_was_there(self):
        players = {r["person_id"]: r for r in load_dataset()}
        for row in self.rows:
            with self.subTest(row["word"]):
                team, years = row["clue"].split(", ")
                self.assertRegex(years, r"^(since \d{4}|\d{4}–\d{4}( and \d{4}–\d{4})?)$")
                stints = [s for s in players[row["person_id"]]["teams"] if team in s["name"]]
                self.assertTrue(stints, f"never played for {team}")
                first, last = int(re.findall(r"\d{4}", years)[0]), int(re.findall(r"\d{4}", years)[-1])
                # The dataset counts seasons, the clue calendar years: a mid-season trade is a year apart.
                self.assertLessEqual(abs(first - stints[0]["start_year"]), 1)
                if not years.startswith("since"):
                    self.assertGreaterEqual((stints[-1]["end_year"] or 9999) + 1, last)

    def test_a_clue_never_contains_the_answer(self):
        for row in self.rows:
            self.assertNotIn(row["word"], row["clue"].upper())

    def test_the_lengths_dealt_are_one_setting(self):
        self.assertEqual({len(w) for w in wordle_daily.candidate_words()}, {5, 6})
        with patch.object(wordle_daily, "WORD_LENGTHS", (5,)):
            self.assertEqual({len(w) for w in wordle_daily.candidate_words()}, {5})

    def test_the_online_word_comes_from_the_same_list(self):
        res = self.client.get(reverse("wordle"))
        self.assertIn(res.json()["series"][0], wordle_daily.candidate_words())


class RepeatTests(TestCase):
    def setUp(self):
        for target in (patch.object(wordle_daily, "cet_today", return_value=DAY),
                       patch.object(wordle_daily, "candidate_words", return_value=["CURRY", "JAMES", "JORDAN"])):
            target.start()
            self.addCleanup(target.stop)

    def used(self, word, days_ago):
        WordleDailyWord.objects.create(date=DAY - datetime.timedelta(days=days_ago), word=word)

    def picks(self):
        return {wordle_daily._pick_word() for _ in range(60)}

    def test_a_word_returns_only_after_the_window(self):
        self.used("Curry", wordle_daily.NO_REPEAT_DAYS)  # rows from before the list are mixed case
        self.used("JAMES", wordle_daily.NO_REPEAT_DAYS + 1)
        self.assertEqual(self.picks(), {"JAMES", "JORDAN"})

    def test_with_every_word_used_the_oldest_ones_return(self):
        self.used("JORDAN", 80)
        self.used("JAMES", 2)
        self.used("CURRY", 1)
        with patch.object(wordle_daily, "OLDEST_POOL", 1):
            self.assertEqual(self.picks(), {"JORDAN"})


class ClueTests(TestCase):
    def ask(self, word, guesses):
        res = APIClient().post(reverse("wordle-clue"), {"word": word, "guesses": guesses}, format="json")
        self.assertEqual(res.status_code, 200)
        return res.json()

    def test_no_clue_before_the_third_miss(self):
        self.assertEqual(self.ask("MAXEY", ["ABOUT", "HOUSE"]), {})

    def test_the_clue_comes_with_the_third_miss_and_without_the_name(self):
        self.assertEqual(self.ask("maxey", ["ABOUT", "HOUSE", "MIGHT"]), {"clue": "76ers, since 2020"})

    def test_the_name_comes_when_the_game_is_over(self):
        self.assertEqual(self.ask("MAXEY", ["maxey"]), {"name": "Tyrese Maxey", "person_id": 1630178})
        lost = self.ask("MAXEY", ["ABOUT"] * 5)
        self.assertEqual(lost, {"clue": "76ers, since 2020", "name": "Tyrese Maxey", "person_id": 1630178})

    def test_a_word_outside_the_list_or_a_broken_body_gives_nothing(self):
        self.assertEqual(self.ask("SKOOG", ["ABOUT"] * 5), {})
        self.assertEqual(self.ask(None, "ABOUT"), {})
        self.assertEqual(APIClient().post(reverse("wordle-clue"), [1], format="json").json(), {})
