import datetime
import tempfile
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from social import api, media
from social.models import SocialMetric, SocialPost, SocialVariant

User = get_user_model()
BASE = "/api/admin/social/"
TEXTS = {
    "tiktok": {"text": "Beat a friend at NBA trivia.", "hashtags": ["#NBA", "nbatrivia", "#hoops"]},
    "reddit": {"title": "I made a small NBA trivia site", "text": ""},
}


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_user(username="admin", email="admin@test.dev", password="x", is_staff=True)
        cls.player = User.objects.create_user(username="player", email="player@test.dev", password="x")

    def setUp(self):
        self.api = APIClient()
        self.api.force_authenticate(self.admin)

    def make(self, **extra):
        res = self.api.post(BASE + "posts/", {"title": "Launch", "kind": "video", "variants": TEXTS, **extra}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        return res.data["post"]

    def variant(self, post, platform="tiktok"):
        return next(v for v in post["variants"] if v["platform"] == platform)

    def patch(self, vid, data):
        return self.api.patch(f"{BASE}variants/{vid}/", data, format="json")

    def soon(self, **delta):
        return (timezone.now() + datetime.timedelta(**(delta or {"days": 1}))).isoformat()


class SocialApiTests(Base):
    def test_only_admins(self):
        post = self.make()
        vid = post["variants"][0]["id"]
        calls = [("get", "posts/"), ("post", "posts/"), ("patch", f"posts/{post['id']}/"), ("delete", f"posts/{post['id']}/"),
                 ("post", f"posts/{post['id']}/upload/"), ("put", "local-upload/posts/1/x.mp4"), ("patch", f"variants/{vid}/"),
                 ("put", f"variants/{vid}/metrics/"), ("get", "stats/")]
        guest, player = APIClient(), APIClient()
        player.force_authenticate(self.player)
        for method, path in calls:
            self.assertIn(getattr(guest, method)(BASE + path).status_code, (401, 403), path)
            self.assertEqual(getattr(player, method)(BASE + path).status_code, 403, path)

    def test_a_new_post_gets_every_platform_and_its_check(self):
        post = self.make()
        self.assertEqual([v["platform"] for v in post["variants"]], list(api.PLATFORMS))
        self.assertEqual(self.variant(post)["hashtags"], ["#NBA", "#nbatrivia", "#hoops"])
        self.assertEqual(self.variant(post)["errors"], [])
        self.assertEqual(self.variant(post, "x")["errors"], ["no text"])
        self.assertEqual(self.variant(post, "reddit")["errors"], [])

    def test_refused_values(self):
        for body in ({"title": ""}, {"title": "a", "kind": "gif"}, {"title": "a", "variants": {"myspace": {}}}, []):
            self.assertEqual(self.api.post(BASE + "posts/", body, format="json").status_code, 400, body)
        vid = self.variant(self.make())["id"]
        for body in ({"text": 5}, {"hashtags": "#a"}, {"hashtags": ["#a b"]}, {"url": "javascript:alert(1)"}, {"status": "scheduled"},
                     {"planned_at": "2030-01-01T10:00:00"}, {"planned_at": "2030-99-01T10:00:00Z"}, {"planned_at": 5}, []):
            self.assertEqual(self.patch(vid, body).status_code, 400, body)
        self.assertEqual(self.patch(999999, {"text": "a"}).status_code, 400)

    def test_plan_needs_a_future_time_and_a_good_text(self):
        post = self.make()
        vid = self.variant(post)["id"]
        self.assertEqual(self.patch(vid, {"status": "planned"}).status_code, 400)
        self.assertEqual(self.patch(vid, {"status": "planned", "planned_at": self.soon(days=-1)}).status_code, 400)
        res = self.patch(vid, {"status": "planned", "planned_at": self.soon()})
        self.assertEqual(self.variant(res.data["post"])["status"], "planned")
        self.assertIn("Fix the text", self.patch(vid, {"text": "x" * 101}).data["error"])
        empty = self.variant(post, "x")["id"]
        self.assertIn("no text", self.patch(empty, {"status": "planned", "planned_at": self.soon()}).data["error"])

    def test_a_posted_text_is_locked_and_the_post_stays(self):
        post = self.make()
        vid = self.variant(post)["id"]
        self.assertEqual(self.patch(vid, {"status": "posted", "url": "https://www.tiktok.com/@a/1"}).status_code, 200)
        self.assertEqual(self.patch(vid, {"text": "New"}).status_code, 400)
        self.assertEqual(self.patch(vid, {"url": "https://www.tiktok.com/@a/2"}).status_code, 200)
        self.assertEqual(self.api.delete(f"{BASE}posts/{post['id']}/").status_code, 400)
        back = self.patch(vid, {"status": "draft"})
        self.assertIsNone(self.variant(back.data["post"])["posted_at"])
        self.assertEqual(self.api.delete(f"{BASE}posts/{post['id']}/").status_code, 204)

    def test_scheduled_belongs_to_the_service(self):
        vid = self.variant(self.make())["id"]
        SocialVariant.objects.filter(pk=vid).update(status="scheduled")
        self.assertEqual(self.patch(vid, {"text": "New"}).status_code, 400)

    def posted(self, days_ago, platform="tiktok"):
        vid = self.variant(self.make(variants={platform: {"text": "Beat a friend at NBA trivia.", "hashtags": ["#a", "#b", "#c"]}}), platform)["id"]
        SocialVariant.objects.filter(pk=vid).update(status="posted", posted_at=timezone.now() - datetime.timedelta(days=days_ago))
        return vid

    def test_metrics_need_a_posted_post_and_a_day_it_was_online(self):
        draft = self.variant(self.make())["id"]
        put = lambda vid, body: self.api.put(f"{BASE}variants/{vid}/metrics/", body, format="json").status_code  # noqa: E731
        self.assertEqual(put(draft, {"views": 1}), 400)
        vid, today = self.posted(3), api._today()
        self.assertEqual(put(vid, {"views": 10}), 200)
        self.assertEqual(put(vid, {"views": 12}), 200)
        self.assertEqual(SocialMetric.objects.get().views, 12)
        for body in ({"views": -1}, {"views": True}, {"views": "5"}, {"day": "x"}, {"day": (today + datetime.timedelta(days=1)).isoformat()},
                     {"day": (today - datetime.timedelta(days=9)).isoformat()}):
            self.assertEqual(put(vid, body), 400, body)

    def test_stats_are_growth_per_day(self):
        today = api._today()
        a, b = self.posted(10), self.posted(2, "instagram")
        for vid, ago, views in ((a, 9, 100), (a, 3, 150), (a, 1, 140), (b, 1, 30)):
            SocialMetric.objects.create(variant_id=vid, day=today - datetime.timedelta(days=ago), views=views, likes=1)
        week = self.api.get(BASE + "stats/?period=7d").data
        self.assertEqual((week["posts"], week["totals"]["views"], len(week["days"])), (1, 70, 7))
        self.assertEqual([d["views"] for d in week["days"]], [0, 0, 0, 50, 0, 20, 0])
        everything = self.api.get(BASE + "stats/?period=all").data
        self.assertEqual((everything["posts"], everything["totals"]["views"]), (2, 170))
        self.assertEqual([g["platform"] for g in everything["platforms"]], ["tiktok", "instagram"])
        only = self.api.get(BASE + "stats/?period=all&platform=instagram").data
        self.assertEqual((only["totals"]["views"], len(only["rows"])), (30, 1))
        self.assertEqual(self.api.get(BASE + "stats/?period=1y").status_code, 400)

    def test_empty_stats(self):
        res = self.api.get(BASE + "stats/")
        self.assertEqual((res.status_code, res.data["posts"], len(res.data["days"]), res.data["rows"]), (200, 0, 30, []))


class MediaTests(Base):
    REMOTE = {"SOCIAL_STORAGE_URL": "https://ref.supabase.co", "SOCIAL_STORAGE_KEY": "secret"}

    def upload(self, post, **body):
        return self.api.post(f"{BASE}posts/{post['id']}/upload/", {"content_type": "video/mp4", "size": 1000, **body}, format="json")

    def answer(self, data, ok=True):
        return mock.Mock(ok=ok, status_code=200 if ok else 403, json=lambda: data)

    @override_settings(DEBUG=False)
    def test_without_storage_it_says_so(self):
        self.assertEqual(self.upload(self.make()).status_code, 503)
        self.assertEqual(self.api.put(BASE + "local-upload/posts/1/" + "a" * 32 + ".mp4", b"x", content_type="video/mp4").status_code, 404)

    @override_settings(**REMOTE)
    def test_signed_upload_and_view(self):
        post = self.make()
        with mock.patch("requests.post", return_value=self.answer({"url": "/object/upload/sign/social-media/k?token=t"})):
            res = self.upload(post)
        self.assertEqual(res.data["url"], "https://ref.supabase.co/storage/v1/object/upload/sign/social-media/k?token=t")
        self.assertNotIn("secret", str(res.data))
        key = res.data["key"]
        with mock.patch("requests.post", return_value=self.answer([{"path": key, "signedURL": "/object/sign/k?token=v"}])):
            res = self.api.patch(f"{BASE}posts/{post['id']}/", {"media_key": key, "duration_s": 41.75}, format="json")
        self.assertEqual(res.data["post"]["media_url"], "https://ref.supabase.co/storage/v1/object/sign/k?token=v")
        with mock.patch("requests.post", return_value=self.answer({}, ok=False)):
            listed = self.api.get(BASE + "posts/")
        self.assertEqual(listed.status_code, 200)
        self.assertIsNone(listed.data["posts"][0]["media_url"])
        self.assertIn("403", listed.data["media_error"])

    def test_refused_files(self):
        post, other = self.make(), self.make()
        for body in ({"content_type": "text/html"}, {"size": 0}, {"size": media.MAX_BYTES + 1}, {"size": "9"}):
            self.assertEqual(self.upload(post, **body).status_code, 400, body)
        for key in ("../../etc/passwd", media.new_key(other["id"], "video/mp4"), "", 5):
            with self.subTest(key=key):
                self.assertEqual(self.api.patch(f"{BASE}posts/{post['id']}/", {"media_key": key}, format="json").status_code, 400)

    def test_an_old_poster_can_be_taken_away(self):
        post = self.make()
        SocialPost.objects.filter(pk=post["id"]).update(poster_key="posts/1/old.jpg")
        self.assertEqual(self.api.patch(f"{BASE}posts/{post['id']}/", {"poster_key": ""}, format="json").status_code, 200)
        self.assertEqual(SocialPost.objects.get().poster_key, "")

    def test_local_development_keeps_the_file(self):
        with tempfile.TemporaryDirectory() as root, override_settings(DEBUG=True, MEDIA_ROOT=root):
            post = self.make()
            target = self.upload(post).data
            self.assertEqual(self.api.put("/api" + target["url"], b"film", content_type="video/mp4").status_code, 204)
            res = self.api.patch(f"{BASE}posts/{post['id']}/", {"media_key": target["key"]}, format="json")
            self.assertIn(target["key"], res.data["post"]["media_url"])


class ModelTests(TestCase):
    def test_deleting_a_post_takes_its_texts(self):
        post = SocialPost.objects.create(title="a")
        SocialVariant.objects.create(post=post, platform="x")
        post.delete()
        self.assertEqual(SocialVariant.objects.count(), 0)
