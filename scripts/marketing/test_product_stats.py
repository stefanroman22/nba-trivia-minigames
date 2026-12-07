"""Unit tests for the pure helpers of product_stats.py (no Django, no database server).

    python3 -m unittest scripts/marketing/test_product_stats.py      (or backend/.venv/bin/python)
"""
import datetime as dt
import os
import sqlite3
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import product_stats as ps  # noqa: E402

NOW = dt.datetime(2026, 12, 7, 10, 0, tzinfo=dt.timezone.utc)  # a Monday
D = lambda s: dt.date.fromisoformat(s)  # noqa: E731


class WeekTests(unittest.TestCase):
    def test_week_starts_are_mondays_oldest_first(self):
        s = ps.week_starts(NOW, 3)
        self.assertEqual(s, [D("2026-11-23"), D("2026-11-30"), D("2026-12-07")])
        self.assertTrue(all(d.weekday() == 0 for d in s))

    def test_week_starts_midweek(self):
        s = ps.week_starts(dt.datetime(2026, 12, 10, tzinfo=dt.timezone.utc), 1)
        self.assertEqual(s, [D("2026-12-07")])

    def test_bucket_weeks_drops_dates_before_the_first_week(self):
        starts = ps.week_starts(NOW, 2)
        dates = [D("2026-11-20"), D("2026-11-30"), D("2026-12-06"), D("2026-12-07"), D("2026-12-07")]
        self.assertEqual(ps.bucket_weeks(dates, starts), [2, 2])

    def test_window_counts_exclude_today(self):
        today = NOW.date()
        dates = [today, today - dt.timedelta(days=1), today - dt.timedelta(days=8), today - dt.timedelta(days=30)]
        w = ps.window_counts(dates, today)
        self.assertEqual(w, {"last7": 1, "prev7": 1, "last28": 2, "prev28": 1})


class RateTests(unittest.TestCase):
    def test_rate_of_nothing_is_none(self):
        self.assertIsNone(ps.rate(0, 0))
        self.assertEqual(ps.rate(1, 3), 0.333)

    def test_parse_now(self):
        self.assertEqual(ps.parse_now("2026-12-07T10:00:00Z"), NOW)
        self.assertEqual(ps.parse_now("2026-12-07T11:00:00+01:00"), NOW)


class RetentionTests(unittest.TestCase):
    def test_cohort_window_and_returns(self):
        first = {
            "a": D("2026-11-10"),  # in the cohort, back on day 1 and day 7
            "b": D("2026-11-15"),  # in the cohort, back on day 3 only
            "c": D("2026-11-20"),  # in the cohort, never back
            "d": D("2026-12-02"),  # too recent (day 7 not reached yet)
            "e": D("2026-10-01"),  # too old
        }
        days = {
            "a": {D("2026-11-10"), D("2026-11-11"), D("2026-11-17")},
            "b": {D("2026-11-15"), D("2026-11-18")},
            "c": {D("2026-11-20")},
        }
        r = ps.retention(first, days, NOW)
        self.assertEqual(r["cohort"], 3)
        self.assertEqual(r["d1"], 0.333)
        self.assertEqual(r["d7"], 0.333)
        self.assertEqual(r["week1"], 0.667)
        self.assertEqual((r["cohortFrom"], r["cohortTo"]), ("2026-11-02", "2026-11-30"))

    def test_empty_cohort_has_no_rates(self):
        r = ps.retention({}, {}, NOW)
        self.assertEqual((r["cohort"], r["d1"], r["d7"], r["week1"]), (0, None, None, None))


class EventMetricTests(unittest.TestCase):
    ROWS = [
        ("page_landed", "s1", 1), ("game_finished", "s1", 2), ("share_clicked", "s1", 1),
        ("page_landed", "s2", 1), ("game_finished", "s2", 1),
        ("page_landed", "s3", 1),
        ("share_landed", "s4", 1), ("page_landed", "s4", 1),
        ("signup_prompt_seen", "s2", 4), ("signup_completed", "s2", 1),
    ]

    def test_metrics(self):
        m = ps.event_metrics(self.ROWS)
        self.assertEqual(m["sessions"], 4)
        self.assertEqual(m["activation"], 0.5)        # s1, s2 of 4 landed sessions finished a game
        self.assertEqual(m["gamesPerSession"], 1.5)   # 3 finishes over 2 finishing sessions
        self.assertEqual(m["shareRate"], 0.5)         # s1 of the 2 finishing sessions shared
        self.assertEqual(m["viralReturn"], 1.0)       # 1 landing per 1 share
        self.assertEqual(m["signupConversion"], 0.25)
        self.assertEqual(m["events"]["game_finished"], 3)

    def test_no_events(self):
        m = ps.event_metrics([])
        self.assertEqual(m["sessions"], 0)
        self.assertIsNone(m["activation"])
        self.assertIsNone(m["gamesPerSession"])


class ReadOnlyTests(unittest.TestCase):
    def test_sqlite_guard_refuses_writes(self):
        con = sqlite3.connect(":memory:")
        con.execute("CREATE TABLE t (x int)")
        cur = con.cursor()
        ps.read_only(cur, "sqlite")
        with self.assertRaises(sqlite3.OperationalError):
            con.execute("INSERT INTO t VALUES (1)")

    def test_postgres_guard_issues_set_transaction(self):
        seen = []

        class Cur:
            def execute(self, sql):
                seen.append(sql)

        ps.read_only(Cur(), "postgresql")
        self.assertEqual(seen, ["SET TRANSACTION READ ONLY"])


if __name__ == "__main__":
    unittest.main()
