"""The once-per-day gate for the daily solo games (trivia.wordle_daily): Contexto mirrors Wordle.

GET  /trivia/<game>/daily-status/  -> { locked, next_reset_at, day }
POST /trivia/<game>/daily-play/    -> records the play; 423 once played today (per account OR device)
The day is the Europe/Paris civil day; tests pin the clock instead of reading the wall clock.
"""
import datetime
import hashlib
import json
import os
import subprocess
import sys
from io import StringIO
from types import SimpleNamespace
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from django.urls import reverse
from rest_framework.parsers import JSONParser
from rest_framework.request import Request
from rest_framework.test import APIClient, APIRequestFactory

from backend.throttles import WordlePlayRateThrottle
from trivia import wordle_daily
from trivia.models import WordleDailyWord, WordlePlay

User = get_user_model()
DAY = datetime.date(2026, 10, 16)


class _Clock(datetime.datetime):
    """datetime.datetime whose now() is `instant` (an aware UTC datetime)."""

    instant = None

    @classmethod
    def now(cls, tz=None):
        return cls.instant.astimezone(tz)


def _frozen_at(instant):
    """Patch wordle_daily's clock to `instant` (the module reads `datetime.datetime.now`)."""
    _Clock.instant = instant
    fake = SimpleNamespace(
        datetime=_Clock, date=datetime.date, time=datetime.time,
        timedelta=datetime.timedelta, timezone=datetime.timezone,
    )
    return patch("trivia.wordle_daily.datetime", fake)


def _utc(*args):
    return datetime.datetime(*args, tzinfo=datetime.timezone.utc)


class DailyGateTests(TestCase):
    def setUp(self):
        cache.clear()  # throttle counters
        self.api = APIClient()
        self.today = patch("trivia.wordle_daily.cet_today", return_value=DAY)
        self.today.start()

    def tearDown(self):
        self.today.stop()
        cache.clear()

    def status(self, game, device="dev-a", client=None):
        return (client or self.api).get(reverse(f"{game}-daily-status"), {"device_id": device})

    def play(self, game, device="dev-a", client=None):
        return (client or self.api).post(reverse(f"{game}-daily-play"), {"device_id": device}, format="json")

    def signed_in(self):
        user = User.objects.create_user(username="Baller", email="baller@example.com", password="x")
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    def test_contexto_status_is_unlocked_before_the_first_play(self):
        r = self.status("contexto")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"locked": False, "next_reset_at": "2026-10-16T22:00:00Z", "day": "2026-10-16"})  # Paris midnight
        self.assertFalse(WordlePlay.objects.exists())  # read-only

    def test_status_names_the_day_without_using_it_up(self):
        """The client loads that day's question first and records the play only once it loaded."""
        for game in ("contexto", "wordle"):
            self.assertEqual(self.status(game).json()["day"], "2026-10-16")
        self.assertFalse(WordlePlay.objects.exists())
        self.assertEqual(self.play("contexto").json()["day"], self.status("contexto").json()["day"])

    def test_contexto_play_returns_the_paris_day_and_locks_the_device(self):
        r = self.play("contexto")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"day": "2026-10-16", "next_reset_at": "2026-10-16T22:00:00Z"})
        row = WordlePlay.objects.get()
        self.assertEqual((row.game, row.device_id, row.user, row.play_date), ("contexto", "dev-a", None, DAY))
        self.assertTrue(self.status("contexto").json()["locked"])

    def test_a_guest_device_second_play_is_refused(self):
        self.play("contexto")
        r = self.play("contexto")
        self.assertEqual(r.status_code, 423)
        self.assertEqual(r.json()["locked"], True)
        self.assertEqual(r.json()["next_reset_at"], "2026-10-16T22:00:00Z")
        self.assertEqual(WordlePlay.objects.count(), 1)
        # Another device is a different guest.
        self.assertEqual(self.play("contexto", device="dev-b").status_code, 200)

    def test_an_account_second_play_is_refused_from_any_device(self):
        user, client = self.signed_in()
        self.assertEqual(self.play("contexto", client=client).status_code, 200)
        self.assertEqual(WordlePlay.objects.get().user, user)
        # Same account, a new browser.
        self.assertEqual(self.play("contexto", device="dev-new", client=client).status_code, 423)
        self.assertTrue(self.status("contexto", device="dev-new", client=client).json()["locked"])
        # Logged out on the same browser: the device id still holds the lock.
        self.assertEqual(self.play("contexto").status_code, 423)

    def test_the_games_have_separate_gates(self):
        WordleDailyWord.objects.create(date=DAY, word="JAMES")
        self.assertEqual(self.play("contexto").status_code, 200)
        self.assertFalse(self.status("wordle").json()["locked"])
        r = self.play("wordle")
        self.assertEqual((r.status_code, r.json()["series"]), (200, ["JAMES"]))
        self.assertEqual(self.play("wordle").status_code, 423)
        self.assertEqual(sorted(WordlePlay.objects.values_list("game", flat=True)), ["contexto", "wordle"])

    def test_a_play_with_no_identity_is_not_gated(self):
        self.assertEqual(self.play("contexto", device="").status_code, 200)
        self.assertEqual(self.play("contexto", device="").status_code, 200)

    def test_the_next_day_unlocks(self):
        self.play("contexto")
        self.today.stop()
        with patch("trivia.wordle_daily.cet_today", return_value=DAY + datetime.timedelta(days=1)):
            self.assertFalse(self.status("contexto").json()["locked"])
            self.assertEqual(self.play("contexto").json()["day"], "2026-10-17")
        self.today.start()


class DailyPlayThrottleTests(TestCase):
    """C-17: a guest's daily play is throttled by device id under a per-IP ceiling. Rates are patched small;
    429 is the throttle, any other status got through (423 is the once-per-day gate)."""

    IP, OTHER_IP = "10.2.0.1", "10.2.0.2"
    setUp = DailyGateTests.setUp
    tearDown = DailyGateTests.tearDown
    signed_in = DailyGateTests.signed_in

    def rates(self, **rates):
        """rates(wordle_play="2/hour") patches the "wordle-play" scope."""
        return patch.dict(
            WordlePlayRateThrottle.THROTTLE_RATES, {k.replace("_", "-"): v for k, v in rates.items()}
        )

    def code(self, device=None, ip=IP, game="wordle", client=None):
        if game == "wordle":
            WordleDailyWord.objects.get_or_create(date=DAY, defaults={"word": "JAMES"})
        body = {} if device is None else {"device_id": device}
        return (client or self.api).post(
            reverse(f"{game}-daily-play"), body, format="json", REMOTE_ADDR=ip
        ).status_code

    def device_counter(self, device):
        digest = hashlib.sha256(device.encode("utf-8")).hexdigest()[:32]
        return cache.get(f"throttle_wordle-play_device-{digest}")

    def test_two_guest_devices_behind_one_ip_have_separate_buckets(self):
        with self.rates(wordle_play="2/hour", wordle_play_guest_ip="10/hour"):
            self.assertEqual([self.code("dev-a") for _ in range(3)], [200, 423, 429])
            self.assertEqual(self.code("dev-b"), 200)

    def test_a_guest_without_a_device_id_is_keyed_by_ip(self):
        # The ceiling of 1 does not apply: it counts only requests that carry a device id.
        with self.rates(wordle_play="2/hour", wordle_play_guest_ip="1/hour"):
            self.assertEqual([self.code() for _ in range(3)], [200, 200, 429])
            self.assertEqual(self.code(ip=self.OTHER_IP), 200)

    def test_rotating_device_ids_from_one_ip_stops_at_the_ceiling(self):
        with self.rates(wordle_play="20/hour", wordle_play_guest_ip="3/hour"):
            self.assertEqual([self.code(d) for d in ("d1", "d2", "d3", "d4")], [200, 200, 200, 429])
            self.assertIsNotNone(self.device_counter("d3"))
            self.assertIsNone(self.device_counter("d4"))  # the refused request left no counter behind
            self.assertEqual(self.code("d5", ip=self.OTHER_IP), 200)

    def test_a_signed_in_player_is_keyed_by_account(self):
        _, client = self.signed_in()
        with self.rates(wordle_play="2/hour", wordle_play_guest_ip="1/hour"):
            codes = [
                self.code("dev-a", ip=self.IP, client=client),
                self.code("dev-b", ip=self.OTHER_IP, client=client),
                self.code("dev-b", ip=self.OTHER_IP, client=client),
            ]
        self.assertEqual(codes, [200, 423, 429])

    def test_contexto_has_its_own_ceiling(self):
        with self.rates(wordle_play_guest_ip="1/hour", contexto_play_guest_ip="1/hour"):
            self.assertEqual([self.code("d1"), self.code("d2")], [200, 429])
            self.assertEqual(
                [self.code("d3", game="contexto"), self.code("d4", game="contexto")], [200, 429]
            )

    def test_a_body_that_is_not_an_object_is_keyed_by_ip(self):
        # Asked of the throttle itself: the view behind it does not accept such a body.
        raw = APIRequestFactory().post("/", ["dev-a"], format="json", REMOTE_ADDR=self.IP)
        request = Request(raw, parsers=[JSONParser()])
        throttle = WordlePlayRateThrottle()
        self.assertEqual(throttle.get_cache_key(request, None), f"throttle_wordle-play_{self.IP}")
        self.assertTrue(throttle.allow_request(request, None))

    def test_a_malformed_body_is_a_400_counted_by_ip_and_records_no_play(self):
        def post(ip):
            return self.api.post(
                reverse("contexto-daily-play"), "{", content_type="application/json", REMOTE_ADDR=ip
            ).status_code

        with self.rates(contexto_play="2/hour"):
            self.assertEqual([post(self.IP) for _ in range(3)], [400, 400, 429])
            self.assertEqual(self.code(game="contexto"), 429)  # the same bucket as a guest without a device id
            self.assertEqual(post(self.OTHER_IP), 400)
        self.assertFalse(WordlePlay.objects.exists())

    def test_the_rates(self):
        rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        for game in ("wordle", "contexto"):
            self.assertEqual(rates[f"{game}-play"], "20/hour")
            self.assertEqual(rates[f"{game}-play-guest-ip"], "120/hour")

    def test_the_database_cache_tier_outlasts_addresses_rotating_device_ids(self):
        # settings.py picks the tier at import, so read it in a fresh interpreter. Any DATABASE_URL selects
        # it (sqlite here, never connected to); an empty REDIS_URL keeps a developer's .env from winning.
        proc = subprocess.run(
            [sys.executable, "-c", "import json; from backend.settings import CACHES; print(json.dumps(CACHES))"],
            cwd=settings.BASE_DIR, capture_output=True, text=True, timeout=120,
            env={**os.environ, "DATABASE_URL": "sqlite://:memory:", "REDIS_URL": ""},
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        tier = json.loads(proc.stdout.strip().splitlines()[-1])["default"]
        self.assertEqual(tier["BACKEND"], "django.core.cache.backends.db.DatabaseCache")
        rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        per_address = sum(int(rates[f"{g}-play-guest-ip"].split("/")[0]) + 1 for g in ("wordle", "contexto"))
        self.assertGreaterEqual(tier.get("OPTIONS", {}).get("MAX_ENTRIES", 300), 50 * per_address)


class ParisMidnightTests(TestCase):
    """The day flips at Paris midnight (22:00 UTC in summer time), not at UTC midnight."""

    def setUp(self):
        cache.clear()
        self.api = APIClient()

    def tearDown(self):
        cache.clear()

    def play(self):
        return self.api.post(reverse("contexto-daily-play"), {"device_id": "dev-a"}, format="json")

    def status(self):
        return self.api.get(reverse("contexto-daily-status"), {"device_id": "dev-a"}).json()

    def test_flip_at_paris_midnight(self):
        with _frozen_at(_utc(2026, 10, 16, 21, 59)):  # 23:59 Paris on the 16th
            self.assertEqual(self.play().json()["day"], "2026-10-16")
            self.assertTrue(self.status()["locked"])
        with _frozen_at(_utc(2026, 10, 16, 22, 0)):  # 00:00 Paris on the 17th, still the 16th in UTC
            self.assertEqual(self.status(), {"locked": False, "next_reset_at": "2026-10-17T22:00:00Z", "day": "2026-10-17"})
            self.assertEqual(self.play().json()["day"], "2026-10-17")

    def test_winter_time_flips_an_hour_later_in_utc(self):
        with _frozen_at(_utc(2026, 12, 1, 22, 30)):  # 23:30 Paris (CET = UTC+1)
            self.assertEqual(self.play().json(), {"day": "2026-12-01", "next_reset_at": "2026-12-01T23:00:00Z"})
        with _frozen_at(_utc(2026, 12, 1, 23, 0)):
            self.assertEqual(self.play().json()["day"], "2026-12-02")


class PruneTests(TestCase):
    def test_prune_keeps_only_todays_plays_of_every_game(self):
        yesterday = DAY - datetime.timedelta(days=1)
        for game in ("wordle", "contexto"):
            WordlePlay.objects.create(device_id=f"old-{game}", game=game, play_date=yesterday)
            WordlePlay.objects.create(device_id=f"new-{game}", game=game, play_date=DAY)
        self.assertEqual(wordle_daily.prune_stale_plays(DAY), 2)
        self.assertEqual(
            sorted(WordlePlay.objects.values_list("device_id", flat=True)), ["new-contexto", "new-wordle"]
        )

    def test_the_daily_job_prunes_contexto_plays_too(self):
        WordleDailyWord.objects.create(date=DAY, word="JAMES")
        WordlePlay.objects.create(device_id="old", game="contexto", play_date=DAY - datetime.timedelta(days=1))
        WordlePlay.objects.create(device_id="new", game="contexto", play_date=DAY)
        with patch("trivia.wordle_daily.cet_today", return_value=DAY):
            call_command("pick_daily_wordle", stdout=StringIO())
        self.assertEqual(list(WordlePlay.objects.values_list("device_id", flat=True)), ["new"])


class MigrationTests(TransactionTestCase):
    """0015 adds `game` to the play gate: existing rows become Wordle plays, nothing is lost."""

    before = [("trivia", "0014_seed_smoy_1989_correction")]
    after = [("trivia", "0015_daily_play_game")]

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_plays_become_wordle_plays(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.before)
        old_apps = executor.loader.project_state(self.before).apps
        OldPlay = old_apps.get_model("trivia", "WordlePlay")
        OldPlay.objects.create(device_id="dev-a", play_date=DAY)
        OldPlay.objects.create(device_id="dev-b", play_date=DAY)

        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(self.after)
        NewPlay = executor.loader.project_state(self.after).apps.get_model("trivia", "WordlePlay")
        self.assertEqual(
            sorted(NewPlay.objects.values_list("device_id", "game", "play_date")),
            [("dev-a", "wordle", DAY), ("dev-b", "wordle", DAY)],
        )
        # A backend still on the old code inserts without the column: the database fills in "wordle".
        with connection.cursor() as cur:
            cur.execute(
                "INSERT INTO trivia_wordleplay (device_id, play_date, created_at) VALUES (%s, %s, %s)",
                ["dev-c", DAY, _utc(2026, 10, 16, 12, 0)],
            )
        self.assertEqual(NewPlay.objects.get(device_id="dev-c").game, "wordle")
        # The same device may now hold one play per game for the day.
        NewPlay.objects.create(device_id="dev-a", game="contexto", play_date=DAY)
        self.assertEqual(NewPlay.objects.filter(device_id="dev-a").count(), 2)
