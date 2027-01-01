"""Admin-only API behind the panel's Social tab (/admin -> Social), mounted at /api/admin/social/.

    GET    posts/                    every post with its texts, times and check results, and what is connected
    POST   posts/                    a new post: {title, kind, variants: {tiktok: {text, hashtags}, ...}}
    PATCH  posts/<id>/               title, version (A, B or empty), media_key, poster_key, duration_s
    DELETE posts/<id>/               only while nothing of it was posted or handed to the posting service
    POST   posts/<id>/upload/        a one-time address for a file: {content_type, size}
    PATCH  variants/<id>/            text, title, hashtags, planned_at, status, url, by_hand (percentages of a post online)
    PUT    variants/<id>/metrics/    the totals of one day, typed in by hand
    POST   posts/<id>/check/         what became of the parts whose time has come (asked after "Post now")
    POST   variants/<id>/schedule/   hands a post to the posting service: {now: true} puts it online at once,
                                     {planned_at} at that time, {} at the time it was planned for
    POST   variants/<id>/take-back/  takes it back, so it can be changed
    POST   sync/                     reads from the posting service its posts (also those made there) and how they do
    GET    stats/                    totals, per platform, per day and per post, and each post against our normal
    GET    /api/cron/social/         the daily look at the numbers, called by Vercel's schedule (backend/vercel.json)

Everything under /api/admin/ REQUIRES is_staff (IsAdminUser): drafts are private. The daily look answers nothing. Only schedule/ leads to a post online
(social/scheduling.py), and only when an admin presses it.
Days are New York days: the players are in the US (owner, 2026-12-29).
"""
import datetime
import logging
import math
import os
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, authentication_classes, parser_classes, permission_classes
from rest_framework.parsers import BaseParser
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from social import buffer, media, reading, scheduling
from social.compare import compare
from social.models import SocialMetric, SocialPost, SocialVariant
from social.text_rules import LINKEDIN_ALONE, PLATFORMS, RULES, TIMES, TITLE_AIM, TITLE_LIMIT, check

TZ = ZoneInfo("America/New_York")
METRICS = SocialMetric.FIELDS
MAX_COUNT = 2_000_000_000
# What the panel itself may set. "scheduled" and "failed" belong to the posting service.
MANUAL_STATUSES = {SocialVariant.DRAFT, SocialVariant.PLANNED, SocialVariant.POSTED, SocialVariant.SKIPPED}
# Percentages that only the app itself shows, per platform: left in the first 3 seconds; stayed to watch and how much
# of it was watched; watched to the end.
BY_HAND = {"instagram": ("skip",), "shorts": ("stayed", "viewed"), "tiktok": ("full",)}
DAILY_SECONDS = 20 * 60 * 60
LOCKED = {SocialVariant.SCHEDULED, SocialVariant.POSTED}


class Invalid(Exception):
    """A value the request may not have. The message is shown to the admin."""


def _bad(message, status=400):
    return Response({"error": message}, status=status)


def _iso(value):
    return value.isoformat() if value else None


def _today():
    return timezone.now().astimezone(TZ).date()


# ---------------------------------------------------------------------------
#  Reading a request
# ---------------------------------------------------------------------------
def _body(request):
    if not isinstance(request.data, dict):
        raise Invalid("Send a JSON object.")
    return request.data


def _text(value, limit, name):
    if not isinstance(value, str):
        raise Invalid(f"{name} must be text.")
    value = value.replace("\r\n", "\n").replace("\x00", "").strip()
    if len(value) > limit:
        raise Invalid(f"{name} is longer than {limit} characters.")
    return value


def _hashtags(value):
    if not isinstance(value, list) or len(value) > 30:
        raise Invalid("Hashtags must be a list.")
    out = []
    for tag in value:
        tag = "#" + _text(tag, 60, "A hashtag").lstrip("#")
        if not tag[1:].replace("_", "").isalnum():
            raise Invalid(f'"{tag}" is not a hashtag: letters and digits only.')
        if tag.lower() not in [t.lower() for t in out]:
            out.append(tag)
    return out


def _moment(value, name):
    if value in (None, ""):
        return None
    try:
        moment = parse_datetime(value) if isinstance(value, str) else None
    except ValueError:
        moment = None
    if moment is None or timezone.is_naive(moment):
        raise Invalid(f"{name} must be a date and time with a time zone.")
    return moment


def _url(value):
    value = _text(value, 500, "The link")
    if value and not value.startswith("https://"):
        raise Invalid("The link must start with https://")
    return value


def _percentages(variant, value):
    """{"day", name: percentage} of the ones given. An empty one is taken off."""
    names = BY_HAND.get(variant.platform, ())
    if not isinstance(value, dict) or set(value) - set(names):
        raise Invalid("These numbers do not belong to this platform.")
    if variant.status != SocialVariant.POSTED:
        raise Invalid("Numbers can only be added to a post that is online.")
    kept = {n: p for n, p in {**variant.by_hand, **value}.items() if n in names and p is not None}
    if any(isinstance(p, bool) or not isinstance(p, (int, float)) or not 0 <= p <= 1000 for p in kept.values()):
        raise Invalid("Type a percentage, for example 31.")
    return {**kept, "day": _today().isoformat()} if kept else {}


def _write_words(variant, data):
    if "text" in data:
        variant.text = _text(data["text"], 5000, "The text")
    if "title" in data:
        variant.title = _text(data["title"], TITLE_LIMIT, "The title")
    if "hashtags" in data:
        variant.hashtags = _hashtags(data["hashtags"])


# ---------------------------------------------------------------------------
#  What the panel gets
# ---------------------------------------------------------------------------
def _metric_json(m):
    """A count the platform does not give is null, never 0."""
    return {"day": m.day.isoformat(), **{f: None if f in m.missing else getattr(m, f) for f in METRICS},
            "reach": m.extra.get("reach"), "watch_s": m.extra.get("watch_s")}


def _variant_json(v):
    errors, notes = check(v.platform, {"text": v.text, "title": v.title, "hashtags": v.hashtags,
                                       "alone": v.post.kind == SocialPost.TEXT})
    latest = list(v.metrics.all())
    return {
        "id": v.id, "platform": v.platform, "title": v.title, "text": v.text, "hashtags": v.hashtags,
        "status": v.status, "planned_at": _iso(v.planned_at), "posted_at": _iso(v.posted_at),
        "url": v.url, "error": v.error, "errors": errors, "notes": notes,
        # Buffer has this post: it posts it or posted it, or holds a draft of it that only Buffer can change.
        "in_buffer": bool(v.external_id),
        "metrics": _metric_json(latest[-1]) if latest else None, "by_hand": v.by_hand,
    }


def _post_json(post, urls):
    variants = sorted(post.variants.all(), key=lambda v: PLATFORMS.index(v.platform))
    return {
        "id": post.id, "title": post.title, "kind": post.kind, "version": post.version, "duration_s": post.duration_s,
        "created_at": _iso(post.created_at), "has_media": bool(post.media_key or post.source_url),
        # A file added here goes before the one Buffer has.
        "media_url": urls.get(post.media_key) if post.media_key else post.source_url or None,
        "poster_url": urls.get(post.poster_key) if post.media_key or post.poster_key else post.source_poster or None,
        "variants": [_variant_json(v) for v in variants],
    }


def _posts():
    return SocialPost.objects.filter(hidden=False).prefetch_related("variants__metrics", "variants__post")


def _one(request, pk):
    post = _posts().get(pk=pk)
    return _post_json(post, _urls([post], request)[0])


def _urls(posts, request):
    """(addresses, message). A storage that is down must not hide the texts and the calendar."""
    try:
        return media.view_urls([k for p in posts for k in (p.media_key, p.poster_key)], request), None
    except media.MediaError as exc:
        return {}, str(exc)


def _rules():
    return {p: {"aim": aim, "limit": limit, "hashtags": tags,
                "times": [{"days": days, "time": time} for days, time in TIMES[p]],
                **({"title_aim": TITLE_AIM, "title_limit": TITLE_LIMIT} if p == "reddit" else {}),
                **({"aim_alone": LINKEDIN_ALONE} if p == "linkedin" else {})}
            for p, (aim, limit, tags) in RULES.items()}


def _service():
    """The accounts that can post by themselves. A service that is down must not hide the panel."""
    try:
        found, error = buffer.channels(), None
    except buffer.BufferError as exc:
        found, error = {}, str(exc)
    return {"connected": [{"platform": p, "name": found[p]["name"], "ok": found[p]["ok"]} for p in PLATFORMS if p in found],
            "service_ready": buffer.ready(), "service_error": error}


def _find(model, pk):
    shown = {"hidden": False} if model is SocialPost else {"post__hidden": False}
    row = model.objects.filter(pk=pk, **shown).first()
    if row is None:
        raise Invalid("This post no longer exists.")
    return row


def _guard(view):
    """Turn a refused value into a 400 the panel can show."""
    def wrapped(request, *args, **kwargs):
        try:
            return view(request, *args, **kwargs)
        except Invalid as exc:
            return _bad(str(exc))
        except (scheduling.Refused, buffer.BufferError) as exc:
            return _bad(str(exc))
        except media.MediaError as exc:
            return _bad(str(exc), 503)
    wrapped.__name__, wrapped.__doc__ = view.__name__, view.__doc__
    return wrapped


# ---------------------------------------------------------------------------
#  Posts
# ---------------------------------------------------------------------------
@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
@_guard
def posts(request):
    if request.method == "GET":
        rows = list(_posts())
        urls, media_error = _urls(rows, request)
        return Response({
            "posts": [_post_json(p, urls) for p in rows], "platforms": PLATFORMS, "rules": _rules(),
            "storage_ready": media.ready(), "media_error": media_error,
            **_service(),
        })
    data = _body(request)
    title = _text(data.get("title", ""), 120, "The title")
    kind = data.get("kind", SocialPost.VIDEO)
    texts = data.get("variants", {})
    if not title:
        raise Invalid("Give the post a name.")
    if kind not in dict(SocialPost.KINDS):
        raise Invalid("Unknown kind of post.")
    if not isinstance(texts, dict) or any(p not in PLATFORMS or not isinstance(t, dict) for p, t in texts.items()):
        raise Invalid(f"Texts must be per platform: {', '.join(PLATFORMS)}.")
    with transaction.atomic():
        post = SocialPost.objects.create(title=title, kind=kind)
        for platform in PLATFORMS:
            variant = SocialVariant(post=post, platform=platform)
            _write_words(variant, texts.get(platform, {}))
            variant.save()
    return Response({"post": _one(request, post.id)}, status=201)


@api_view(["POST"])
@permission_classes([IsAdminUser])
@_guard
def post_check(request, pk):
    reading.look_at_due(_find(SocialPost, pk))
    return Response({"post": _one(request, pk)})


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAdminUser])
@_guard
def post_detail(request, pk):
    post = _find(SocialPost, pk)
    if request.method == "DELETE":
        if post.variants.filter(status__in=LOCKED).exists():
            raise Invalid("Part of this post is already posted or scheduled, so it stays in the list.")
        if post.variants.filter(status=SocialVariant.DRAFT).exclude(external_id="").exists():
            raise Invalid("Buffer has a draft of this post. Delete it in Buffer first.")
        if any(v.external_id or v.past_ids for v in post.variants.all()):
            post.hidden = True
            post.save(update_fields=["hidden", "updated_at"])
        else:
            post.delete()
        return Response(status=204)
    data = _body(request)
    if "title" in data:
        post.title = _text(data["title"], 120, "The title")
        if not post.title:
            raise Invalid("Give the post a name.")
    if "version" in data:
        if data["version"] not in ("", "A", "B"):
            raise Invalid("A version is A, B or none.")
        post.version = data["version"]
    if "media_key" in data and post.variants.filter(status=SocialVariant.SCHEDULED).exists():
        raise Invalid("Part of this post is scheduled with this file. Take it back first.")
    for field in ("media_key", "poster_key"):
        if field in data:
            # An empty poster is fine: a new video whose picture could not be made must not keep the old one.
            if not (field == "poster_key" and data[field] == "") and not media.valid_key(data[field], post.id):
                raise Invalid("Unknown file.")
            setattr(post, field, data[field])
    if "duration_s" in data:
        seconds = data["duration_s"]
        if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not math.isfinite(seconds) or not 0 < seconds <= 3600:
            raise Invalid("The length must be a number of seconds.")
        post.duration_s = seconds
    post.save()
    return Response({"post": _one(request, post.id)})


@api_view(["POST"])
@permission_classes([IsAdminUser])
@_guard
def post_upload(request, pk):
    post = _find(SocialPost, pk)
    data = _body(request)
    kind, size = data.get("content_type"), data.get("size")
    if kind not in media.TYPES:
        raise Invalid("Use an MP4 video, or a JPG, PNG or WebP image.")
    if isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= media.MAX_BYTES:
        raise Invalid("The file must be smaller than 50 MB.")
    key = media.new_key(post.id, kind)
    return Response({"key": key, **media.upload_target(key)})


class RawParser(BaseParser):
    media_type = "*/*"

    def parse(self, stream, media_type=None, parser_context=None):
        return stream.read(media.MAX_BYTES + 1)


@api_view(["PUT"])
@parser_classes([RawParser])
@permission_classes([IsAdminUser])
@_guard
def local_upload(request, key):
    """Development only: keeps the file in MEDIA_ROOT. On a real server the browser uploads to storage itself."""
    if not media.is_local() or not media.KEY_RE.match(key):
        return _bad("Not available on this server.", 404)
    if len(request.data) > media.MAX_BYTES:
        raise Invalid("The file must be smaller than 50 MB.")
    path = os.path.join(settings.MEDIA_ROOT, "social", key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(request.data)
    return Response(status=204)


# ---------------------------------------------------------------------------
#  One platform of a post
# ---------------------------------------------------------------------------
@api_view(["PATCH"])
@permission_classes([IsAdminUser])
@_guard
def variant_detail(request, pk):
    data = _body(request)
    with transaction.atomic():
        variant = SocialVariant.objects.select_for_update().filter(pk=pk, post__hidden=False).first()
        if variant is None:
            raise Invalid("This post no longer exists.")
        words = {"text", "title", "hashtags"} & set(data)
        target = data.get("status", variant.status)
        if variant.status == SocialVariant.SCHEDULED:
            raise Invalid("This post is already with the posting service. Take it back first.")
        if variant.status == SocialVariant.POSTED and target == SocialVariant.POSTED and (words or "planned_at" in data):
            raise Invalid("This post is already online: change it in the app itself.")
        if variant.status == SocialVariant.DRAFT and variant.external_id:
            raise Invalid("Buffer has a draft of this post. Change it or give it a time in Buffer.")
        if variant.status == SocialVariant.POSTED and variant.external_id and target != SocialVariant.POSTED:
            raise Invalid("Buffer put this post online, so it stays posted.")
        if "status" in data and target not in MANUAL_STATUSES:
            raise Invalid("Unknown status.")
        _write_words(variant, data)
        if "planned_at" in data:
            variant.planned_at = _moment(data["planned_at"], "The time")
        if "url" in data:
            variant.url = _url(data["url"])
        if "by_hand" in data:
            variant.by_hand = _percentages(variant, data["by_hand"])
        if target == SocialVariant.PLANNED:
            if variant.planned_at is None:
                raise Invalid("Choose a day and a time first.")
            if ("planned_at" in data or "status" in data) and variant.planned_at < timezone.now():
                raise Invalid("Choose a time that is still to come.")
        if target in (SocialVariant.PLANNED, SocialVariant.POSTED) and variant.status != SocialVariant.POSTED:
            errors, _ = check(variant.platform, {"text": variant.text, "title": variant.title, "hashtags": variant.hashtags})
            if errors:
                raise Invalid(f"Fix the text first: {errors[0]}.")
        if target == SocialVariant.POSTED:
            if "posted_at" in data:
                variant.posted_at = _moment(data["posted_at"], "The time")
            variant.posted_at = variant.posted_at or timezone.now()
            if variant.posted_at > timezone.now():
                raise Invalid("A post can't be online in the future.")
        else:
            variant.posted_at = None
        if target != variant.status:
            variant.forget_service()  # by hand from here on: the service's numbers are of another state
        variant.status = target
        if "status" in data:
            variant.error = ""
        variant.save()
    return Response({"post": _one(request, variant.post_id)})


@api_view(["POST"])
@permission_classes([IsAdminUser])
@_guard
def variant_schedule(request, pk):
    """`preparing`: the service is still reading the video. Nothing is scheduled yet; ask again in a few seconds."""
    variant = _find(SocialVariant, pk)
    data = _body(request)
    if data.get("now") is True:
        at = None  # at once
    else:
        at = _moment(data["planned_at"], "The time") if "planned_at" in data else variant.planned_at
        if at is None:
            raise Invalid("Choose a day and a time first.")
    done = scheduling.publish(pk, request, at)
    return Response({"post": _one(request, variant.post_id), "preparing": not done})


@api_view(["POST"])
@permission_classes([IsAdminUser])
@_guard
def variant_take_back(request, pk):
    variant = _find(SocialVariant, pk)
    scheduling.take_back(pk)
    return Response({"post": _one(request, variant.post_id)})


@api_view(["POST"])
@permission_classes([IsAdminUser])
@_guard
def sync(request):
    return Response({"changed": reading.sync()})


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def daily(request):
    """Saves the numbers of the day, also when nobody opens the tab: Buffer's free plan only goes back 31 days.
    Anyone can call this address, so it says nothing and works once a day, whoever calls."""
    if buffer.ready() and cache.add("social:daily", 1, DAILY_SECONDS):
        try:
            reading.sync()
        except buffer.BufferError as exc:
            cache.delete("social:daily")  # sync() itself still waits 10 minutes before it asks Buffer again
            logging.getLogger(__name__).warning("The daily look at the social numbers failed: %s", exc)
            return Response(status=503)
    return Response(status=204)


@api_view(["PUT"])
@permission_classes([IsAdminUser])
@_guard
def variant_metrics(request, pk):
    variant = _find(SocialVariant, pk)
    data = _body(request)
    if variant.status != SocialVariant.POSTED:
        raise Invalid("Numbers can only be added to a post that is online.")
    if variant.external_id:
        raise Invalid("Buffer reads the numbers of this post.")
    try:
        day = datetime.date.fromisoformat(data["day"]) if data.get("day") else _today()
    except (TypeError, ValueError):
        raise Invalid("Unknown day.") from None
    if not variant.posted_at.astimezone(TZ).date() <= day <= _today():
        raise Invalid("Choose a day between the day it was posted and today.")
    values = {}
    for field in METRICS:
        value = data.get(field, 0)
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= MAX_COUNT:
            raise Invalid(f"{field.capitalize()} must be a whole number.")
        values[field] = value
    SocialMetric.objects.update_or_create(
        variant=variant, day=day, defaults={**values, "source": "manual", "missing": [], "extra": {}, "updated_at": timezone.now()})
    return Response({"post": _one(request, variant.post_id)})


# ---------------------------------------------------------------------------
#  Statistics
# ---------------------------------------------------------------------------
PERIODS = {"7d": 7, "30d": 30, "90d": 90, "all": None}


def _zero():
    return {f: 0 for f in METRICS}


def _add(total, more):
    for f in METRICS:
        total[f] += more[f]


@api_view(["GET"])
@permission_classes([IsAdminUser])
@_guard
def stats(request):
    """Growth inside the period. The snapshots are running totals, so a day's growth is the difference with the
    snapshot before it; a day without a snapshot counts in the next one. A total that went down (a platform
    removes fake views) counts as a negative day, so the sum always equals what the app shows."""
    period, platform = request.query_params.get("period", "30d"), request.query_params.get("platform", "")
    if period not in PERIODS or (platform and platform not in PLATFORMS):
        raise Invalid("Unknown filter.")
    today = _today()
    start = today - datetime.timedelta(days=PERIODS[period] - 1) if PERIODS[period] else None
    online = list(SocialVariant.objects.filter(status=SocialVariant.POSTED).select_related("post").prefetch_related("metrics"))
    variants = [v for v in online if not platform or v.platform == platform]

    totals, by_day, by_platform, rows = _zero(), {}, {}, []
    posted_in_period, last_update = 0, None
    for v in variants:
        posted_day = v.posted_at.astimezone(TZ).date()
        in_period = start is None or posted_day >= start
        posted_in_period += in_period
        group = by_platform.setdefault(v.platform, {"platform": v.platform, "posts": 0, **_zero()})
        group["posts"] += in_period
        own, before, missing = _zero(), _zero(), []
        for m in v.metrics.all():
            now = {f: getattr(m, f) for f in METRICS}
            if start is None or m.day >= start:
                grown = {f: now[f] - before[f] for f in METRICS}
                _add(own, grown)
                _add(by_day.setdefault(m.day, _zero()), grown)
            before, missing = now, m.missing
            last_update = max(last_update or m.updated_at, m.updated_at)
        _add(totals, own)
        _add(group, own)
        rows.append({"post_id": v.post_id, "variant_id": v.id, "title": v.post.title, "platform": v.platform,
                     "posted_at": _iso(v.posted_at), "url": v.url, "measured": bool(v.metrics.all()), "in_buffer": bool(v.external_id),
                     **{f: None if f in missing else n for f, n in own.items()}})

    first = start or min(by_day, default=today)
    days = [{"day": (first + datetime.timedelta(days=i)).isoformat(),
             **by_day.get(first + datetime.timedelta(days=i), _zero())} for i in range((today - first).days + 1)]
    return Response({
        "period": period, "platform": platform, "posts": posted_in_period, "totals": totals, "days": days,
        "platforms": sorted(by_platform.values(), key=lambda g: PLATFORMS.index(g["platform"])),
        "rows": sorted(rows, key=lambda r: (-(r["views"] or 0), r["title"], r["platform"])), "updated_at": _iso(last_update),
        "compare": compare(variants),
    })
