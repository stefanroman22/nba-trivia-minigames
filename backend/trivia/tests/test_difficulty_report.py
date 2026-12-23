"""Derived levels for Who Are Ya and Career Path, and manage.py difficulty_report (report only)."""
import json
import os
import tempfile
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase

from trivia.models import Question, QuestionLabel
from trivia.questions.games import career_path, who_are_ya
from trivia.questions.hashing import content_hash
from trivia.tests.questions_fixture import fixture_dataset

JORDAN = 893      # STAR
BIRDSONG = 76170  # KNOWN, last season ends 1989
LONG = 3          # DEEP, last season ends 2003


def synthetic(tier, *end_years):
    """A row with no honours, so its fame_tier alone sets the band (2 = KNOWN, 3 = DEEP)."""
    return {"fame_tier": tier, "teams": [{"end_year": y} for y in end_years]}


class DeriveDifficultyTests(SimpleTestCase):
    def level(self, mod, row):
        return mod.derive_difficulty({"player": row}, None)

    def test_named_players(self):
        by_id = fixture_dataset().by_id
        for mod in (who_are_ya, career_path):
            with self.subTest(mod.SLUG):
                self.assertEqual(self.level(mod, by_id[JORDAN]), "easy")
                self.assertEqual(self.level(mod, by_id[LONG]), "hard")

    def test_who_are_ya_cuts(self):
        for row, level in ((synthetic(2, 1990), "easy"), (synthetic(2, 1989), "medium"),
                           (synthetic(3, 2010), "medium"), (synthetic(3, 2009), "hard")):
            with self.subTest(row=row):
                self.assertEqual(self.level(who_are_ya, row), level)

    def test_career_path_cuts(self):
        for row, level in ((synthetic(2, 2010), "easy"), (synthetic(2, 2009), "medium"),
                           (synthetic(3, 2010), "medium"), (synthetic(3, 2009), "hard")):
            with self.subTest(row=row):
                self.assertEqual(self.level(career_path, row), level)

    def test_the_latest_stint_sets_the_era_and_an_open_stint_is_still_active(self):
        for mod in (who_are_ya, career_path):
            with self.subTest(mod.SLUG):
                self.assertEqual(self.level(mod, synthetic(3, 2015, 1995)), "medium")
                self.assertEqual(self.level(mod, synthetic(2, 1980, None)), "easy")
                self.assertEqual(self.level(mod, synthetic(3, 1980, None)), "medium")


class DifficultyReportTests(TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)

    def export(self, game):
        """One active question per level, one unknown player and one pending row."""
        ids = [(JORDAN, "active"), (BIRDSONG, "active"), (LONG, "active"), (999999999, "active"), (JORDAN, "pending")]
        path = os.path.join(self._tmp.name, f"{game}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"game": game, "corrections": [],
                       "questions": [{"definition": {"person_id": pid}, "status": status} for pid, status in ids]}, f)
        return path

    def run_cmd(self, game, path):
        buf = StringIO()
        call_command("difficulty_report", "--game", game, "--existing", path, stdout=buf)
        return buf.getvalue()

    def test_counts_each_level_and_writes_nothing(self):
        for game in ("who-are-ya", "career-path"):
            with self.subTest(game):
                d = {"person_id": JORDAN}
                q = Question.objects.create(game=game, qid=f"{game}-1", definition=d, content_hash=content_hash(d),
                                            status=Question.STATUS_ACTIVE)
                QuestionLabel.objects.create(question=q, difficulty="hard", source=QuestionLabel.OWNER, reason="kept")

                def snapshot():
                    return list(Question.objects.order_by("id").values()), list(QuestionLabel.objects.order_by("pk").values())

                before = snapshot()
                out = self.run_cmd(game, self.export(game))
                self.assertEqual(out, f"{game}: 4 active questions\neasy: 1\nmedium: 1\nhard: 1\nunplaced: 1\n")
                self.assertEqual(snapshot(), before)

    def test_an_export_of_another_game_is_refused(self):
        with self.assertRaises(CommandError):
            self.run_cmd("career-path", self.export("who-are-ya"))
