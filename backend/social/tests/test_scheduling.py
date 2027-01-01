import datetime
from unittest import mock

import requests
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from social import buffer, reading, scheduling
from social.models import SocialMetric, SocialPost, SocialVariant
from social.tests.test_api import BASE, Base

TAGS = ["#NBA", "#NBATrivia", "#hoops"]
URL = "https://files.test/v.mp4"


class FakeBuffer:
    """Stands in for requests.post: answers like Buffer and remembers what it was asked."""

    def __init__(self):
        self.asked, self.asset, self.create, self.delete = [], "ready", {"post": {"id": "b1"}}, {"id": "b1"}
        self.post = {"id": "b1", "status": "scheduled"}
        self.edit = {"__typename": "PostActionSuccess", "post": {"id": "b1", "status": "sending"}}
        self.rows = None  # what the list of posts holds; None: only self.post

    def __call__(self, url, json=None, headers=None, timeout=None):
        self.asked.append((url, json))
        res = mock.Mock(status_code=200, ok=True)
        if url == buffer.UPLOADS:
            res.json.return_value = {"id": "a1", "status": self.asset}
            return res
        query = json["query"]
        if "organizations" in query:
            data = {"account": {"organizations": [{"id": "o1"}]}}
        elif "channels(" in query:
            data = {"channels": [
                {"id": f"c-{s}", "name": "swishquest", "service": s, "isDisconnected": s == "instagram", "isLocked": False}
                for s in ("tiktok", "youtube", "instagram", "pinterest")]}
        elif "posts(" in query:
            rows = ([self.post] if self.post else []) if self.rows is None else self.rows
            data = {"posts": {"edges": [{"node": {"channelId": "c-tiktok", **r}} for r in rows],
                              "pageInfo": {"hasNextPage": False, "endCursor": None}}}
        elif "assets(" in query:
            data = {"assets": {"edges": [{"node": {"id": "a1", "status": self.asset}}]}}
        elif "createPost" in query:
            if isinstance(self.create, Exception):
                raise self.create
            data = {"createPost": self.create}
        elif "editPost" in query:
            if isinstance(self.edit, Exception):
                raise self.edit
            data = {"editPost": self.edit}
        elif "deletePost" in query:
            data = {"deletePost": self.delete}
        else:
            data = {"post": self.post}
            if self.post is None:
                res.json.return_value = {"data": None, "errors": [{"message": "no", "extensions": {"code": "NOT_FOUND"}}]}
                return res
        res.json.return_value = {"data": data}
        return res

    def count(self, word):
        return sum(word in (j or {}).get("query", "") for _, j in self.asked)

    def sent(self, word="createPost"):
        return next(j["variables"]["input"] for _, j in self.asked if word in j.get("query", ""))


@override_settings(BUFFER_API_KEY="secret")
class BufferBase(Base):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.buffer = FakeBuffer()
        # Everything Buffer can do, whatever its plan allows today. OnlyByHandTests has the real list.
        for p in (mock.patch("requests.post", self.buffer), mock.patch("social.buffer.BY_HAND", set()),
                  mock.patch("social.media.view_urls", lambda keys, request: {k: URL for k in keys if k})):
            p.start()
            self.addCleanup(p.stop)

    def planned(self, platform="tiktok", media=True, **delta):
        post = self.make(variants={platform: {"text": "Beat a friend at NBA trivia", "hashtags": TAGS[:2] if platform == "shorts" else TAGS}})
        if media:
            SocialPost.objects.filter(pk=post["id"]).update(media_key=f"posts/{post['id']}/{'a' * 32}.mp4")
        vid = self.variant(post, platform)["id"]
        SocialVariant.objects.filter(pk=vid).update(status="planned", planned_at=timezone.now() + datetime.timedelta(**(delta or {"days": 1})))
        return vid

    def press(self, vid, what="schedule", **body):
        return self.api.post(f"{BASE}variants/{vid}/{what}/", body, format="json")

    def get(self, vid):
        return SocialVariant.objects.get(pk=vid)

    def scheduled(self, **values):
        vid = self.planned()
        SocialVariant.objects.filter(pk=vid).update(**{"status": "scheduled", "external_id": "b1", **values})
        return vid


@override_settings(BUFFER_API_KEY="secret")
class SchedulingTests(BufferBase):
    def test_only_admins(self):
        vid = self.planned()
        self.api.force_authenticate(self.player)
        for path in (f"variants/{vid}/schedule/", f"variants/{vid}/take-back/", "sync/"):
            self.assertEqual(self.api.post(BASE + path).status_code, 403)
        self.assertEqual(self.buffer.asked, [])

    def test_the_panel_sees_the_accounts(self):
        data = self.api.get(BASE + "posts/").data
        self.assertEqual([(c["platform"], c["ok"]) for c in data["connected"]], [("tiktok", True), ("instagram", False), ("shorts", True)])
        with override_settings(BUFFER_API_KEY=""):
            data = self.api.get(BASE + "posts/").data
        self.assertEqual((data["connected"], data["service_ready"]), ([], False))

    def test_schedule_hands_over_the_right_post_once(self):
        vid = self.planned()
        res = self.press(vid)
        self.assertEqual((res.status_code, res.data["preparing"]), (200, False), res.data)
        sent = self.buffer.sent()
        self.assertEqual(sent["metadata"], {"tiktok": {"isBrandOrganic": True}})
        self.assertEqual(sent["channelId"], "c-tiktok")
        self.assertEqual(sent["text"], "Beat a friend at NBA trivia #NBA #NBATrivia #hoops")
        self.assertEqual(sent["assets"], [{"video": {"id": "a1"}}])
        self.assertEqual((sent["mode"], sent["schedulingType"]), ("customScheduled", "automatic"))
        self.assertEqual(sent["dueAt"][:16], self.get(vid).planned_at.astimezone(datetime.timezone.utc).isoformat()[:16])
        self.assertEqual((self.get(vid).status, self.get(vid).external_id, self.get(vid).asset_id), ("scheduled", "b1", ""))
        self.assertEqual(self.press(vid).status_code, 400)
        self.assertEqual(self.buffer.count("createPost"), 1)

    def test_a_short_gets_a_title(self):
        self.assertEqual(self.press(self.planned("shorts")).status_code, 200)
        sent = self.buffer.sent()
        self.assertEqual(sent["metadata"]["youtube"]["title"], "Beat a friend at NBA trivia")
        self.assertIn("https://swishquest.com", sent["text"])
        self.assertIn("#NBATrivia", sent["text"])

    def test_a_video_that_is_still_read_is_uploaded_once(self):
        vid = self.planned()
        self.buffer.asset = "processing"
        self.assertTrue(self.press(vid).data["preparing"])
        self.assertTrue(self.press(vid).data["preparing"])
        self.assertEqual(self.get(vid).status, "planned")
        self.buffer.asset = "ready"
        self.assertFalse(self.press(vid).data["preparing"])
        self.assertEqual(sum(u == buffer.UPLOADS for u, _ in self.buffer.asked), 1)

    def test_refused_before_anything_is_sent(self):
        for vid in (self.planned(media=False), self.planned(minutes=2), self.planned("instagram"), self.planned("facebook")):
            self.assertEqual(self.press(vid).status_code, 400)
            self.assertEqual(self.get(vid).status, "planned")
        self.assertEqual(self.buffer.count("createPost"), 0)

    def test_a_refusal_leaves_the_plan(self):
        vid = self.planned()
        self.buffer.create = {"message": "Personal profiles need reminders"}
        res = self.press(vid)
        self.assertEqual(res.status_code, 400)
        self.assertIn("Personal profiles", res.data["error"])
        self.assertEqual(self.get(vid).status, "planned")

    def test_no_answer_is_never_sent_again_by_itself(self):
        vid = self.planned()
        self.buffer.create = requests.ReadTimeout()
        self.assertEqual(self.press(vid).data["error"], scheduling.LOOK_FIRST)
        self.assertEqual((self.get(vid).status, self.get(vid).error), ("failed", scheduling.LOOK_FIRST))

    def test_take_back(self):
        vid = self.scheduled()
        self.assertEqual(self.press(vid, "take-back").status_code, 200)
        self.assertEqual((self.get(vid).status, self.get(vid).external_id), ("planned", ""))

    def test_take_back_too_late_shows_it_online(self):
        vid = self.scheduled()
        self.buffer.delete = {"message": "already sent"}
        self.buffer.post = {"id": "b1", "status": "sent", "sentAt": timezone.now().isoformat(), "externalLink": "https://tiktok.com/1"}
        self.assertEqual(self.press(vid, "take-back").status_code, 200)
        self.assertEqual((self.get(vid).status, self.get(vid).url), ("posted", "https://tiktok.com/1"))

    def test_take_back_refused_stays_scheduled(self):
        vid = self.scheduled()
        self.buffer.delete = {"message": "busy"}
        self.assertEqual(self.press(vid, "take-back").status_code, 400)
        self.assertEqual(self.get(vid).status, "scheduled")

    def test_the_file_of_a_scheduled_post_stays(self):
        v = self.get(self.scheduled())
        res = self.api.patch(f"{BASE}posts/{v.post_id}/", {"media_key": f"posts/{v.post_id}/{'b' * 32}.mp4"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_sync_reads_the_post_and_its_numbers(self):
        vid = self.scheduled()
        sent = timezone.now() - datetime.timedelta(hours=1)
        self.buffer.post = {"id": "b1", "status": "sent", "sentAt": sent.isoformat(), "externalLink": "https://tiktok.com/1",
                            "metricsUpdatedAt": timezone.now().isoformat(),
                            "metrics": [{"type": "views", "value": 120.0}, {"type": "reactions", "value": 9}, {"type": "shares", "value": 2}]}
        self.assertTrue(self.api.post(BASE + "sync/").data["changed"])
        m = SocialMetric.objects.get(variant_id=vid)
        self.assertEqual((m.views, m.likes, m.shares, m.source), (120, 9, 2, "buffer"))
        self.assertEqual(self.get(vid).status, "posted")
        self.assertFalse(self.api.post(BASE + "sync/").data["changed"])  # not twice within ten minutes
        self.assertEqual(self.buffer.count("posts("), 1)

    def test_sync_shows_failed_moved_and_removed_posts(self):
        vid = self.scheduled()
        due = (timezone.now() + datetime.timedelta(days=3)).replace(microsecond=0)
        self.buffer.post = {"id": "b1", "status": "scheduled", "dueAt": due.isoformat()}
        reading.sync()
        self.assertEqual(self.get(vid).planned_at, due)
        cache.clear()
        self.buffer.post = {"id": "b1", "status": "error", "error": {"message": "Video too long"}}
        reading.sync()
        self.assertEqual((self.get(vid).status, self.get(vid).error), ("failed", "Video too long"))
        cache.clear()
        gone = self.scheduled(external_id="b2")
        self.buffer.post = None
        reading.sync()
        self.assertEqual((self.get(gone).status, self.get(gone).error), ("failed", "It was removed in Buffer."))

    def test_a_refused_key_is_explained(self):
        with mock.patch("requests.post", return_value=mock.Mock(status_code=401)):
            data = self.api.get(BASE + "posts/").data
        self.assertIn("Vercel", data["service_error"])
        self.assertEqual(data["connected"], [])

    def test_post_now(self):
        vid = self.planned()
        self.assertEqual(self.press(vid, now=True).status_code, 200)
        self.assertEqual(self.buffer.sent()["mode"], "shareNow")
        self.assertNotIn("dueAt", self.buffer.sent())
        self.assertEqual((self.get(vid).status, self.get(vid).external_id), ("scheduled", "b1"))
        self.assertLessEqual(self.get(vid).planned_at, timezone.now())
        self.assertEqual(self.press(vid, now=True).status_code, 400)
        self.assertEqual(self.buffer.count("createPost") + self.buffer.count("editPost"), 1)

    def test_what_became_of_it_is_asked_right_after(self):
        vid = self.planned()
        post = self.press(vid, now=True).data["post"]["id"]
        self.buffer.post = {"id": "b1", "status": "sent", "sentAt": timezone.now().isoformat(), "externalLink": "https://tiktok.com/1"}
        res = self.api.post(f"{BASE}posts/{post}/check/")
        self.assertEqual(self.get(vid).status, "posted")
        self.assertEqual(self.variant(res.data["post"], "tiktok")["url"], "https://tiktok.com/1")
        self.api.force_authenticate(self.player)
        self.assertEqual(self.api.post(f"{BASE}posts/{post}/check/").status_code, 403)

    def test_a_draft_here_gets_its_time_with_the_press(self):
        vid = self.planned()
        SocialVariant.objects.filter(pk=vid).update(status="draft", planned_at=None)
        self.assertEqual(self.press(vid).status_code, 400)
        when = (timezone.now() + datetime.timedelta(days=2)).replace(microsecond=0)
        self.assertEqual(self.press(vid, planned_at=when.isoformat()).status_code, 200)
        self.assertEqual((self.get(vid).status, self.get(vid).planned_at), ("scheduled", when))

    def test_a_scheduled_post_goes_out_now_as_the_same_post(self):
        vid = self.scheduled()
        self.buffer.post |= {"text": "Beat a friend at NBA trivia #NBA #NBATrivia #hoops"}
        self.assertEqual(self.press(vid, now=True).status_code, 200)
        self.assertEqual(self.buffer.sent("editPost")["id"], "b1")
        self.assertEqual(self.buffer.count("createPost"), 0)

    def test_a_refused_post_now_keeps_the_plan(self):
        vid = self.planned()
        was = self.get(vid).planned_at
        self.buffer.create = {"message": "No"}
        self.press(vid, now=True)
        self.assertEqual((self.get(vid).status, self.get(vid).planned_at), ("planned", was))

    def test_after_no_answer_a_retry_looks_in_buffer_first(self):
        for answer in (requests.ReadTimeout(), {"__typename": "UnexpectedError", "message": "oops"}):
            SocialPost.objects.all().delete()
            cache.clear()
            self.buffer.asked = []
            vid = self.planned()
            self.buffer.create, self.buffer.rows = answer, []
            self.assertEqual(self.press(vid, now=True).data["error"], scheduling.LOOK_FIRST)
            self.buffer.create = {"post": {"id": "b1"}}
            self.buffer.rows = [{"id": "b9", "status": "sent", "sentAt": timezone.now().isoformat(),
                                 "text": "Beat a friend at NBA trivia #NBA #NBATrivia #hoops"}]
            self.assertIn("not sent again", self.press(vid, now=True).data["error"])
            self.assertEqual((self.get(vid).status, self.get(vid).external_id), ("posted", "b9"))
            self.assertEqual(self.buffer.count("createPost"), 1)

    def test_after_no_answer_and_nothing_in_buffer_a_retry_sends_it(self):
        vid = self.planned()
        self.buffer.create, self.buffer.rows = requests.ReadTimeout(), []
        self.press(vid, now=True)
        self.buffer.create = {"post": {"id": "b1"}}
        self.assertEqual(self.press(vid, now=True).status_code, 200)
        self.assertEqual(self.get(vid).status, "scheduled")


CAPTION = "Swish Quest is live! Challenge a friend online! Play now at swishquest.com"


class Rows(BufferBase):
    def row(self, service="tiktok", status="scheduled", **more):
        due = (timezone.now() + datetime.timedelta(hours=3)).replace(microsecond=0)
        return {"id": f"x-{service}", "channelId": f"c-{service}", "status": status, "text": CAPTION + " #NBA #hoops",
                "dueAt": None if status == "draft" else due.isoformat(),
                "assets": [{"id": "f1", "mimeType": "video/mp4", "source": "https://files.test/b", "thumbnail": "https://files.test/b/t"}],
                **more}

    def launch(self, status="scheduled"):
        return [self.row(status=status),
                self.row("instagram", status, text=CAPTION + " (link in bio)\n\n#NBA"),
                self.row("youtube", status, text=reading.SITE_LINE + "\n\n#NBA", metadata={"title": CAPTION})]

    def sync(self, *rows):
        cache.clear()
        self.buffer.rows = list(rows)
        return reading.sync()

    def of(self, platform):
        return SocialVariant.objects.get(platform=platform)


@override_settings(BUFFER_API_KEY="secret")
class PostsFromBufferTests(Rows):
    """Posts made in Buffer itself. Buffer is only read: nothing is created or deleted there."""

    def test_one_file_is_one_post_with_every_platform(self):
        self.assertTrue(self.sync(*self.launch()))
        post = self.api.get(BASE + "posts/").data["posts"]
        self.assertEqual(len(post), 1)
        self.assertEqual((post[0]["title"], post[0]["kind"], post[0]["has_media"], post[0]["media_url"], post[0]["poster_url"]),
                         ("Swish Quest is live", "video", True, "https://files.test/b", "https://files.test/b/t"))
        got = {v["platform"]: v for v in post[0]["variants"]}
        self.assertEqual((got["tiktok"]["status"], got["tiktok"]["text"], got["tiktok"]["hashtags"]), ("scheduled", CAPTION, ["#NBA", "#hoops"]))
        self.assertEqual((got["shorts"]["text"], got["shorts"]["hashtags"]), (CAPTION, ["#NBA"]))
        self.assertIsNotNone(got["instagram"]["planned_at"])
        # Off for now: Facebook and X have the same text ready, LinkedIn and Reddit have none.
        self.assertEqual((got["x"]["status"], got["x"]["text"], got["x"]["hashtags"]), ("skipped", CAPTION, ["#NBA"]))
        self.assertEqual(got["facebook"]["status"], "skipped")
        self.assertEqual((got["facebook"]["text"], got["facebook"]["hashtags"]), (CAPTION, []))
        self.assertEqual((got["linkedin"]["status"], got["reddit"]["status"]), ("skipped", "skipped"))
        self.assertFalse(self.sync(*self.launch_again(post)))
        self.assertEqual(SocialPost.objects.count(), 1)
        self.assertEqual(sum(self.buffer.count(w) for w in ("createPost", "deletePost")), 0)

    def launch_again(self, post):
        due = {v["platform"]: v["planned_at"] for v in post[0]["variants"]}
        return [{**r, "dueAt": due[buffer.SERVICES[r["channelId"][2:]]]} for r in self.launch()]

    def test_a_draft_in_buffer_is_shown_and_only_changed_there(self):
        self.sync(self.row(status="draft"))
        v = self.of("tiktok")
        self.assertEqual((v.status, v.planned_at, v.external_id), ("draft", None, "x-tiktok"))
        when = (timezone.now() + datetime.timedelta(days=1)).isoformat()
        for body in ({"text": "New"}, {"status": "planned", "planned_at": when}, {"status": "posted"}, {"status": "skipped"}):
            self.assertEqual(self.patch(v.id, body).status_code, 400)
        self.assertEqual(self.press(v.id).status_code, 400)
        self.assertEqual(self.api.delete(f"{BASE}posts/{v.post_id}/").status_code, 400)
        self.sync(self.row(text="Changed in Buffer #NBA"))
        v = self.of("tiktok")
        self.assertEqual((v.status, v.text, v.hashtags), ("scheduled", "Changed in Buffer", ["#NBA"]))

    def test_a_draft_in_buffer_goes_out_as_that_same_post(self):
        when = (timezone.now() + datetime.timedelta(days=1)).replace(microsecond=0)
        rows = self.launch("draft")
        self.sync(*rows)
        for row, body in zip(rows, ({"now": True}, {"planned_at": when.isoformat()}, {"now": True})):
            platform = buffer.SERVICES[row["channelId"][2:]]
            if platform == "instagram":
                continue  # not connected in this stand-in
            self.buffer.post, self.buffer.asked = row, []
            res = self.press(self.of(platform).id, **body)
            self.assertEqual(res.status_code, 200, res.data)
            sent = self.buffer.sent("editPost")
            self.assertEqual((sent["id"], sent["mode"], sent["saveToDraft"]), (row["id"], "shareNow", False))
            self.assertFalse({"text", "assets", "metadata"} & set(sent))
            self.assertEqual(self.press(self.of(platform).id, now=True).status_code, 400)
            self.assertEqual((self.buffer.count("editPost"), self.buffer.count("createPost")), (1, 0))
        self.assertEqual((self.of("tiktok").status, self.of("instagram").status), ("scheduled", "draft"))

    def test_a_blank_line_before_the_hashtags_is_no_change(self):
        row = self.row(status="draft", text=CAPTION + "\n\n#NBA")
        self.sync(row)
        self.buffer.post = row
        when = (timezone.now() + datetime.timedelta(days=1)).replace(microsecond=0)
        self.assertEqual(self.press(self.of("tiktok").id, planned_at=when.isoformat()).status_code, 200)
        sent = self.buffer.sent("editPost")
        self.assertEqual((sent["mode"], sent["dueAt"][:19]), ("customScheduled", when.astimezone(datetime.timezone.utc).isoformat()[:19]))
        self.assertEqual(self.of("tiktok").planned_at, when)

    def test_a_draft_that_changed_in_buffer_is_shown_first(self):
        row = self.row(status="draft")
        self.sync(row)
        self.buffer.post = {**row, "text": "Other words #NBA"}
        self.assertIn("changed in Buffer", self.press(self.of("tiktok").id, now=True).data["error"])
        self.assertEqual((self.of("tiktok").text, self.of("tiktok").status, self.buffer.count("editPost")), ("Other words", "draft", 0))
        self.assertEqual(self.press(self.of("tiktok").id, now=True).status_code, 200)

    def test_a_draft_that_buffer_refuses_or_does_not_answer_for(self):
        row = self.row(status="draft")
        self.sync(row)
        self.buffer.post, self.buffer.edit = row, {"message": "Account limit"}
        self.assertIn("Account limit", self.press(self.of("tiktok").id, now=True).data["error"])
        self.assertEqual((self.of("tiktok").status, self.of("tiktok").planned_at), ("draft", None))
        self.buffer.edit = requests.ReadTimeout()
        self.assertEqual(self.press(self.of("tiktok").id, now=True).status_code, 400)
        self.assertEqual(self.press(self.of("tiktok").id, now=True).status_code, 400)
        self.assertEqual(self.buffer.count("editPost"), 2)
        self.sync(row)  # Buffer still has it as a draft: it can be tried again
        self.assertEqual(self.of("tiktok").status, "draft")

    def test_a_draft_that_is_online_already_is_not_sent(self):
        row = self.row(status="draft")
        self.sync(row)
        self.buffer.post = {**row, "status": "sent", "sentAt": timezone.now().isoformat()}
        self.assertIn("already online", self.press(self.of("tiktok").id, now=True).data["error"])
        self.assertEqual((self.of("tiktok").status, self.buffer.count("editPost")), ("posted", 0))

    def test_a_draft_deleted_in_buffer_can_be_used_here(self):
        self.sync(self.row(status="draft"))
        self.buffer.post = None
        self.assertTrue(self.sync())
        v = self.of("tiktok")
        self.assertEqual((v.status, v.external_id, v.text), ("draft", "", CAPTION))

    def test_online_with_only_the_numbers_the_platform_gives(self):
        sent = (timezone.now() - datetime.timedelta(hours=2)).isoformat()
        self.sync(self.row(status="sent", sentAt=sent, externalLink="https://tiktok.com/1", metricsUpdatedAt=timezone.now().isoformat(),
                           metrics=[{"type": "views", "value": 90}, {"type": "reactions", "value": 4}, {"type": "comments", "value": 0},
                                    {"type": "shares", "value": 1}, {"type": "reach", "value": 0}, {"type": "averageTimeWatched", "value": 11.24}]))
        v = self.of("tiktok")
        self.assertEqual((v.status, v.url), ("posted", "https://tiktok.com/1"))
        got = next(x for x in self.api.get(BASE + "posts/").data["posts"][0]["variants"] if x["platform"] == "tiktok")["metrics"]
        self.assertEqual((got["views"], got["comments"], got["saves"], got["reach"], got["watch_s"]), (90, 0, None, None, 11.2))
        row = self.api.get(BASE + "stats/").data["rows"][0]
        self.assertEqual((row["views"], row["saves"], row["in_buffer"]), (90, None, True))
        self.assertEqual(self.patch(v.id, {"status": "draft"}).status_code, 400)
        self.assertEqual(self.api.put(f"{BASE}variants/{v.id}/metrics/", {"views": 5}, format="json").status_code, 400)

    def test_zeros_from_before_it_was_online_are_not_numbers(self):
        early = (timezone.now() - datetime.timedelta(days=1)).isoformat()
        self.sync(self.row(status="sent", sentAt=timezone.now().isoformat(), metricsUpdatedAt=early, metrics=[{"type": "views", "value": 0}]))
        self.assertEqual((self.of("tiktok").status, SocialMetric.objects.count()), ("posted", 0))

    def test_a_failed_post_that_is_planned_again_or_deleted_does_not_come_back(self):
        failed = self.row(status="error", text=CAPTION + " #NBA #NBATrivia #hoops", error={"message": "Too long"})
        self.sync(failed)
        v = self.of("tiktok")
        self.assertEqual((v.status, v.error), ("failed", "Too long"))
        res = self.patch(v.id, {"status": "planned", "planned_at": (timezone.now() + datetime.timedelta(days=1)).isoformat()})
        self.assertEqual(res.status_code, 200, res.data)
        self.sync(failed)
        self.assertEqual((self.of("tiktok").status, SocialPost.objects.count()), ("planned", 1))
        self.assertEqual(self.api.delete(f"{BASE}posts/{v.post_id}/").status_code, 204)
        self.sync(failed)
        self.assertEqual(self.api.get(BASE + "posts/").data["posts"], [])
        self.assertEqual(self.patch(v.id, {"text": "x"}).status_code, 400)

    def test_a_post_we_sent_without_an_answer_is_recognised(self):
        vid = self.planned()
        self.buffer.create = requests.ReadTimeout()
        self.press(vid)
        self.sync(self.row(dueAt=self.get(vid).planned_at.replace(microsecond=0).isoformat()))
        self.assertEqual((self.get(vid).status, self.get(vid).external_id, SocialPost.objects.count()), ("scheduled", "x-tiktok", 1))

    def test_the_file_of_buffer_can_be_scheduled_again(self):
        self.sync(self.row(text=CAPTION + " #NBA #NBATrivia #hoops"))
        v = self.of("tiktok")
        self.assertEqual(self.press(v.id, "take-back").status_code, 200)
        res = self.press(v.id)
        self.assertEqual(res.status_code, 200, res.data)
        upload = next(j for u, j in self.buffer.asked if u == buffer.UPLOADS)
        self.assertEqual((upload["url"], upload["metadata"]["filename"]), ("https://files.test/b", "video.mp4"))

    def test_the_same_video_twice_on_one_platform_is_two_posts(self):
        self.sync(self.row(), self.row(id="x-2"))
        self.assertEqual(SocialPost.objects.count(), 2)

    def test_a_text_and_an_unknown_account(self):
        self.sync(self.row(assets=[], text="Only words"), self.row("pinterest"))
        post = SocialPost.objects.get()
        self.assertEqual((post.kind, post.title, post.source_url), ("text", "Only words", ""))


@override_settings(BUFFER_API_KEY="secret")
class OnlyByHandTests(Rows):
    """A platform Buffer does not put online on our plan: the owner posts it, whatever Buffer still holds of it."""

    def setUp(self):
        super().setUp()
        self.free = mock.patch("social.buffer.BY_HAND", {"shorts"})

    def test_it_is_not_offered_and_gets_the_text(self):
        with self.free:
            self.sync(*self.launch("draft"))
            data = self.api.get(BASE + "posts/").data
            v = self.of("shorts")
            self.assertEqual([c["platform"] for c in data["connected"]], ["tiktok", "instagram"])
            self.assertEqual((v.status, v.external_id, v.text, v.hashtags), ("draft", "", CAPTION, ["#NBA", "#hoops"]))
            self.assertEqual(self.press(v.id, now=True).status_code, 400)
        self.assertEqual((self.buffer.count("editPost"), self.buffer.count("createPost")), (0, 0))

    def test_a_title_that_is_too_long_loses_its_last_sentence(self):
        words = "Swish Quest is live! Challenge a friend online in multiple NBA trivia games!"
        with self.free:
            self.sync(self.row(text=words + " Play now for free at swishquest.com. #NBA"))
        self.assertEqual(self.of("shorts").text, words)
        self.assertEqual(self.of("facebook").text, words + " Play now for free at swishquest.com.")

    def test_a_draft_taken_in_before_is_the_owners_now(self):
        rows = self.launch("draft")
        self.sync(*rows)
        self.assertEqual(self.of("shorts").external_id, "x-youtube")
        with self.free:
            self.assertTrue(self.sync(*rows))
            v = self.of("shorts")
            self.assertEqual((v.status, v.external_id, v.text, v.hashtags), ("draft", "", CAPTION, ["#NBA"]))
            self.assertEqual(self.of("tiktok").external_id, "x-tiktok")
            self.assertEqual(self.patch(v.id, {"status": "posted", "url": "https://youtube.com/shorts/1"}).status_code, 200)
            self.sync(*rows)
            self.assertEqual(self.of("shorts").status, "posted")
            self.assertEqual(self.api.put(f"{BASE}variants/{v.id}/metrics/", {"views": 5}, format="json").status_code, 200)
        # Buffer posts it again one day: the old draft still does not come back.
        self.sync(*rows)
        self.assertEqual((self.of("shorts").status, SocialPost.objects.count()), ("posted", 1))
        self.assertEqual(self.buffer.count("deletePost"), 0)

    def online(self, views=7, **more):
        """A Short put online in YouTube itself: Buffer lists it with its page for a file."""
        link, at = "https://www.youtube.com/shorts/LcGjssilq2M", timezone.now() - datetime.timedelta(hours=2)
        return self.row("youtube", "sent", **{"id": "n1", "text": reading.SITE_LINE, "metadata": {"title": CAPTION}, "dueAt": at.isoformat(),
                                             "sentAt": at.isoformat(), "externalLink": link, "metricsUpdatedAt": timezone.now().isoformat(),
                                             "assets": [{"id": None, "mimeType": "video/mp4", "source": link, "thumbnail": "https://i.test/p"}],
                                             "metrics": [{"type": "views", "value": views}], **more})

    def check_online(self, views):
        v = self.of_post(1, "shorts")
        self.assertEqual((v.status, v.external_id, v.text, v.url), ("posted", "n1", CAPTION, "https://www.youtube.com/shorts/LcGjssilq2M"))
        self.assertEqual([m.views for m in v.metrics.all()], [views])
        self.assertEqual(len(self.api.get(BASE + "posts/").data["posts"]), 1)

    def of_post(self, number, platform):
        return SocialPost.objects.order_by("id")[number - 1].variants.get(platform=platform)

    def test_a_short_put_online_by_hand_finds_its_post_and_is_counted(self):
        with self.free:
            self.sync(*self.launch("draft"))
            self.assertTrue(self.sync(*self.launch("draft"), self.online()))
            self.check_online(7)
            self.assertTrue(self.sync(*self.launch("draft"), self.online(views=9)))
            self.check_online(9)
            self.assertFalse(self.sync(*self.launch("draft"), self.online(views=9)))

    def test_one_marked_with_its_link_is_found_by_that_link(self):
        with self.free:
            self.sync(*self.launch("draft"))
            v = self.of("shorts")
            self.patch(v.id, {"status": "posted", "url": "https://youtube.com/watch?v=LcGjssilq2M"})
            self.sync(*self.launch("draft"), self.online(metadata={"title": "Another title"}))
            self.check_online(7)

    def test_one_taken_in_twice_becomes_one_post_again(self):
        rows = self.launch("draft")
        self.sync(*rows)
        self.sync(*rows, self.online())
        self.assertEqual(SocialPost.objects.count(), 2)
        self.assertEqual(self.of_post(2, "shorts").post.source_url, "")
        with self.free:
            self.assertTrue(self.sync(*rows, self.online(views=8)))
            self.check_online(8)
            self.assertFalse(self.sync(*rows, self.online(views=8)))
        self.assertEqual(SocialPost.objects.filter(hidden=True).count(), 1)


@override_settings(BUFFER_API_KEY="secret")
class DailyTests(Rows):
    URL = "/api/cron/social/"

    def test_it_looks_once_a_day_and_says_nothing(self):
        guest = APIClient()
        cache.clear()
        self.buffer.rows = [self.row()]
        for _ in range(2):
            res = guest.get(self.URL)
            self.assertEqual((res.status_code, res.data), (204, None))
            cache.delete("social:buffer:sync")
        self.assertEqual((self.buffer.count("posts("), SocialPost.objects.count()), (1, 1))

    def test_a_day_that_failed_can_be_tried_again(self):
        cache.clear()
        with mock.patch("social.reading.sync", side_effect=buffer.BufferError("no")), self.assertLogs("social.api", "WARNING"):
            self.assertEqual(APIClient().get(self.URL).status_code, 503)
        self.assertEqual(APIClient().get(self.URL).status_code, 204)
        self.assertEqual(self.buffer.count("posts("), 1)
