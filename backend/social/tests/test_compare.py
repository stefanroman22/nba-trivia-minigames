import datetime

from django.utils import timezone

from social.compare import TZ
from social.models import SocialMetric, SocialPost, SocialVariant
from social.tests.test_api import BASE, Base


class CompareTests(Base):
    def post(self, age, week=None, early=None, version="", platform="tiktok"):
        """A post of `age` days old, with its views at day 7 and day 2."""
        at = timezone.now() - datetime.timedelta(days=age)
        v = SocialVariant.objects.create(post=SocialPost.objects.create(title=f"{age}", version=version), platform=platform, status="posted", posted_at=at)
        for days, views in ((2, early), (7, week)):
            if views is not None:
                SocialMetric.objects.create(variant=v, day=at.astimezone(TZ).date() + datetime.timedelta(days=days), views=views)
        return v

    def read(self, **query):
        return self.api.get(BASE + "stats/", query).data["compare"]

    def test_a_post_is_held_against_the_middle_of_the_ones_before_it(self):
        for age, week in ((60, 100), (59, 5000), (58, 200), (57, 300)):
            self.post(age, week)
        self.assertEqual({r["normal"] for r in self.read()["rows"]}, {None})
        self.post(56, 250)
        last = self.post(50, 500, early=80)
        self.post(49, 9, platform="instagram")
        row = next(r for r in self.read()["rows"] if r["variant_id"] == last.id)
        self.assertEqual((row["early"], row["week"], row["normal"], row["times"]), (80, 500, 250, 2.0))

    def test_numbers_of_another_age_do_not_count(self):
        v = self.post(30)
        SocialMetric.objects.create(variant=v, day=v.posted_at.astimezone(TZ).date() + datetime.timedelta(days=20), views=900)
        self.assertEqual((self.read()["rows"][0]["early"], self.read()["rows"][0]["week"]), (None, None))

    def test_the_test_says_nothing_before_ten_each(self):
        for i in range(10):
            self.post(60 - i, 600 + i, version="A")
        for i in range(9):
            self.post(40 - i, 200 + i, version="B")
        got = self.read()["test"][0]
        self.assertEqual((got["state"], got["better"], got["A"]["posts"], got["B"]["posts"]), ("running", None, 10, 9))
        self.post(20, 210, version="B")
        self.assertEqual([self.read()["test"][0][k] for k in ("state", "better")], ["probably", "A"])
        SocialMetric.objects.filter(variant__post__version="B").update(views=390)
        self.assertEqual([self.read()["test"][0][k] for k in ("state", "better")], ["leaning", "A"])
        SocialMetric.objects.filter(variant__post__version="B").update(views=500)
        self.assertEqual([self.read()["test"][0][k] for k in ("state", "better")], ["same", None])

    def test_version_and_percentages(self):
        v = self.post(8, platform="instagram")
        self.assertEqual(self.api.patch(f"{BASE}posts/{v.post_id}/", {"version": "B"}, format="json").data["post"]["version"], "B")
        self.assertEqual(self.api.patch(f"{BASE}posts/{v.post_id}/", {"version": "C"}, format="json").status_code, 400)
        v.external_id = "b1"  # also when Buffer put it online
        v.save()
        self.assertEqual(self.patch(v.id, {"by_hand": {"skip": 31.5}}).status_code, 200)
        self.assertEqual(self.read()["rows"][0]["by_hand"]["skip"], 31.5)
        for bad in ({"stayed": 5}, {"skip": "5"}, {"skip": -1}, {"skip": True}, [1]):
            self.assertEqual(self.patch(v.id, {"by_hand": bad}).status_code, 400, bad)
        self.patch(v.id, {"by_hand": {"skip": None}})
        v.refresh_from_db()
        self.assertEqual(v.by_hand, {})
        draft = self.make()["variants"][0]["id"]
        self.assertEqual(self.patch(draft, {"by_hand": {"full": 5}}).status_code, 400)
