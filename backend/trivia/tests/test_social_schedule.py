import datetime

from django.test import SimpleTestCase

from trivia.social.schedule import POSTING_SLOTS, parse_week, suggest_times, target_week

UTC = datetime.timezone.utc


class SuggestTimesTests(SimpleTestCase):
    def test_five_distinct_aware_utc_times_inside_the_week(self):
        times = suggest_times("2026-W52", 5)
        self.assertEqual(len(times), 5)
        self.assertEqual(len(set(times)), 5)
        for t in times:
            self.assertIsNotNone(t.tzinfo)
            self.assertEqual(t.utcoffset(), datetime.timedelta(0))
            self.assertEqual(t.isocalendar()[:2], (2026, 52))
        self.assertEqual(times, sorted(times))

    def test_slot_order_and_prefix(self):
        self.assertEqual(suggest_times("2026-W52", 3), suggest_times("2026-W52", 5)[:3])
        self.assertEqual(suggest_times("2026-W52", 0), [])

    def test_same_slot_follows_us_daylight_saving(self):
        # Tuesday 12:30 America/New_York: EST (UTC-5) in January, EDT (UTC-4) in July.
        january = suggest_times("2027-W02", 1)[0]
        july = suggest_times("2027-W28", 1)[0]
        self.assertEqual((january.hour, january.minute), (17, 30))
        self.assertEqual((july.hour, july.minute), (16, 30))
        self.assertEqual(january.isoweekday(), 2)

    def test_sunday_slot_stays_in_the_week(self):
        sunday = suggest_times("2026-W52", 5)[-1]
        self.assertEqual(POSTING_SLOTS[-1][0], "sun")
        self.assertEqual(sunday.date(), datetime.date(2026, 12, 27))

    def test_week_53(self):
        # 2026 has 53 ISO weeks; 2027 does not.
        self.assertEqual(suggest_times("2026-W53", 1)[0].isocalendar()[:2], (2026, 53))
        with self.assertRaises(ValueError):
            suggest_times("2027-W53", 1)

    def test_bad_input(self):
        for week in ("2026-52", "2026-W5", "W52", "", "2026-W00"):
            with self.assertRaises(ValueError):
                parse_week(week)
        with self.assertRaises(ValueError):
            suggest_times("2026-W52", len(POSTING_SLOTS) + 1)
        with self.assertRaises(ValueError):
            suggest_times("2026-W52", -1)


class TargetWeekTests(SimpleTestCase):
    def test_friday_job_targets_next_week(self):
        # The workflow runs Friday 06:00 UTC.
        self.assertEqual(target_week(datetime.datetime(2026, 12, 18, 6, 0, tzinfo=UTC)), "2026-W52")

    def test_year_boundaries(self):
        self.assertEqual(target_week(datetime.datetime(2026, 12, 25, 6, 0, tzinfo=UTC)), "2026-W53")
        self.assertEqual(target_week(datetime.datetime(2027, 1, 1, 6, 0, tzinfo=UTC)), "2027-W01")

    def test_naive_is_utc_and_aware_is_converted(self):
        self.assertEqual(target_week(datetime.datetime(2026, 12, 18, 6, 0)), "2026-W52")
        # Sunday 23:30 in New York is already Monday in UTC: the week after that Monday.
        ny = datetime.timezone(datetime.timedelta(hours=-5))
        self.assertEqual(target_week(datetime.datetime(2026, 12, 20, 23, 30, tzinfo=ny)), "2026-W53")

    def test_default_now(self):
        self.assertRegex(target_week(), r"^\d{4}-W\d{2}$")
