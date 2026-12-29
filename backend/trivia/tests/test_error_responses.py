"""Unauthenticated trivia endpoints never put exception text in a response body:
a failure returns a constant message (status 500) and the detail goes to the server log."""
from unittest.mock import patch

from django.core.cache import cache
from django.db.utils import OperationalError
from django.test import TestCase
from django.urls import reverse

from trivia.models import FanFavoritesQuestion, Mvp, Player, Team

LEAK = 'connection to server at "pooler.example" failed'


class ErrorResponseTests(TestCase):
    def setUp(self):
        cache.clear()

    def _assert_constant(self, res, body):
        self.assertEqual(res.status_code, 500)
        self.assertEqual(res.json(), body)
        self.assertNotIn("pooler.example", res.content.decode())

    def test_all_players(self):
        with patch.object(Player.objects, "values_list", side_effect=OperationalError(LEAK)):
            with self.assertLogs("trivia.dynamic_data.players", level="ERROR"):
                res = self.client.get(reverse("all-players"))
        self._assert_constant(res, {"error": "Could not load players."})

    def test_name_logo(self):
        with patch.object(Team.objects, "all", side_effect=OperationalError(LEAK)):
            with self.assertLogs("trivia.views", level="ERROR"):
                res = self.client.get(reverse("name-logo"))
        self._assert_constant(res, {
            "error": "Error fetching NBA team logos",
            "message": "Error fetching NBA team logos",
        })

    def test_guess_mvps(self):
        with patch.object(Mvp.objects, "order_by", side_effect=OperationalError(LEAK)):
            with self.assertLogs("trivia.views", level="ERROR"):
                res = self.client.get(reverse("guess-mvp"))
        self._assert_constant(res, {
            "error": "Error fetching MVP data",
            "message": "Error fetching MVP data",
        })

    def test_wordle(self):
        with patch("trivia.views.wordle_daily.candidate_words", side_effect=OSError(LEAK)):
            with self.assertLogs("trivia.views", level="ERROR"):
                res = self.client.get(reverse("wordle"))
        self._assert_constant(res, {"error": "no wordle words available"})

    def test_wordle_daily_play(self):
        with patch("trivia.views.wordle_daily.get_or_create_daily_word",
                   side_effect=ValueError(LEAK)):
            with self.assertLogs("trivia.views", level="ERROR"):
                res = self.client.post(reverse("wordle-daily-play"))
        self._assert_constant(res, {"error": "Daily word unavailable."})

    def test_fan_favorites(self):
        with patch.object(FanFavoritesQuestion.objects, "filter", side_effect=OperationalError(LEAK)):
            with self.assertLogs("trivia.views", level="ERROR"):
                res = self.client.get(reverse("fan-favorites"))
        self._assert_constant(res, {"error": "No fan favorites questions available."})
