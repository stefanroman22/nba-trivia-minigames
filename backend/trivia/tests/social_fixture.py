"""Shared test data for the social draft tests: 12 MVP rows and 12 playoff rows copied from the bundled pools
(`trivia/data/mvps.json`, `playoff.json`), logo fields included (their URLs are placeholders), one playoff row with
its winner emptied. Two playoff rows are older than `sources.FIRST_SERIES_SEASON`."""
import json
import os

from trivia.models import Mvp, PlayoffSeries

FIXTURE_PATH = os.path.join(os.path.dirname(__file__), "fixtures", "social_fixture.json")


def load_fixture():
    with open(FIXTURE_PATH, encoding="utf-8") as f:
        return json.load(f)


def load_into_db():
    """Write the fixture rows into Mvp / PlayoffSeries (the winner is side a; the empty-winner row is stored too)."""
    data = load_fixture()
    for r in data["mvps"]:
        Mvp.objects.create(season=r["season"], mvp=r["mvp"], team=r["team"], team_logo_url=r.get("team_logo_url", ""))
    for r in data["playoff"]:
        a_is_winner = r["winner"] != r["team_b"]
        w, l = ("a", "b") if a_is_winner else ("b", "a")
        winner_id, loser_id = (int(x) for x in r["match_id"].rsplit("-", 2)[1:])
        PlayoffSeries.objects.create(
            season=r["season"], series_id=r["match_id"], round=r["round"],
            winner_team_id=winner_id, winner_name=r["winner"] and r[f"team_{w}"], winner_abbreviation=r[f"team_{w}_abbreviation"],
            loser_team_id=loser_id, loser_name=r[f"team_{l}"], loser_abbreviation=r[f"team_{l}_abbreviation"],
            loser_wins=r[f"team_{l}_wins"], total_games=r["total_games"],
        )
