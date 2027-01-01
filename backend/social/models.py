"""Social media posts, as the admin panel's Social tab plans, edits and measures them.

One SocialPost is one piece of content (a video, an image, a text). It has one SocialVariant per platform,
because every platform gets its own text and its own time. SocialMetric holds what a variant had reached
at the end of a day; everything the statistics show is computed from those snapshots.
"""
from django.db import models
from django.utils import timezone

from social.text_rules import PLATFORMS


class SocialPost(models.Model):
    VIDEO, IMAGE, TEXT = "video", "image", "text"
    KINDS = [(VIDEO, "Video"), (IMAGE, "Image"), (TEXT, "Text")]

    title = models.CharField(max_length=120)
    kind = models.CharField(max_length=8, choices=KINDS, default=VIDEO)
    # Keys in the private media store (social/media.py), never public addresses.
    media_key = models.CharField(max_length=200, blank=True)
    poster_key = models.CharField(max_length=200, blank=True)
    duration_s = models.FloatField(null=True, blank=True)
    # A post made in the posting service itself: which file it is there (posts with the same file are one post here)
    # and its public addresses there, so it plays without a copy in our own store.
    service_key = models.CharField(max_length=200, blank=True, db_index=True)
    source_url = models.CharField(max_length=500, blank=True)
    source_poster = models.CharField(max_length=500, blank=True)
    # Deleted in the panel while the posting service still lists it: kept out of sight, so it is not read in again.
    hidden = models.BooleanField(default=False)
    # Which side of the running test this post is on; empty = not part of it.
    version = models.CharField(max_length=1, blank=True, choices=[("A", "A"), ("B", "B")])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return self.title


class SocialVariant(models.Model):
    # planned = has a time, someone posts it by hand. scheduled = handed to the posting service, which posts it.
    DRAFT, PLANNED, SCHEDULED, POSTED, FAILED, SKIPPED = "draft", "planned", "scheduled", "posted", "failed", "skipped"
    STATUSES = [(s, s.capitalize()) for s in (DRAFT, PLANNED, SCHEDULED, POSTED, FAILED, SKIPPED)]

    post = models.ForeignKey(SocialPost, on_delete=models.CASCADE, related_name="variants")
    platform = models.CharField(max_length=12, choices=[(p, p) for p in PLATFORMS])
    title = models.CharField(max_length=300, blank=True)
    text = models.TextField(blank=True)
    hashtags = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=10, choices=STATUSES, default=DRAFT)
    planned_at = models.DateTimeField(null=True, blank=True)
    posted_at = models.DateTimeField(null=True, blank=True)
    url = models.URLField(max_length=500, blank=True)
    # The posting service's id for this post, and its last error.
    external_id = models.CharField(max_length=100, blank=True)
    error = models.CharField(max_length=300, blank=True)
    # Ids this platform had before it was planned again. They must not come back as new posts.
    past_ids = models.JSONField(default=list, blank=True)
    # The file at the posting service while it is not part of a post yet, and the media_key it was made from.
    asset_id = models.CharField(max_length=100, blank=True)
    asset_key = models.CharField(max_length=200, blank=True)
    # Percentages only the app itself shows, typed in once, about a week after posting: {"day": ..., "skip": 31}.
    by_hand = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["post", "platform"], name="social_one_variant_per_platform"),
                       models.UniqueConstraint(fields=["external_id"], condition=~models.Q(external_id=""),
                                               name="social_one_variant_per_service_post")]
        indexes = [models.Index(fields=["planned_at"])]

    def __str__(self):
        return f"{self.post_id}:{self.platform}"

    def forget_service(self):
        """From here on this platform has nothing to do with what the posting service has. Does not save."""
        if self.external_id:
            self.past_ids, self.external_id = [*self.past_ids, self.external_id], ""


class SocialMetric(models.Model):
    """What a post had reached by the end of `day` (running totals, not that day's own numbers)."""

    FIELDS = ("views", "likes", "comments", "shares", "saves")

    variant = models.ForeignKey(SocialVariant, on_delete=models.CASCADE, related_name="metrics")
    day = models.DateField()
    views = models.PositiveIntegerField(default=0)
    likes = models.PositiveIntegerField(default=0)
    comments = models.PositiveIntegerField(default=0)
    shares = models.PositiveIntegerField(default=0)
    saves = models.PositiveIntegerField(default=0)
    source = models.CharField(max_length=12, default="manual")
    # The counts above that the platform does not give. They are 0 here and must be shown as unknown.
    missing = models.JSONField(default=list, blank=True)
    # {"reach": people, "watch_s": average seconds watched}, where the platform gives them.
    extra = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["day"]
        constraints = [models.UniqueConstraint(fields=["variant", "day"], name="social_one_metric_per_day")]
