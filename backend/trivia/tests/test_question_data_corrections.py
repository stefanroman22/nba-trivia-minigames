"""The data fixes the owner approved on 2026-12-22: no round-robin series,
Starting Five positions read from box scores, live questions corrected in place."""
import hashlib
import json
import os
import tempfile
from io import BytesIO, StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase

from trivia.data_pipeline.publish_v3 import PreviousSource, PublishError
from trivia.data_pipeline.starting_five import position_problems
from trivia.data_pipeline.validate import validate_pool
from trivia.management.commands.build_pools_from_db import build_playoff
from trivia.management.commands.sync_nba_data import validate_playoff
from trivia.models import PlayoffSeries, Question, StartingFiveGame


class RoundRobinTests(TestCase):
    # The label of production's rows does not say "round robin", so the rule never reads it.
    def _row(self, series_id, winner_id, loser_id, season="1953-54"):
        return {"season": season, "series_id": series_id, "round": "Conference Semifinals",
                "winner_team_id": winner_id, "winner_name": f"Team {winner_id}", "loser_team_id": loser_id,
                "loser_name": f"Team {loser_id}", "loser_wins": 0, "total_games": 2}

    def test_round_robin_rows_are_never_asked(self):
        rows = [self._row("a", 1, 2), self._row("c", 3, 2), self._row("b", 1, 3),
                self._row("d", 1, 2, "1954-55")]
        self.assertEqual([r["series_id"] for r in validate_playoff(rows)[0]], ["b", "d"])
        for r in rows:
            PlayoffSeries.objects.create(**r)
        self.assertEqual(sorted(r["match_id"] for r in build_playoff()), ["b", "d"])
        self.assertEqual(sorted(r.series_id for r in PlayoffSeries.round_robin()), ["a", "c"])
        for _ in range(5):
            asked = self.client.get("/trivia/playoff-series/").json()["series"]
            self.assertEqual(sorted(r["match_id"] for r in asked), ["b", "d"])

    def test_the_validator_rejects_them(self):
        rows = [{"season": "1953-54", "team_a": "x", "team_b": "k", "winner": "x", "match_id": "a"},
                {"season": "1953-54", "team_a": "k", "team_b": "y", "winner": "y", "match_id": "b"},
                {"season": "1953-54", "team_a": "x", "team_b": "y", "winner": "x", "match_id": "c"}]
        self.assertIn("2 round-robin rows are not series: a, b", validate_pool("playoff", rows)[0])


def _lineup(*players):
    return [{"name": n, "position": p} for n, p in players]


LEGACY = _lineup(("Sam Young", "F"), ("Greivis Vasquez", "F"), ("Zach Randolph", "G"), ("Marc Gasol", "G"),
                 ("Shane Battier", "C"))
BOX = _lineup(("Shane Battier", "F"), ("Zach Randolph", "F"), ("Marc Gasol", "C"), ("Sam Young", "G"),
              ("Greivis Vasquez", "G"))


class StartingFivePositionsTests(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.report = os.path.join(tmp.name, "r.json")
        for gid, lineup in (("1", LEGACY), ("2", BOX), ("3", LEGACY)):
            StartingFiveGame.objects.create(game_id=gid, team_a="A", team_b="B", winning_team="Memphis Grizzlies",
                                            starting_5=lineup)

    def _run(self, *args):
        def fetch(game_id):
            if game_id == "3":
                raise OSError("blocked")
            return {"Memphis Grizzlies": BOX}

        out = StringIO()
        with patch("trivia.data_pipeline.sources.fetch_lineup", side_effect=fetch) as f:
            call_command("starting_five_positions", "--pause", "0", "--report", self.report, *args, stdout=out)
        return out.getvalue(), f

    def test_dry_run_lists_the_change_and_keeps_the_rows(self):
        out, f = self._run()
        self.assertEqual([c.args[0] for c in f.call_args_list], ["1", "3"])  # never the box-score row
        self.assertIn("Zach Randolph G -> F", out)
        self.assertIn("DRY RUN, nothing kept: 1 lineups change, 0 were already right, 1 not repaired", out)
        self.assertEqual(StartingFiveGame.objects.get(pk="1").starting_5, LEGACY)

    def test_apply_stores_the_box_score_and_leaves_unreadable_games(self):
        self._run("--apply")
        self.assertEqual(StartingFiveGame.objects.get(pk="1").starting_5, BOX)
        self.assertEqual(StartingFiveGame.objects.get(pk="3").starting_5, LEGACY)

    def test_the_validator_rejects_first_import_rows_only(self):
        self.assertEqual(len(position_problems([{"game_id": "1", "starting_5": LEGACY}])), 1)
        # Josh Hart, a listed guard, did start at forward: a real box score is never an error.
        hart = _lineup(("Josh Hart", "F"), ("OG Anunoby", "F"), ("Karl-Anthony Towns", "C"), ("Mikal Bridges", "G"),
                       ("Jalen Brunson", "G"))
        self.assertEqual(validate_pool("starting-five", [{"game_id": "2", "starting_5": hart}]), [])
        wrong = _lineup(("OG Anunoby", "F"), ("Mikal Bridges", "F"), ("Jalen Brunson", "C"), ("Rudy Gobert", "G"),
                        ("Josh Hart", "G"))
        self.assertEqual(len(position_problems([{"game_id": "3", "starting_5": wrong}],
                                               {"rudy gobert": {"C"}, "jalen brunson": {"G"}})), 2)


class ReplaceTests(TestCase):
    def test_a_live_board_is_corrected_in_place(self):
        call_command("import_editorial_seeds", stdout=StringIO())
        row = Question.objects.get(game="connections", qid="cn-022")
        good = row.definition
        old = json.loads(json.dumps(good).replace("Dirk Nowitzki", "Dennis Rodman"))
        Question.objects.filter(pk=row.pk).update(definition=old, content_hash="old")
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "p.json")
            broken = {**good, "tiles": good["tiles"][:15]}
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"game": "connections", "replace": [
                    {"qid": "cn-022", "definition": good}, {"qid": "cn-023", "definition": broken},
                    {"qid": "cn-999", "definition": good}]}, f)
            for args, kept in ((["--dry-run"], old), ([], good)):
                out = StringIO()
                call_command("question_writer", "apply", "--file", path, "--report", os.path.join(d, "r.json"),
                             *args, stdout=out)
                self.assertIn("'replaced': 1, 'skipped': 2", out.getvalue())
                row.refresh_from_db()
                self.assertEqual(row.definition, kept)
        self.assertEqual((row.status, Question.objects.filter(game="connections").count()), ("active", 60))


class PublishReadTests(TestCase):
    def test_a_dropped_connection_is_retried(self):
        with patch("trivia.data_pipeline.publish_v3.time.sleep") as sleep, \
                patch("urllib.request.urlopen", side_effect=[ConnectionResetError(104, "reset"), BytesIO(b"x")]):
            self.assertEqual(PreviousSource("https://data.example").read("a.json"), b"x")
            self.assertEqual(sleep.call_count, 1)
        with patch("trivia.data_pipeline.publish_v3.time.sleep"), \
                patch("urllib.request.urlopen", side_effect=ConnectionResetError(104, "reset")):
            with self.assertRaises(PublishError):
                PreviousSource("https://data.example").read("a.json")

    def test_a_file_carried_over_is_read_from_the_saved_copy(self):
        good = b'{"a":1}'
        name = f"career-path/q1.{hashlib.sha256(good).hexdigest()[:12]}.json"
        with tempfile.TemporaryDirectory() as copy:
            os.makedirs(os.path.join(copy, "career-path"))
            with open(os.path.join(copy, *name.split("/")), "wb") as f:
                f.write(good)
            wrong = "career-path/q2.000000000000.json"  # saved, but not the bytes its name promises
            with open(os.path.join(copy, *wrong.split("/")), "wb") as f:
                f.write(b"other")
            with open(os.path.join(copy, "manifest.json"), "wb") as f:
                f.write(b"old")
            source = PreviousSource("https://data.example", copy=copy)
            with patch("urllib.request.urlopen", side_effect=AssertionError("the host was asked")):
                self.assertEqual(source.read(name), good)
            # The manifest, a file the copy lacks and a saved file with the wrong bytes come from the host.
            for rel in ("manifest.json", "career-path/q3.111111111111.json", wrong):
                with patch("urllib.request.urlopen", return_value=BytesIO(b"live")) as host:
                    self.assertEqual(source.read(rel), b"live")
                    self.assertEqual(host.call_count, 1)
            self.assertEqual(source.from_copy, 1)
        self.assertIsNone(PreviousSource("https://data.example", copy="/no/such/folder").copy)
