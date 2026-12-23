from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from trivia.models import SocialPost


def make_post(**over):
    fields = dict(
        kind="mvp",
        source_game="mvps",
        source_qid="2010-11",
        batch="2026-W52",
        caption="Who was the MVP?",
        link_url="https://swishquest.com/guess-mvps?s=ig",
        suggested_time=timezone.now(),
    )
    fields.update(over)
    return SocialPost.objects.create(**fields)


class SocialPostModelTests(TestCase):
    def test_defaults(self):
        post = make_post()
        self.assertEqual(post.platform, "instagram")
        self.assertEqual(post.status, "draft")
        self.assertEqual(post.script, {})
        self.assertEqual(post.hashtags, [])
        self.assertEqual(post.video_url, "")
        self.assertEqual(post.duration_ms, 0)
        self.assertIsNone(post.chosen_time)
        self.assertEqual(post.owner_note, "")
        self.assertEqual(post.external_post_id, "")
        self.assertIsNotNone(post.created_at)
        self.assertIsNotNone(post.updated_at)

    def test_statuses_are_the_six_lifecycle_states(self):
        values = [value for value, _label in SocialPost.STATUS_CHOICES]
        self.assertEqual(values, ["draft", "approved", "rejected", "scheduled", "posted", "failed"])
        self.assertEqual([v for v, _ in SocialPost.PLATFORM_CHOICES], ["instagram"])

    def test_quiz_item_is_proposed_once_per_platform(self):
        make_post()
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_post(batch="2027-W01")

    def test_same_item_on_another_platform_or_another_item_is_allowed(self):
        make_post()
        make_post(source_qid="2011-12")
        make_post(platform="tiktok")
        self.assertEqual(SocialPost.objects.count(), 3)
