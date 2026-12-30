"""Hands a platform's post to the posting service, takes it back, and reads what became of it.

The one thing that must never happen is the same post going online twice. So a post is claimed in the database
(status scheduled, no external_id) before Buffer is asked, and when Buffer does not answer it is marked failed
with the advice to look in Buffer first: it is never sent again by itself.
"""
import datetime
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from social import buffer, media
from social.models import SocialMetric, SocialPost, SocialVariant
from social.text_rules import check

TZ = ZoneInfo("America/New_York")
LEAD = datetime.timedelta(minutes=5)
CLAIM = datetime.timedelta(minutes=5)
# Buffer's free plan answers 3,000 requests a month, and every post read is one of them.
SYNC_SECONDS = 10 * 60  # posts whose time has come: did they go online?
SLOW_SECONDS = 20 * 60 * 60  # the numbers of posts that are online, and posts still waiting; Buffer renews numbers daily
MEASURE_DAYS = 30
LOOK_FIRST = "Buffer did not answer, so it may have the post. Look in Buffer before you schedule it again."
S = SocialVariant


class Refused(Exception):
    """The message is shown to the admin."""


def words(variant):
    """(text, title) as Buffer gets them. A Short's text is its title; its hashtags go in the description."""
    text, tags = variant.text.strip(), " ".join(variant.hashtags)
    if variant.platform == "shorts":
        return "\n\n".join(filter(None, ["Play now at https://swishquest.com\nFree and no account needed", tags])), text
    # The same as composeText in socialCore.ts, which the panel's preview shows.
    gap = " " if "\n" not in text else "\n" if variant.platform == "x" else "\n\n"
    return (text + gap + tags if text and tags else text or tags), ""


def _check(variant):
    if variant.status not in (S.PLANNED, S.FAILED):
        raise Refused("Only a planned post can be scheduled.")
    if variant.planned_at is None or variant.planned_at < timezone.now() + LEAD:
        raise Refused("Choose a time at least 5 minutes from now.")
    errors, _ = check(variant.platform, {"text": variant.text, "title": variant.title, "hashtags": variant.hashtags})
    if errors:
        raise Refused(f"Fix the text first: {errors[0]}.")
    if variant.post.kind != SocialPost.TEXT and not variant.post.media_key:
        raise Refused(f"Add the {variant.post.kind} first.")
    if variant.post.kind == SocialPost.TEXT and variant.platform in ("tiktok", "instagram", "shorts"):
        raise Refused("This platform needs a video or an image.")
    if variant.post.kind == SocialPost.IMAGE and variant.platform == "shorts":
        raise Refused("YouTube needs a video.")


def _set(pk, **values):
    S.objects.filter(pk=pk).update(updated_at=timezone.now(), **values)


def schedule(pk, request):
    """True when Buffer has the post, False when Buffer is still reading the file: ask again in a few seconds."""
    variant = S.objects.select_related("post").get(pk=pk)
    _check(variant)
    channel = buffer.channels().get(variant.platform)
    if channel is None or not channel["ok"]:
        channel = buffer.channels(fresh=True).get(variant.platform)
    if channel is None:
        raise Refused("This account is not connected in Buffer.")
    if not channel["ok"]:
        raise Refused("Buffer lost the connection with this account. Connect it again in Buffer.")

    asset = None
    if variant.post.media_key:
        key = variant.post.media_key
        # The id is kept with the file it is of: a replaced video must not post the old one.
        asset_id = variant.asset_id if variant.asset_key == key else ""
        if asset_id:
            try:
                done = buffer.asset_ready(asset_id, channel["org"])
            except buffer.NoAnswer:
                raise
            except buffer.BufferError:
                _set(pk, asset_id="", asset_key="")
                raise
        else:
            url = media.view_urls([key], request).get(key)
            if not url:
                raise Refused("The file is missing in the storage. Add it again.")
            asset_id, done = buffer.upload(url, key.rsplit("/", 1)[-1], channel["org"])
            _set(pk, asset_id=asset_id, asset_key=key)
        if not done:
            return False
        asset = {variant.post.kind: {"id": asset_id}}

    with transaction.atomic():
        variant = S.objects.select_for_update(of=("self",)).select_related("post").get(pk=pk)
        _check(variant)
        if asset and variant.post.media_key != key:
            raise Refused("The file was replaced in the meantime. Try again.")
        before = variant.status
        variant.status, variant.external_id, variant.error = S.SCHEDULED, "", ""
        variant.save()
    text, title = words(variant)
    try:
        external_id = buffer.create(channel["id"], text, variant.planned_at.astimezone(datetime.timezone.utc), asset,
                                    buffer.metadata(variant.platform, variant.post.kind, title))
    except buffer.NoAnswer as exc:
        _set(pk, status=S.FAILED, error=LOOK_FIRST, asset_id="", asset_key="")
        raise Refused(LOOK_FIRST) from exc
    except buffer.BufferError:
        _set(pk, status=before)
        raise
    except Exception:
        _set(pk, status=S.FAILED, error=LOOK_FIRST, asset_id="", asset_key="")
        raise
    # An asset belongs to one post: the next one gets its own.
    _set(pk, external_id=external_id, asset_id="", asset_key="")
    return True


def take_back(pk):
    variant = S.objects.get(pk=pk)
    if variant.status != S.SCHEDULED:
        raise Refused("This post is not with Buffer.")
    if not variant.external_id:
        # Our server stopped between the claim and Buffer's answer.
        if variant.updated_at > timezone.now() - CLAIM:
            raise Refused("This post is being handed to Buffer. Try again in a few minutes.")
        _set(pk, status=S.FAILED, error=LOOK_FIRST)
        return
    try:
        buffer.delete(variant.external_id)
    except buffer.NoAnswer as exc:
        raise Refused("Buffer did not answer. Try again in a minute.") from exc
    except buffer.BufferError:
        # Already online, or already removed in Buffer: show that instead.
        _read(variant)
        variant.refresh_from_db()
        if variant.status == S.SCHEDULED:
            raise
        return
    _set(pk, status=S.PLANNED, external_id="", error="")


# ---------------------------------------------------------------------------
#  What became of it
# ---------------------------------------------------------------------------
def numbers(metrics):
    """Our five counts from Buffer's, or None when Buffer has none yet."""
    got = {m["type"]: max(0, int(m["value"])) for m in metrics or [] if isinstance(m.get("value"), (int, float))}
    if not got:
        return None
    return {"views": got.get("views", got.get("impressions", 0)), "likes": got.get("reactions", got.get("likes", 0)),
            "comments": got.get("comments", 0), "shares": got.get("shares", 0) + got.get("reposts", 0),
            "saves": got.get("saves", 0)}


def _read(variant):
    """Copies the state and the numbers of one post from Buffer. True when something changed."""
    known = S.objects.filter(pk=variant.pk, external_id=variant.external_id)
    try:
        post = buffer.fetch(variant.external_id)
    except buffer.NotFound:
        if variant.status != S.SCHEDULED:
            return False
        return bool(known.filter(status=S.SCHEDULED).update(
            status=S.FAILED, external_id="", error="It was removed in Buffer.", updated_at=timezone.now()))
    changed = False
    if post["status"] == "sent" and variant.status != S.POSTED:
        link = post.get("externalLink") or ""
        variant.posted_at = parse_datetime(post.get("sentAt") or "") or timezone.now()
        known.update(status=S.POSTED, posted_at=variant.posted_at, error="", updated_at=timezone.now(),
                     url=link if link.startswith("https://") and len(link) <= 500 else "")
        variant.status, changed = S.POSTED, True
    elif post["status"] == "error" and variant.status == S.SCHEDULED:
        why = ((post.get("error") or {}).get("message") or "Buffer gives no reason.")[:300]
        known.update(status=S.FAILED, error=why, updated_at=timezone.now())
        return True
    elif variant.status == S.SCHEDULED:
        due = parse_datetime(post.get("dueAt") or "")
        if due and due != variant.planned_at:  # moved in Buffer itself
            known.update(planned_at=due, updated_at=timezone.now())
            return True
    if variant.status == S.POSTED:
        totals = numbers(post.get("metrics"))
        if totals:
            # The numbers count for the day Buffer read them, never for a day before the post existed.
            read = parse_datetime(post.get("metricsUpdatedAt") or "") or timezone.now()
            day = max(read, variant.posted_at).astimezone(TZ).date()
            old = SocialMetric.objects.filter(variant=variant, day=day).first()
            if old is None or any(getattr(old, f) != n for f, n in totals.items()):
                SocialMetric.objects.update_or_create(
                    variant=variant, day=day, defaults={**totals, "source": "buffer", "updated_at": timezone.now()})
                changed = True
    return changed


def sync():
    """Reads from Buffer what may have changed. True when something did."""
    if not buffer.ready() or not cache.add("social:buffer:sync", 1, SYNC_SECONDS):
        return False
    ours, now = S.objects.exclude(external_id=""), timezone.now()
    rows = list(ours.filter(status=S.SCHEDULED, planned_at__lte=now)[:30])
    if cache.add("social:buffer:slow", 1, SLOW_SECONDS):
        rows += ours.filter(status=S.SCHEDULED, planned_at__gt=now)[:30]
        rows += ours.filter(status=S.POSTED, posted_at__gte=now - datetime.timedelta(days=MEASURE_DAYS)).order_by("-posted_at")[:40]
    changed = False
    for variant in rows:
        changed = _read(variant) or changed
    return changed
