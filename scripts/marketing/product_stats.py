"""Weekly product numbers for the marketing digest: aggregates only, read-only, from the Django database.

    backend/.venv/bin/python scripts/marketing/product_stats.py [--now 2026-12-07T10:00:00Z] [--out product.json]

What it reads (all already recorded by the app; nothing here adds a new processing purpose):
  - trivia.GameSession   every finished play (guests as user=None): plays per week, per game, per mode, daily games
  - users.DailyActivity  signed-in players active per week (time on site)
  - users.CustomUser     sign-ups per week (email vs Google)
  - trivia.Feedback      counts and star ratings only (never the message, email or name: the Privacy Policy says only
                         the operator reads feedback)
  - trivia.QuestionReport counts per game only (never the note)
  - analytics_event      the first-party event table, once the tracking ticket ships it (table absent: "events": null)

What leaves the database: counts, rates and dates. No user id, username, email, IP, message or note. Staff accounts
(is_staff) are left out of every count, because at this site's size the owner's own plays would skew them, and the
live match check's hidden test players (users.leaderboard.real_users) are left out of every count too; guests
cannot be told apart, so a staff member playing logged out still counts.

Safety: every query runs inside one transaction marked READ ONLY (Postgres) or with PRAGMA query_only (sqlite), so a
bug here cannot write. The database is whatever Django's settings pick: DATABASE_URL when set (production), else the
local sqlite; the output says which (`source`), and the marketing run only labels numbers "production" when the
source is a Postgres database.

Exit 0 with the JSON on stdout (or in --out); exit 1 with one line on stderr when the database cannot be read.
The pure helpers (week_starts, bucket_weeks, retention, event_metrics, ...) are unit-tested in
scripts/marketing/test_product_stats.py without a database.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
from collections import defaultdict

DAY = dt.timedelta(days=1)
WEEKS = 12
ONLINE_MODES = ("match", "friend")
DAILY_GAMES = ("wordle", "contexto")
EVENTS_TABLE = "analytics_event"


# ---------------------------------------------------------------------------------------------------------------------
# Pure helpers (no Django): tested in test_product_stats.py
# ---------------------------------------------------------------------------------------------------------------------

def parse_now(value: str | None) -> dt.datetime:
    """An ISO instant (Z or offset) → aware UTC datetime; None → now."""
    if not value:
        return dt.datetime.now(dt.timezone.utc)
    t = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return t.astimezone(dt.timezone.utc)


def week_starts(now: dt.datetime, n: int = WEEKS) -> list[dt.date]:
    """The Mondays (UTC dates) of the last n weeks, oldest first; the last one is the current, partial week."""
    today = now.astimezone(dt.timezone.utc).date()
    monday = today - dt.timedelta(days=today.weekday())
    return [monday - dt.timedelta(weeks=i) for i in range(n - 1, -1, -1)]


def bucket_weeks(dates: list[dt.date], starts: list[dt.date]) -> list[int]:
    """Counts of `dates` per week of `starts` (a date before the first week is dropped)."""
    counts = [0] * len(starts)
    for d in dates:
        for i in range(len(starts) - 1, -1, -1):
            if d >= starts[i]:
                if d < starts[i] + dt.timedelta(weeks=1):
                    counts[i] += 1
                break
    return counts


def window_counts(dates: list[dt.date], today: dt.date) -> dict:
    """last7 / prev7 / last28 / prev28: the 7 and 28 days ending yesterday (today is partial) and the windows before."""
    def between(a: int, b: int) -> int:  # days back: a > d >= b
        lo, hi = today - dt.timedelta(days=a), today - dt.timedelta(days=b)
        return sum(1 for d in dates if lo <= d < hi)
    return {"last7": between(7, 0), "prev7": between(14, 7), "last28": between(28, 0), "prev28": between(56, 28)}


def rate(num: int, den: int) -> float | None:
    """num / den rounded to 3 places; None when den is 0 (a rate of nothing is not 0)."""
    return round(num / den, 3) if den else None


def retention(first_day: dict, play_days: dict, now: dt.datetime, cohort_from: int = 35, cohort_to: int = 7) -> dict:
    """Signed-in retention. `first_day`: user → date of the first play ever; `play_days`: user → set of play dates.
    Cohort: users whose first play is in [today - cohort_from, today - cohort_to). D1: played on first + 1 day; D7:
    played on first + 7 days; week1: played on any of first + 1 .. first + 7."""
    today = now.astimezone(dt.timezone.utc).date()
    lo, hi = today - dt.timedelta(days=cohort_from), today - dt.timedelta(days=cohort_to)
    cohort = [u for u, d in first_day.items() if lo <= d < hi]
    d1 = sum(1 for u in cohort if first_day[u] + DAY in play_days.get(u, set()))
    d7 = sum(1 for u in cohort if first_day[u] + 7 * DAY in play_days.get(u, set()))
    w1 = sum(1 for u in cohort if any(first_day[u] + k * DAY in play_days.get(u, set()) for k in range(1, 8)))
    return {"cohortFrom": lo.isoformat(), "cohortTo": hi.isoformat(), "cohort": len(cohort),
            "d1": rate(d1, len(cohort)), "d7": rate(d7, len(cohort)), "week1": rate(w1, len(cohort))}


def event_metrics(rows: list[tuple]) -> dict:
    """The research's growth metrics from (name, sid, n) rows of the event table (one row per event name and per-tab
    session id, n = how many). A session is a sid with any event. Rates are None when their base is 0."""
    by_name = defaultdict(int)
    sids = defaultdict(set)
    finishes_per_sid = defaultdict(int)
    for name, sid, n in rows:
        by_name[name] += n
        sids[name].add(sid)
        sids["*"].add(sid)
        if name == "game_finished":
            finishes_per_sid[sid] += n
    landed = sids.get("page_landed", set())
    finished = sids.get("game_finished", set())
    return {
        "sessions": len(sids.get("*", set())),
        "events": dict(sorted(by_name.items())),
        "activation": rate(len(landed & finished), len(landed)),
        "gamesPerSession": round(sum(finishes_per_sid.values()) / len(finishes_per_sid), 2) if finishes_per_sid else None,
        "shareRate": rate(len(sids.get("share_clicked", set()) & finished), len(finished)),
        "viralReturn": rate(by_name.get("share_landed", 0), by_name.get("share_clicked", 0)),
        "signupConversion": rate(by_name.get("signup_completed", 0), by_name.get("signup_prompt_seen", 0)),
    }


# ---------------------------------------------------------------------------------------------------------------------
# The database part (Django)
# ---------------------------------------------------------------------------------------------------------------------

def setup_django():
    backend = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "backend")
    sys.path.insert(0, os.path.abspath(backend))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "backend.settings")
    import django
    django.setup()


def read_only(cursor, vendor: str):
    if vendor == "postgresql":
        cursor.execute("SET TRANSACTION READ ONLY")
    elif vendor == "sqlite":
        cursor.execute("PRAGMA query_only = ON")


def collect(now: dt.datetime) -> dict:
    from django.contrib.auth import get_user_model
    from django.db import connection, transaction
    from django.db.models import Count, Min, Q

    from trivia.models import Feedback, GameSession, QuestionReport
    from users.leaderboard import real_users
    from users.models import DailyActivity

    User = get_user_model()
    today = now.date()
    starts = week_starts(now)
    since = dt.datetime.combine(starts[0], dt.time(), tzinfo=dt.timezone.utc)
    since56 = now - 56 * DAY

    with transaction.atomic():
        with connection.cursor() as cur:
            read_only(cur, connection.vendor)

        not_staff = Q(user__isnull=True) | Q(user__is_staff=False, user__is_test=False)
        sessions = GameSession.objects.filter(not_staff, finished_at__gte=min(since, since56))
        rows = list(sessions.values_list("game", "mode", "user_id", "finished_at"))
        day = lambda t: t.astimezone(dt.timezone.utc).date()  # noqa: E731

        week_plays = bucket_weeks([day(t) for *_, t in rows], starts)
        week_guest = bucket_weeks([day(t) for _, _, u, t in rows if u is None], starts)
        week_players = []
        for i, s in enumerate(starts):
            e = s + dt.timedelta(weeks=1)
            week_players.append(len({u for _, _, u, t in rows if u is not None and s <= day(t) < e}))

        by_game = defaultdict(list)
        for g, _, _, t in rows:
            by_game[g].append(day(t))
        games = sorted(({"game": g, **window_counts(ds, today)} for g, ds in by_game.items()),
                       key=lambda x: (-x["last28"], x["game"]))
        modes = defaultdict(list)
        for _, m, _, t in rows:
            modes[m].append(day(t))

        staff_ids = set(User.objects.filter(is_staff=True).values_list("id", flat=True))
        signups = list(real_users().filter(is_staff=False, date_joined__gte=since).values_list("date_joined", "google_sub"))
        week_signups = bucket_weeks([day(t) for t, _ in signups], starts)
        week_google = bucket_weeks([day(t) for t, g in signups if g], starts)

        activity = list(DailyActivity.objects.filter(day__gte=starts[0]).exclude(user_id__in=staff_ids).exclude(user__is_test=True).values_list("user_id", "day"))
        week_active = []
        for s in starts:
            e = s + dt.timedelta(weeks=1)
            week_active.append(len({u for u, d in activity if s <= d < e}))

        # Retention: the signed-in cohort's first play ever, then their play days.
        cohort_lo = now - 35 * DAY
        firsts = dict(
            GameSession.objects.filter(user__isnull=False, user__is_staff=False, user__is_test=False)
            .values("user_id").annotate(first=Min("finished_at"))
            .filter(first__gte=cohort_lo).values_list("user_id", "first")
        )
        first_day = {u: day(t) for u, t in firsts.items()}
        play_days = defaultdict(set)
        if first_day:
            for u, t in GameSession.objects.filter(user_id__in=list(first_day), finished_at__gte=cohort_lo).values_list("user_id", "finished_at"):
                play_days[u].add(day(t))

        fb = list(Feedback.objects.filter(created_at__gte=since56).values_list("created_at", "rating", "status"))
        fb28 = [(t, r) for t, r, _ in fb if day(t) >= today - 28 * DAY]
        ratings = defaultdict(int)
        for _, r in fb28:
            if r:
                ratings[str(r)] += 1
        reports = list(QuestionReport.objects.filter(created_at__gte=now - 28 * DAY).values("game").annotate(n=Count("id")).order_by("-n", "game"))

        events = None
        if EVENTS_TABLE in connection.introspection.table_names():
            with connection.cursor() as cur:
                cur.execute(
                    f"SELECT name, sid, COUNT(*) FROM {EVENTS_TABLE} WHERE created_at >= %s GROUP BY name, sid",
                    [now - 28 * DAY],
                )
                ev28 = cur.fetchall()
                cur.execute(
                    f"SELECT name, sid, COUNT(*) FROM {EVENTS_TABLE} WHERE created_at >= %s GROUP BY name, sid",
                    [now - 7 * DAY],
                )
                ev7 = cur.fetchall()
            events = {"table": EVENTS_TABLE, "last7": event_metrics(ev7), "last28": event_metrics(ev28)}

    return {
        "source": "postgres" if connection.vendor == "postgresql" else connection.vendor,
        "generatedAt": now.isoformat().replace("+00:00", "Z"),
        "weeks": [s.isoformat() for s in starts],
        "plays": {"perWeek": week_plays, "guestPerWeek": week_guest, "signedInPlayersPerWeek": week_players,
                  "byGame": games, "byMode": {m: window_counts(ds, today) for m, ds in sorted(modes.items())},
                  "daily": {g: window_counts(by_game.get(g, []), today) for g in DAILY_GAMES}},
        "signups": {"perWeek": week_signups, "googlePerWeek": week_google},
        "activePlayersPerWeek": week_active,
        "retention": retention(first_day, play_days, now),
        "feedback": {"last7": sum(1 for t, _, _ in fb if day(t) >= today - 7 * DAY), "last28": len(fb28),
                     "ratingAvg28": round(sum(r for _, r in fb28 if r) / len([1 for _, r in fb28 if r]), 2) if any(r for _, r in fb28) else None,
                     "ratings28": dict(sorted(ratings.items())), "open": sum(1 for _, _, s in fb if s == "new")},
        "reports": {"last28": sum(r["n"] for r in reports), "byGame": [{"game": r["game"], "n": r["n"]} for r in reports]},
        "events": events,
        "excluded": {"staffAccounts": len(staff_ids)},
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--now", help="ISO instant to compute the windows from (tests); default now")
    ap.add_argument("--out", help="write the JSON here instead of stdout")
    a = ap.parse_args(argv)
    try:
        setup_django()
        doc = collect(parse_now(a.now))
    except Exception as e:  # one line, no traceback: the log is public and a DSN could be in a driver message
        msg = str(e).split("\n")[0]
        # A driver message can name the host, the user or the URL: none of it reaches the public log.
        if "://" in msg or type(e).__module__.startswith(("psycopg", "django.db")) or "server" in msg.lower():
            msg = "database connection or query failed"
        print(f"product-stats: {type(e).__name__}: {msg[:200]}", file=sys.stderr)
        return 1
    text = json.dumps(doc, indent=2, sort_keys=False) + "\n"
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
