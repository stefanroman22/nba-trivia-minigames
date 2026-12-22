"""Repair the Starting Five positions of the first import, which are often wrong.

    starting_five_positions                 dry run: re-read every such game's box score, list
                                            the lineups that change, write nothing
    starting_five_positions --apply         the same, then store the box-score lineups
    starting_five_positions --offline       only count the lineups that need it (no NBA call)

Each game is read again by its game_id with the current fetcher (sources.fetch_lineup), so
no position is guessed. A game whose box score cannot be read, whose winner is not in it or
whose five starters are not 2-2-1 keeps its row and is listed as "not repaired". Resumable:
a repaired row is no longer in the first import's order, so a second run skips it.
stats.nba.com refuses datacenter addresses: runs from a residential IP or through the relay
(NBA_RELAY_BASE + NBA_RELAY_KEY).
"""
import json
import os
import time

from django.core.management.base import BaseCommand

from trivia.data_pipeline import sources
from trivia.data_pipeline.starting_five import differing_positions, is_legacy_lineup, is_playable_lineup
from trivia.models import StartingFiveGame


class Command(BaseCommand):
    help = "Re-read the box scores of the Starting Five lineups from the first import (dry run by default)."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Store the repaired lineups")
        parser.add_argument("--offline", action="store_true", help="Count only, no NBA call")
        parser.add_argument("--limit", type=int, default=0, help="Only the first N games (0 = all)")
        parser.add_argument("--pause", type=float, default=0.6, help="Seconds between box scores")
        parser.add_argument("--report", default=os.path.join("ops", "out", "starting-five-positions.json"))

    def handle(self, *args, **o):
        games = [g for g in StartingFiveGame.objects.order_by("game_id") if is_legacy_lineup(g.starting_5)]
        self.stdout.write(f"{len(games)} of {StartingFiveGame.objects.count()} lineups have positions from the "
                          "first import")
        if o["offline"]:
            return
        changed, same, failed = [], 0, []
        for g in games[: o["limit"] or None]:
            try:
                lineup = sources.fetch_lineup(g.game_id).get(g.winning_team)
            except Exception as e:  # noqa: BLE001 - one unreadable game must not stop the rest
                failed.append({"game_id": g.game_id, "why": str(e)[:200]})
                continue
            if not is_playable_lineup(lineup):
                failed.append({"game_id": g.game_id, "why": f"no 2-2-1 lineup for {g.winning_team} in the box score"})
                continue
            diff = differing_positions(g.starting_5, lineup)
            if diff:
                changed.append({"game_id": g.game_id, "game_date": g.game_date, "team": g.winning_team,
                                "before": g.starting_5, "after": lineup})
                self.stdout.write(f"{g.game_id} {g.game_date} {g.winning_team}: "
                                  + ", ".join(f"{n} {was or 'not in lineup'} -> {now}" for n, was, now in diff))
            else:
                same += 1
            if o["apply"]:
                g.starting_5 = lineup
                g.save(update_fields=["starting_5"])
            time.sleep(o["pause"])
        for f in failed:
            self.stdout.write(self.style.WARNING(f"not repaired {f['game_id']}: {f['why']}"))
        self.stdout.write(f"{'' if o['apply'] else 'DRY RUN, nothing kept: '}{len(changed)} lineups change, "
                          f"{same} were already right, {len(failed)} not repaired")
        os.makedirs(os.path.dirname(os.path.abspath(o["report"])), exist_ok=True)
        with open(o["report"], "w", encoding="utf-8") as fh:
            json.dump({"applied": o["apply"], "changed": changed, "same": same, "failed": failed}, fh,
                      ensure_ascii=False, indent=1)
