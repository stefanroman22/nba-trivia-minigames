"""The weekly batch and `manage.py social_drafts`: offline. A fake S3 client records the uploads, the public
URL check, the renderer and the probe are patched, so no socket, ffmpeg or Pillow frame is involved."""
import io
import os
import tempfile
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import DatabaseError, InterfaceError, OperationalError, ProgrammingError
from django.test import TestCase

from trivia.models import SocialPost
from trivia.social import batch
from trivia.tests.social_fixture import load_into_db

WEEK = "2026-W52"
ENV = {
    "SUPABASE_S3_ENDPOINT": "https://s3.example.test", "SUPABASE_S3_REGION": "eu-west-1",
    "SUPABASE_S3_ACCESS_KEY_ID": "k", "SUPABASE_S3_SECRET_ACCESS_KEY": "s",
    "SUPABASE_STORAGE_BUCKET": "bucket", "QUESTIONS_PUBLIC_BASE": "https://cdn.example.test/bucket",
}
GOOD_PROBE = {"width": 1080, "height": 1920, "duration": 15.0, "vcodec": "h264", "pix_fmt": "yuv420p", "has_audio": True}


class FakeS3:
    """Lists one object a page, so every run also pages."""

    def __init__(self):
        self.puts = []
        self.objects = [("social/old.mp4", 10), ("questions/a.json", 10)]

    def put_object(self, **kw):
        self.puts.append(kw)

    def list_objects_v2(self, **kw):
        rows = [o for o in self.objects if o[0].startswith(kw.get("Prefix", ""))]
        page = int(kw.get("ContinuationToken", 0))
        more = page + 1 < len(rows)
        return {"Contents": [{"Key": k, "Size": size} for k, size in rows[page:page + 1]], "IsTruncated": more,
                **({"NextContinuationToken": str(page + 1)} if more else {})}


def fake_render(script, path, fps=30):
    with open(path, "wb") as f:  # content depends on the script so each draft has its own hash
        f.write(repr(script["source"]).encode() * 50)


class BatchTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        load_into_db()

    def setUp(self):
        self.out = tempfile.mkdtemp()
        self.s3 = FakeS3()
        self.check = mock.Mock(return_value=(200, "video/mp4"))
        patches = [
            mock.patch.dict(os.environ, ENV),
            mock.patch.object(batch, "s3_client", return_value=self.s3),
            mock.patch.object(batch, "_http_check", self.check),
            mock.patch.object(batch.render, "render_video", side_effect=fake_render),
            mock.patch.object(batch.render, "probe", return_value=dict(GOOD_PROBE)),
            mock.patch.object(batch, "HTTP_RETRY_WAIT", 0),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def run_batch(self, count=4, dry_run=False, week=WEEK):
        return batch.run_batch(count, week, self.out, dry_run, stdout=io.StringIO())


class CreateDraftsTests(BatchTestCase):
    def test_a_run_creates_four_drafts_uploads_the_videos_then_the_manifest(self):
        result = self.run_batch(4)
        self.assertEqual(len(result["created"]), 4)
        self.assertEqual(result["failed"], [])
        posts = list(SocialPost.objects.order_by("suggested_time"))
        self.assertEqual(len(posts), 4)
        for p in posts:
            self.assertEqual((p.status, p.platform, p.batch), ("draft", "instagram", WEEK))
            self.assertTrue(p.video_url.startswith("https://cdn.example.test/bucket/social/reels/2026-W52/"))
            self.assertTrue(p.video_url.endswith(".mp4"))
            self.assertEqual(p.video_url.rsplit("/", 1)[0] + "/" + p.storage_key.rsplit("/", 1)[1], p.video_url)
            self.assertTrue(p.link_url.endswith("?s=ig"))
            self.assertEqual(p.duration_ms, 15000)
            self.assertEqual(len(p.video_sha256), 64)
            self.assertIn(p.video_sha256[:8], p.storage_key)
            self.assertTrue(5 <= len(p.hashtags) <= 8)
            self.assertNotIn("#", p.caption)
        self.assertEqual(len({p.suggested_time for p in posts}), 4)
        keys = [put["Key"] for put in self.s3.puts]
        self.assertEqual(len(keys), 5)
        self.assertEqual(keys[-1], f"social/reels/{WEEK}/batch.json")
        for put in self.s3.puts[:-1]:
            self.assertEqual(put["ContentType"], "video/mp4")
            self.assertEqual(put["Bucket"], "bucket")
        self.assertEqual(self.s3.puts[-1]["ContentType"], "application/json")
        self.assertEqual(self.check.call_count, 4)

    def test_a_second_run_in_the_same_week_creates_nothing(self):
        self.run_batch(4)
        puts = len(self.s3.puts)
        result = self.run_batch(4)
        self.assertEqual(result["created"], [])
        self.assertEqual(result["existing"], 4)
        self.assertEqual(SocialPost.objects.count(), 4)
        self.assertEqual(len(self.s3.puts), puts)

    def test_a_top_up_takes_the_next_slots_and_new_items(self):
        self.run_batch(3)
        first = list(SocialPost.objects.order_by("suggested_time"))
        result = self.run_batch(5)
        self.assertEqual(len(result["created"]), 2)
        posts = list(SocialPost.objects.order_by("suggested_time"))
        self.assertEqual(len(posts), 5)
        self.assertEqual(len({p.suggested_time for p in posts}), 5)
        self.assertEqual(len({(p.source_game, p.source_qid) for p in posts}), 5)
        self.assertEqual(posts[:3], first)
        manifest = self.s3.puts[-1]
        self.assertIn("batch.json", manifest["Key"])
        self.assertEqual(manifest["Body"].count(b".mp4"), 5)  # earlier keys stay listed

    def test_a_top_up_after_a_failed_draft_fills_the_slot_the_failure_left_free(self):
        from trivia.social import schedule

        slots = schedule.suggest_times(WEEK, 5)
        bad = dict(GOOD_PROBE, width=720)
        with mock.patch.object(batch.render, "probe", side_effect=[GOOD_PROBE, GOOD_PROBE, bad, GOOD_PROBE]):
            first = self.run_batch(4)
        self.assertEqual(len(first["created"]), 3)
        self.assertEqual({p.suggested_time for p in SocialPost.objects.all()}, {slots[0], slots[1], slots[3]})
        second = self.run_batch(4)
        self.assertEqual(len(second["created"]), 1)
        self.assertEqual({p.suggested_time for p in SocialPost.objects.all()}, set(slots[:4]))

    def test_rejected_and_failed_drafts_are_replaced_and_not_proposed_again(self):
        self.run_batch(4)
        dropped = list(SocialPost.objects.order_by("suggested_time")[:3])
        for post, status in zip(dropped, ("rejected", "rejected", "failed")):
            SocialPost.objects.filter(pk=post.pk).update(status=status)
        result = self.run_batch(4)
        self.assertEqual(result["existing"], 1)
        new = SocialPost.objects.filter(pk__in=result["created"])
        self.assertEqual(len(new), 3)
        self.assertEqual({p.suggested_time for p in new}, {p.suggested_time for p in dropped})  # their slots are free
        self.assertEqual(SocialPost.objects.values("source_game", "source_qid").distinct().count(), 7)
        self.assertEqual(self.run_batch(4)["created"], [])

    def test_a_top_up_does_not_repeat_a_player_of_the_week(self):
        for count in (3, 4, 5):
            self.run_batch(count)
        players = [p.script["options"][p.script["answer_index"]]["label"] for p in SocialPost.objects.filter(kind="mvp")]
        self.assertEqual(len(players), len(set(players)))

    def test_count_is_clamped_to_three_and_five(self):
        self.assertEqual(len(self.run_batch(9)["created"]), 5)
        SocialPost.objects.all().delete()
        self.assertEqual(len(self.run_batch(1)["created"]), 3)

    def test_the_log_line_names_the_row_and_the_checks(self):
        out = io.StringIO()
        batch.run_batch(3, WEEK, self.out, False, stdout=out)
        lines = [ln for ln in out.getvalue().splitlines() if ln.startswith("DRAFT ")]
        self.assertEqual(len(lines), 3)
        first = SocialPost.objects.order_by("id").first()
        self.assertIn(f"DRAFT id={first.id} ", out.getvalue())
        self.assertIn("1080x1920 15.0s video/mp4 200 key=social/reels/", lines[0])
        self.assertNotIn("http", out.getvalue())  # the log is a public artifact: keys only, no storage host

    def test_no_logo_or_url_other_than_the_link_in_the_stored_script(self):
        self.run_batch(4)
        for p in SocialPost.objects.all():
            text = repr(p.script).lower()
            self.assertNotIn("logo", text)
            self.assertNotIn("http", text)


class GuardTests(BatchTestCase):
    def test_a_listing_over_the_budget_uploads_nothing(self):
        half = batch.STORAGE_BUDGET_BYTES // 2 + 1
        self.s3.objects = [("social/a.mp4", half), ("questions/a.json", 10), ("social/b.mp4", half)]
        with self.assertRaises(CommandError) as cm:
            self.run_batch(4)
        self.assertIn("storage budget reached", str(cm.exception))
        self.assertIn("ask the owner", str(cm.exception))
        self.assertEqual(self.s3.puts, [])
        self.assertEqual(SocialPost.objects.count(), 0)
        self.assertIn("under social/", str(cm.exception))

    def test_a_full_bucket_uploads_nothing_even_when_the_videos_are_few(self):
        self.s3.objects = [("social/a.mp4", 10), ("questions/a.json", batch.BUCKET_LIMIT_BYTES)]
        with self.assertRaises(CommandError) as cm:
            self.run_batch(4)
        self.assertIn("in the whole bucket; ask the owner", str(cm.exception))
        self.assertEqual(self.s3.puts, [])
        self.assertEqual(SocialPost.objects.count(), 0)

    def test_storage_used_sums_every_page(self):
        self.s3.objects = [("social/a.mp4", 1), ("questions/a.json", 20), ("social/b.mp4", 300), ("socialite.json", 4000)]
        self.assertEqual(batch._storage_used(self.s3, "bucket"), (301, 4321))

    def test_a_file_over_max_video_bytes_is_not_uploaded(self):
        with mock.patch.object(batch, "MAX_VIDEO_BYTES", 10):
            result = self.run_batch(3)
        self.assertEqual(result["created"], [])
        self.assertEqual(len(result["failed"]), 3)
        self.assertEqual(self.s3.puts, [])

    def test_a_render_error_leaves_no_temp_file(self):
        with mock.patch.object(batch.render, "render_video", side_effect=batch.render.RenderError("ffmpeg exited with 1")):
            result = self.run_batch(3)
        self.assertEqual(result["created"], [])
        self.assertEqual(len(result["failed"]), 3)
        self.assertIn("render failed", result["failed"][0])
        self.assertEqual(os.listdir(self.out), [])

    def test_a_render_error_after_the_file_was_started_removes_it(self):
        def half_written(script, path, fps=30):
            with open(path, "wb") as f:
                f.write(b"partial")
            raise batch.render.RenderError("ffmpeg exited with 1")

        with mock.patch.object(batch.render, "render_video", side_effect=half_written):
            self.run_batch(3)
        self.assertEqual(os.listdir(self.out), [])

    def test_a_wrong_probe_result_fails_that_draft(self):
        bad = dict(GOOD_PROBE, width=720, height=1280)
        with mock.patch.object(batch.render, "probe", side_effect=[bad, GOOD_PROBE, GOOD_PROBE, GOOD_PROBE]):
            result = self.run_batch(4)
        self.assertEqual(len(result["created"]), 3)
        self.assertEqual(len(result["failed"]), 1)
        self.assertIn("720x1280", result["failed"][0])

    def test_a_video_longer_than_30_seconds_fails(self):
        with mock.patch.object(batch.render, "probe", return_value=dict(GOOD_PROBE, duration=31.0)):
            result = self.run_batch(3)
        self.assertEqual(result["created"], [])
        self.assertIn("duration", result["failed"][0])

    def test_a_failed_url_check_creates_no_row_for_that_draft(self):
        # every try of one URL answers HTML (the check retries), the others are fine
        broken = []  # the first series-winner URL seen

        def answer(url):
            if "/series-winner-" in url and not broken:
                broken.append(url)
            return (200, "text/html") if broken and url == broken[0] else (200, "video/mp4")

        self.check.side_effect = answer
        result = self.run_batch(4)
        self.assertEqual(len(result["created"]), 3)
        self.assertEqual(len(result["failed"]), 1)
        self.assertEqual(self.check.call_count, 3 + batch.HTTP_ATTEMPTS)
        self.assertIn("orphan object", result["failed"][0])
        self.assertEqual(SocialPost.objects.count(), 3)

    def test_a_content_type_with_parameters_passes(self):
        self.check.return_value = (200, "video/mp4; charset=binary")
        self.assertEqual(len(self.run_batch(3)["created"]), 3)

    def test_missing_storage_settings_stop_the_run_before_rendering(self):
        with mock.patch.dict(os.environ, {"SUPABASE_STORAGE_BUCKET": ""}):
            with self.assertRaises(CommandError):
                self.run_batch(3)
        batch.render.render_video.assert_not_called()

    def test_a_malformed_week_is_rejected(self):
        with self.assertRaises(ValueError):
            self.run_batch(3, week="next week")


class MissingTableTests(BatchTestCase):
    def test_a_missing_table_stops_the_run_and_names_the_database_error(self):
        for error in (OperationalError("no such table: trivia_socialpost"),
                      ProgrammingError('relation "trivia_socialpost" does not exist')):
            with mock.patch.object(SocialPost.objects, "filter", side_effect=error):
                with self.assertRaises(CommandError) as cm:
                    self.run_batch(3)
            self.assertIn("SocialPost table missing", str(cm.exception))
            self.assertIn(str(error), str(cm.exception))
        self.assertEqual(self.s3.puts, [])

    def test_a_dry_run_treats_a_missing_table_as_nothing_used_yet(self):
        with mock.patch.object(SocialPost.objects, "filter", side_effect=OperationalError("no such table")):
            result = batch.run_batch(3, WEEK, self.out, True, stdout=io.StringIO())
        self.assertEqual(len(result["rendered"]), 3)

    def test_another_database_error_is_named_by_class_only(self):
        # Postgres words a refused login or a wrong database much like a missing table, and adds the host and user.
        errors = (OperationalError('connection to server at "db.example.test" failed: FATAL: role "someone" does not exist'),
                  OperationalError('FATAL: database "somedb" does not exist'),
                  InterfaceError("connection already closed"), DatabaseError("connection lost"))
        for error in errors:
            for dry_run in (False, True):
                with mock.patch.object(SocialPost.objects, "filter", side_effect=error):
                    with self.assertRaises(CommandError) as cm:
                        batch.run_batch(3, WEEK, self.out, dry_run, stdout=io.StringIO())
                self.assertEqual(str(cm.exception), f"database error while reading SocialPost: {error.__class__.__name__}")
                self.assertTrue(cm.exception.__suppress_context__)

    def test_a_lost_connection_while_saving_is_named_by_class_only(self):
        with mock.patch.object(SocialPost.objects, "create", side_effect=OperationalError('server at "db.example.test"')):
            result = self.run_batch(3)
        self.assertEqual(len(result["failed"]), 3)
        self.assertTrue(result["failed"][0].endswith("row not created: OperationalError"), result["failed"][0])


class DryRunTests(BatchTestCase):
    def test_dry_run_renders_but_makes_no_client_call_and_no_row(self):
        for name in ("SUPABASE_S3_ENDPOINT", "SUPABASE_STORAGE_BUCKET"):  # no storage settings needed
            os.environ.pop(name, None)
        out = io.StringIO()
        with mock.patch.object(batch, "s3_client", side_effect=AssertionError("storage touched")):
            result = batch.run_batch(3, WEEK, self.out, True, stdout=out)
        self.assertEqual(len(result["rendered"]), 3)
        self.assertEqual(result["created"], [])
        self.assertEqual(SocialPost.objects.count(), 0)
        self.assertEqual(self.s3.puts, [])
        self.check.assert_not_called()
        lines = [ln for ln in out.getvalue().splitlines() if ln.startswith("DRAFT ")]
        self.assertEqual(len(lines), 3)
        for line in lines:
            self.assertIn("DRAFT id=- ", line)
            self.assertIn("1080x1920 15.0s video/mp4 dry-run key=social/reels/", line)
        self.assertEqual(len([f for f in os.listdir(self.out) if f.endswith(".mp4")]), 3)


class CommandTests(BatchTestCase):
    def call(self, *args):
        out, err = io.StringIO(), io.StringIO()
        call_command("social_drafts", *args, "--out", self.out, "--week", WEEK, stdout=out, stderr=err)
        return out.getvalue(), err.getvalue()

    def test_command_creates_the_default_four(self):
        out, _ = self.call()
        self.assertEqual(SocialPost.objects.count(), 4)
        self.assertIn(f"week {WEEK}: 4 new drafts (4 in total)", out)

    def test_dry_run_flag_writes_no_row(self):
        out, _ = self.call("--dry-run", "--count", "3")
        self.assertEqual(SocialPost.objects.count(), 0)
        self.assertIn("dry-run", out)

    def test_fewer_than_three_drafts_is_an_error(self):
        self.check.side_effect = [(200, "video/mp4")] + [(404, "text/html")] * 30
        with self.assertRaises(CommandError):
            self.call("--count", "3")
        self.assertEqual(SocialPost.objects.count(), 1)

    def test_a_week_already_full_is_not_an_error(self):
        self.call()
        out, _ = self.call()
        self.assertIn("0 new drafts (4 in total)", out)
