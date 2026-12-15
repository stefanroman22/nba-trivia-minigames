import re
from pathlib import Path

from django.test import SimpleTestCase

from trivia.social import script as S
from trivia.social import sources
from trivia.tests.social_fixture import load_fixture

REPO = Path(__file__).resolve().parents[3]


def fixture_rows(kind):
    raw = load_fixture()["mvps" if kind == "mvp" else "playoff"]
    return sorted((sources._without_logos(r) for r in raw if sources._usable(kind, r)), key=lambda r: sources.qid_of(kind, r))


def item_for(kind, row):
    return {"kind": kind, "source_game": sources.SOURCE_GAME[kind], "source_qid": sources.qid_of(kind, row), "row": row}


def all_strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from all_strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from all_strings(v)


class MvpScriptTests(SimpleTestCase):
    def setUp(self):
        self.rows = fixture_rows("mvp")

    def test_every_season_builds_four_distinct_options_with_the_answer_once(self):
        for row in self.rows:
            sc = S.build_script(item_for("mvp", row), self.rows, "2026-W52")
            labels = [o["label"] for o in sc["options"]]
            self.assertEqual(len(labels), 4)
            self.assertEqual(len(set(labels)), 4, row["season"])
            self.assertEqual(labels.count(row["mvp"]), 1)
            self.assertEqual(labels[sc["answer_index"]], row["mvp"])
            self.assertTrue(set(labels) <= {r["mvp"] for r in self.rows})
            self.assertTrue(all(o["abbr"] is None for o in sc["options"]))

    def test_jokic_season_text(self):
        row = next(r for r in self.rows if r["season"] == "2020-21")
        sc = S.build_script(item_for("mvp", row), self.rows, "s")
        self.assertEqual(sc["question"], "Who was the 2020-21 MVP?")
        self.assertEqual(sc["reveal_line"], "Denver Nuggets")  # the player is on the green card already
        self.assertEqual(sc["title"], "Guess the MVP")
        self.assertEqual(sc["source"], {"game": "mvps", "qid": "2020-21"})

    def test_distractors_are_the_nearest_seasons_mvps(self):
        row = next(r for r in self.rows if r["season"] == "2016-17")  # Westbrook
        sc = S.build_script(item_for("mvp", row), self.rows, "s")
        # 2015-16 and 2017-18 are adjacent; 2014-15 / 2018-19 follow (distinct names, earlier on a tie).
        self.assertEqual({o["label"] for o in sc["options"]}, {"Russell Westbrook", "Stephen Curry", "James Harden", "Giannis Antetokounmpo"})

    def test_same_seed_same_script_and_scenes_cover_the_timeline(self):
        row = self.rows[3]
        a = S.build_script(item_for("mvp", row), self.rows, "x")
        self.assertEqual(a, S.build_script(item_for("mvp", row), self.rows, "x"))
        names = [s["name"] for s in a["scenes"]]
        self.assertEqual(names, ["intro", "question", "countdown", "reveal", "cta"])
        self.assertEqual(a["scenes"][0]["start"], 0.0)
        self.assertLessEqual(a["scenes"][-1]["end"], 30.0)
        for prev, nxt in zip(a["scenes"], a["scenes"][1:]):
            self.assertEqual(prev["end"], nxt["start"])

    def test_too_few_distinct_mvps_is_an_error(self):
        rows = [{"season": f"200{i}-0{i+1}", "mvp": "Same", "team": "T"} for i in range(5)]
        with self.assertRaises(ValueError):
            S.build_script(item_for("mvp", rows[0]), rows, "s")


class SeriesScriptTests(SimpleTestCase):
    def setUp(self):
        self.rows = fixture_rows("series-winner")

    def test_two_options_with_abbreviations_and_the_winner_once(self):
        for row in self.rows:
            sc = S.build_script(item_for("series-winner", row), self.rows, "2026-W52")
            self.assertEqual(len(sc["options"]), 2)
            labels = [o["label"] for o in sc["options"]]
            self.assertEqual(sorted(labels), sorted([row["team_a"], row["team_b"]]))
            self.assertEqual(labels.count(row["winner"]), 1)
            self.assertEqual(labels[sc["answer_index"]], row["winner"])
            self.assertTrue(all(o["abbr"] for o in sc["options"]))

    def test_badges_use_the_curated_abbreviation_not_the_data_code(self):
        base = {"season": "1999-00", "round": "First Round", "match_id": "x-1-2", "team_a_wins": 4, "team_b_wins": 1}
        cases = [("San Antonio Spurs", "SAN", "SAS"), ("Golden State Warriors", "GOS", "GSW"),
                 ("Utah Jazz", "UTH", "UTA"), ("Philadelphia 76ers", "PHL", "PHI")]
        for name, code, curated in cases:
            row = {**base, "team_a": name, "team_a_abbreviation": code, "team_b": "Atlanta Hawks",
                   "team_b_abbreviation": "ATL", "winner": name}
            sc = S.build_script(item_for("series-winner", row), [row], "s")
            abbr = {o["label"]: o["abbr"] for o in sc["options"]}
            self.assertEqual(abbr[name], curated)
            self.assertEqual(abbr["Atlanta Hawks"], "ATL")

    def test_an_unknown_name_falls_back_to_the_data_code(self):
        row = {"season": "1999-00", "round": "First Round", "match_id": "x-1-2", "team_a_wins": 4, "team_b_wins": 1,
               "team_a": "Nowhere Nobodies", "team_a_abbreviation": "NWN", "team_b": "Atlanta Hawks",
               "team_b_abbreviation": "ATL", "winner": "Atlanta Hawks"}
        sc = S.build_script(item_for("series-winner", row), [row], "s")
        self.assertEqual({o["label"]: o["abbr"] for o in sc["options"]}["Nowhere Nobodies"], "NWN")

    def test_reveal_line_and_question(self):
        row = next(r for r in self.rows if r["match_id"].startswith("2015-16"))
        sc = S.build_script(item_for("series-winner", row), self.rows, "s")
        self.assertEqual(sc["question"], "2015-16 NBA Finals: who won the series?")
        self.assertEqual(sc["reveal_line"], "Cleveland Cavaliers won 4-3")
        self.assertEqual(sc["title"], "Guess the Series Winner")
        self.assertEqual(sc["source"], {"game": "playoff", "qid": row["match_id"]})

    def test_winner_on_side_b_is_counted_correctly(self):
        row = next(r for r in self.rows if r["winner"] == r["team_b"])
        sc = S.build_script(item_for("series-winner", row), self.rows, "s")
        self.assertEqual(sc["reveal_line"], f"{row['winner']} won {row['team_b_wins']}-{row['team_a_wins']}")


class NoLogoNoUrlTests(SimpleTestCase):
    def test_script_holds_no_logo_key_and_no_url(self):
        for kind in S.GAME_ROUTES:
            rows = fixture_rows(kind)
            for row in rows:
                sc = S.build_script(item_for(kind, row), rows, "s")
                for text in all_strings(sc):
                    self.assertNotIn("logo", text.lower())
                    self.assertNotIn("http", text.lower())


class CaptionTests(SimpleTestCase):
    def test_caption_has_the_link_not_the_answer_and_fits(self):
        for kind in S.GAME_ROUTES:
            rows = fixture_rows(kind)
            for row in rows:
                sc = S.build_script(item_for(kind, row), rows, "2026-W52")
                caption = S.build_caption(sc, "2026-W52")
                answer = sc["options"][sc["answer_index"]]["label"]
                self.assertIn(S.link_for(kind), caption)
                self.assertNotIn(answer, caption)
                self.assertLessEqual(len(caption), 2200)
                self.assertNotIn("#", caption)

    def test_caption_is_deterministic_and_uses_all_three_hooks_over_seeds(self):
        rows = fixture_rows("mvp")
        sc = S.build_script(item_for("mvp", rows[0]), rows, "s")
        self.assertEqual(S.build_caption(sc, "a"), S.build_caption(sc, "a"))
        hooks = {S.build_caption(sc, f"seed{n}").split("\n")[0] for n in range(40)}
        self.assertEqual(len(hooks), 3)


class HashtagAndLinkTests(SimpleTestCase):
    def test_five_to_eight_valid_tags_per_kind(self):
        for kind in S.GAME_ROUTES:
            tags = S.build_hashtags(kind)
            self.assertTrue(5 <= len(tags) <= 8, tags)
            self.assertEqual(len(set(tags)), len(tags))
            for tag in tags:
                self.assertRegex(tag, r"^#\w+$")

    def test_link_is_tagged_ig_and_the_route_exists_in_the_game_catalogue(self):
        catalogue = (REPO / "src" / "utils" / "GameUtils.tsx").read_text(encoding="utf-8")
        paths = set(re.findall(r'urlPath:\s*"/([a-z0-9-]+)"', catalogue))
        for kind, route in S.GAME_ROUTES.items():
            url = S.link_for(kind)
            self.assertEqual(url, f"https://swishquest.com/{route}?s=ig")
            self.assertIn(route, paths)
            self.assertLessEqual(len(url), 200)
