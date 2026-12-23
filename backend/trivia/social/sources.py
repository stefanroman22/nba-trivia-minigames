"""Where the weekly drafts get their quiz items: the rows the live site serves.

Reads follow the classic views (rule BE-11): the DB table first, the bundled pool file
(`trivia/data/<pool>.json`, read through `trivia.views.load_dataset`) when the table is empty or
missing. Rows come out in the pool's shape with every `*logo*` field dropped, so no logo URL can
reach a script or a frame. Rows that cannot make a question (no winner, a tied series) are skipped,
so a fact is never invented; series before `FIRST_SERIES_SEASON` are skipped too. No network, no PIL.
"""
import os
import random

from django.db import OperationalError, ProgrammingError

KINDS = ("mvp", "series-winner")
# Quiz kind -> the pool key (also the `SocialPost.source_game` value).
SOURCE_GAME = {"mvp": "mvps", "series-winner": "playoff"}
# The first season with conferences. Earlier rows call division series "Conference ...", and the 1953-54 rows hold
# round-robin games (not a series) and scores that add those games to the division finals.
FIRST_SERIES_SEASON = "1970-71"


def _without_logos(row):
    return {k: v for k, v in row.items() if "logo" not in k.lower()}


def qid_of(kind, row):
    """The id a quiz item is known by: the season for an MVP, the series' `match_id` for a playoff series."""
    return row["season"] if kind == "mvp" else row["match_id"]


def _usable(kind, row):
    if kind == "mvp":
        if row.get("award") not in (None, "MVP"):  # award_seasons rows (Finals MVP, DPOY, ...) are not "the MVP"
            return False
        return bool((row.get("season") or "").strip() and (row.get("mvp") or "").strip() and (row.get("team") or "").strip())
    names = {(row.get("team_a") or "").strip(), (row.get("team_b") or "").strip()}
    winner = (row.get("winner") or "").strip()
    return (
        "" not in names and len(names) == 2 and winner in names
        and bool(row.get("match_id")) and (row.get("season") or "").strip() >= FIRST_SERIES_SEASON
        and row.get("team_a_wins") is not None and row.get("team_b_wins") is not None
        and row["team_a_wins"] != row["team_b_wins"]
    )


def _db_rows(kind):
    from trivia.models import Mvp, PlayoffSeries

    try:
        if kind == "mvp":
            return [{"season": m.season, "mvp": m.mvp, "team": m.team} for m in Mvp.objects.all()]
        return [
            {
                "season": s.season, "round": s.round, "match_id": s.series_id,
                "team_a": s.winner_name, "team_b": s.loser_name,
                "team_a_abbreviation": s.winner_abbreviation, "team_b_abbreviation": s.loser_abbreviation,
                "team_a_wins": s.total_games - s.loser_wins, "team_b_wins": s.loser_wins,
                "winner": s.winner_name, "total_games": s.total_games,
            }
            for s in PlayoffSeries.objects.all()
        ]
    except (OperationalError, ProgrammingError):  # table missing (fresh database): the bundled file below
        return []


def _file_rows(kind):
    from trivia.views import _game_data_dir, load_dataset

    data = load_dataset(os.path.join(_game_data_dir(), f"{SOURCE_GAME[kind]}.json"))
    return list(data) if isinstance(data, list) else []


def load_rows(kind):
    """Every usable row of the kind, logo fields dropped, sorted by qid (so a seed picks the same on every machine)."""
    if kind not in SOURCE_GAME:
        raise ValueError(f"unknown quiz kind: {kind!r}")
    rows = _db_rows(kind) or _file_rows(kind)
    rows = [_without_logos(r) for r in rows if _usable(kind, r)]
    return sorted(rows, key=lambda r: qid_of(kind, r))


def pick_items(count, used, seed, rows_by_kind=None, week_players=()):
    """`count` quiz items, kinds alternating mvp, series-winner, mvp, ...; deterministic for a seed.

    `used` is a set of (source_game, source_qid) already proposed; none of those is returned. When a
    kind runs out the other one fills the rest. Fewer than `count` come back only when both are empty.
    A player is the answer at most once a week: `week_players` are the MVPs the week already has.
    """
    rows_by_kind = rows_by_kind or {k: load_rows(k) for k in KINDS}
    queues = {}
    for kind in KINDS:
        game = SOURCE_GAME[kind]
        pool = [r for r in rows_by_kind.get(kind, []) if (game, qid_of(kind, r)) not in used]
        random.Random(f"{seed}:{kind}").shuffle(pool)
        queues[kind] = [r for r in pool if kind != "mvp" or r["mvp"] not in week_players]
    items = []
    players = set(week_players)
    turn = 0
    while len(items) < count and any(queues.values()):
        kind = KINDS[turn % len(KINDS)]
        turn += 1
        if not queues[kind]:
            continue
        row = queues[kind].pop(0)
        if kind == "mvp":
            players.add(row["mvp"])
            queues[kind] = [r for r in queues[kind] if r["mvp"] not in players]
        items.append({"kind": kind, "source_game": SOURCE_GAME[kind], "source_qid": qid_of(kind, row), "row": row})
    return items
