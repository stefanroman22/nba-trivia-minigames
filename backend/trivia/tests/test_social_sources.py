from collections import Counter
from unittest import mock

from django.db import DatabaseError, OperationalError
from django.test import TestCase

from trivia.models import Mvp, PlayoffSeries
from trivia.social import sources
from trivia.tests.social_fixture import load_fixture, load_into_db


def _no_logo(obj):
    if isinstance(obj, dict):
        return all("logo" not in k.lower() and _no_logo(v) for k, v in obj.items())
    return True


class PickItemsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        load_into_db()

    def test_four_items_alternate_kinds_and_repeat_for_the_same_seed(self):
        items = sources.pick_items(4, set(), "2026-W52")
        self.assertEqual([i["kind"] for i in items], ["mvp", "series-winner", "mvp", "series-winner"])
        self.assertEqual(items, sources.pick_items(4, set(), "2026-W52"))
        self.assertEqual(len({(i["source_game"], i["source_qid"]) for i in items}), 4)

    def test_item_shape_and_qids(self):
        items = {i["kind"]: i for i in sources.pick_items(2, set(), "s")}
        self.assertEqual(items["mvp"]["source_game"], "mvps")
        self.assertEqual(items["mvp"]["source_qid"], items["mvp"]["row"]["season"])
        self.assertEqual(items["series-winner"]["source_game"], "playoff")
        self.assertEqual(items["series-winner"]["source_qid"], items["series-winner"]["row"]["match_id"])

    def test_another_seed_may_pick_differently(self):
        picks = {tuple(i["source_qid"] for i in sources.pick_items(4, set(), f"2026-W{n:02d}")) for n in range(1, 9)}
        self.assertGreater(len(picks), 1)

    def test_used_pairs_are_never_returned(self):
        first = sources.pick_items(4, set(), "2026-W52")
        used = {(i["source_game"], i["source_qid"]) for i in first}
        again = sources.pick_items(4, used, "2026-W52")
        self.assertEqual(len(again), 4)
        self.assertFalse(used & {(i["source_game"], i["source_qid"]) for i in again})

    def test_a_kind_that_runs_out_is_topped_up_by_the_other(self):
        all_mvp = {("mvps", m.season) for m in Mvp.objects.all()}
        items = sources.pick_items(3, all_mvp, "s")
        self.assertEqual([i["kind"] for i in items], ["series-winner"] * 3)

    def test_a_player_is_the_answer_at_most_once_in_a_batch(self):
        rows = {"mvp": [{"season": f"201{i}-1{i + 1}", "mvp": name, "team": "T"} for i, name in enumerate("AAABAA")],
                "series-winner": sources.load_rows("series-winner")}
        for n in range(20):
            items = sources.pick_items(5, set(), f"seed{n}", rows)
            names = Counter(i["row"]["mvp"] for i in items if i["kind"] == "mvp")
            self.assertEqual(names, {"A": 1, "B": 1})
            self.assertEqual(len(items), 5)  # the series fill the rest
        later = sources.pick_items(3, set(), "seed", rows, week_players={"A"})
        self.assertEqual([i["row"]["mvp"] for i in later if i["kind"] == "mvp"], ["B"])

    def test_nothing_left_returns_fewer(self):
        everything = {("mvps", r["season"]) for r in sources.load_rows("mvp")}
        everything |= {("playoff", r["match_id"]) for r in sources.load_rows("series-winner")}
        self.assertEqual(sources.pick_items(3, everything, "s"), [])

    def test_no_logo_key_survives(self):
        for item in sources.pick_items(5, set(), "s"):
            self.assertTrue(_no_logo(item["row"]), item["row"])


class LoadRowsTests(TestCase):
    def test_db_rows_skip_an_empty_winner_and_carry_no_logo(self):
        load_into_db()
        self.assertEqual(PlayoffSeries.objects.count(), 12)
        rows = sources.load_rows("series-winner")
        self.assertEqual(len(rows), 9)  # 12 less the empty winner, 1953-54 and 1967-68
        self.assertTrue(all(r["winner"] in (r["team_a"], r["team_b"]) and r["winner"] for r in rows))
        self.assertTrue(all(_no_logo(r) for r in sources.load_rows("mvp") + rows))
        self.assertEqual(len(sources.load_rows("mvp")), 12)

    def test_db_playoff_row_has_the_winner_wins_and_sorted_qids(self):
        load_into_db()
        rows = sources.load_rows("series-winner")
        self.assertEqual([r["match_id"] for r in rows], sorted(r["match_id"] for r in rows))
        finals = next(r for r in rows if r["match_id"].startswith("2015-16"))
        self.assertEqual(finals["winner"], "Cleveland Cavaliers")
        self.assertEqual((finals["team_a_wins"], finals["team_b_wins"]), (4, 3))

    def test_empty_tables_read_the_bundled_pool_file(self):
        self.assertEqual(Mvp.objects.count(), 0)
        mvps = sources.load_rows("mvp")
        self.assertGreater(len(mvps), 50)
        self.assertTrue(any(r["mvp"] == "Nikola Jokić" for r in mvps))
        series = sources.load_rows("series-winner")
        self.assertGreater(len(series), 500)
        self.assertTrue(all(_no_logo(r) for r in mvps + series))

    def test_the_bundled_pool_offers_only_series_from_the_conference_era(self):
        # 1953-54 holds round-robin games and scores that count them; before 1970-71 there were no conferences.
        with mock.patch.object(sources, "_db_rows", return_value=[]):
            series = sources.load_rows("series-winner")
        self.assertEqual(min(r["season"] for r in series), "1970-71")
        self.assertEqual({r["round"] for r in series},
                         {"First Round", "Conference Semifinals", "Conference Finals", "NBA Finals"})
        self.assertGreater(len(series), 700)

    def test_fixture_rows_are_pool_shaped_and_one_winner_is_empty(self):
        data = load_fixture()
        self.assertEqual((len(data["mvps"]), len(data["playoff"])), (12, 12))
        self.assertEqual(sum(1 for r in data["playoff"] if not r["winner"]), 1)
        self.assertGreaterEqual(len({r["mvp"] for r in data["mvps"]}), 6)
        self.assertTrue(any("Jokić" in r["mvp"] for r in data["mvps"]))

    def test_unknown_kind_is_refused(self):
        with self.assertRaises(ValueError):
            sources.load_rows("nope")

    def test_incomplete_rows_are_not_usable(self):
        good = {"season": "2000-01", "round": "First Round", "match_id": "m", "team_a": "A", "team_b": "B",
                "team_a_wins": 4, "team_b_wins": 1, "winner": "A"}
        self.assertTrue(sources._usable("series-winner", good))
        self.assertFalse(sources._usable("series-winner", {**good, "team_b_wins": 4}))  # tied
        self.assertFalse(sources._usable("series-winner", {**good, "winner": "C"}))
        self.assertFalse(sources._usable("series-winner", {**good, "team_b": ""}))
        self.assertFalse(sources._usable("series-winner", {**good, "season": "1969-70"}))
        self.assertTrue(sources._usable("series-winner", {**good, "season": "1970-71"}))
        self.assertFalse(sources._usable("mvp", {"season": "2000-01", "mvp": "", "team": "A"}))


class MvpAwardTests(TestCase):
    ROW = {"season": "2020-21", "mvp": "Nikola Jokić", "team": "Denver Nuggets"}

    def test_an_award_season_row_is_not_the_mvp(self):
        for award in ("Finals MVP", "DPOY", "ROTY", "6MOY"):
            self.assertFalse(sources._usable("mvp", {**self.ROW, "award": award}), award)

    def test_a_row_without_award_or_with_the_mvp_award_is_usable(self):
        self.assertTrue(sources._usable("mvp", self.ROW))
        self.assertTrue(sources._usable("mvp", {**self.ROW, "award": "MVP"}))

    def test_load_rows_drops_award_shaped_rows_from_the_bundled_file(self):
        rows = [self.ROW, {**self.ROW, "season": "2019-20", "award": "DPOY"}]
        with mock.patch.object(sources, "_db_rows", return_value=[]), \
                mock.patch.object(sources, "_file_rows", return_value=rows):
            self.assertEqual([r["season"] for r in sources.load_rows("mvp")], ["2020-21"])


class DbErrorTests(TestCase):
    def test_a_missing_table_falls_back_to_the_bundled_file(self):
        with mock.patch("trivia.models.Mvp.objects") as objects:
            objects.all.side_effect = OperationalError("no such table: trivia_mvp")
            self.assertEqual(sources._db_rows("mvp"), [])

    def test_another_database_error_is_not_swallowed(self):
        with mock.patch("trivia.models.Mvp.objects") as objects:
            objects.all.side_effect = DatabaseError("connection lost")
            with self.assertRaises(DatabaseError):
                sources._db_rows("mvp")
