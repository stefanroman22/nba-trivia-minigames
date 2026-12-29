import datetime
from unittest import mock

import requests
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone

from social import buffer, scheduling
from social.models import SocialMetric, SocialPost, SocialVariant
from social.tests.test_api import BASE, Base

TAGS = ["#NBA", "#NBATrivia", "#hoops"]
URL = "https://files.test/v.mp4"


class FakeBuffer:
    """Stands in for requests.post: answers like Buffer and remembers what it was asked."""

    def __init__(self):
        self.asked, self.asset, self.create, self.delete = [], "ready", {"post": {"id": "b1"}}, {"id": "b1"}
        self.post = {"id": "b1", "status": "scheduled"}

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
        elif "assets(" in query:
            data = {"assets": {"edges": [{"node": {"id": "a1", "status": self.asset}}]}}
        elif "createPost" in query:
            if isinstance(self.create, Exception):
                raise self.create
            data = {"createPost": self.create}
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

    def sent(self):
        return next(j["variables"]["input"] for _, j in self.asked if "createPost" in j.get("query", ""))


@override_settings(BUFFER_API_KEY="secret")
class SchedulingTests(Base):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.buffer = FakeBuffer()
        for p in (mock.patch("requests.post", self.buffer),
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

    def press(self, vid, what="schedule"):
        return self.api.post(f"{BASE}variants/{vid}/{what}/", {}, format="json")

    def get(self, vid):
        return SocialVariant.objects.get(pk=vid)

    def scheduled(self, **values):
        vid = self.planned()
        SocialVariant.objects.filter(pk=vid).update(status="scheduled", external_id="b1", **values)
        return vid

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
        self.assertEqual(self.buffer.count("post(input"), 1)

    def test_sync_shows_failed_moved_and_removed_posts(self):
        vid = self.scheduled()
        due = (timezone.now() + datetime.timedelta(days=3)).replace(microsecond=0)
        self.buffer.post = {"id": "b1", "status": "scheduled", "dueAt": due.isoformat()}
        scheduling.sync()
        self.assertEqual(self.get(vid).planned_at, due)
        cache.clear()
        self.buffer.post = {"id": "b1", "status": "error", "error": {"message": "Video too long"}}
        scheduling.sync()
        self.assertEqual((self.get(vid).status, self.get(vid).error), ("failed", "Video too long"))
        cache.clear()
        gone = self.scheduled()
        self.buffer.post = None
        scheduling.sync()
        self.assertEqual((self.get(gone).status, self.get(gone).error), ("failed", "It was removed in Buffer."))

    def test_a_refused_key_is_explained(self):
        with mock.patch("requests.post", return_value=mock.Mock(status_code=401)):
            data = self.api.get(BASE + "posts/").data
        self.assertIn("Vercel", data["service_error"])
        self.assertEqual(data["connected"], [])
