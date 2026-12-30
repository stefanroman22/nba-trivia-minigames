"""Reads from the posting service what it has: posts made in Buffer itself, what went online, and how it does.

Buffer is only read here, never changed. One list of posts answers everything, so a look costs one request per 50
posts; the free plan answers 3,000 requests a month.
"""
import datetime
import re
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from social import buffer
from social.models import SocialMetric, SocialPost, SocialVariant
from social.text_rules import PLATFORMS

TZ = ZoneInfo("America/New_York")
SYNC_SECONDS = 10 * 60
LOOK_FIRST = "Buffer did not answer, so it may have the post. Look in Buffer before you schedule it again."
SITE_LINE = "Play now for free at https://swishquest.com"
TAGS_AT_END = re.compile(r"(?:^|\s)(#\w+(?:\s+#\w+)*)\s*$")
S = SocialVariant


# ---------------------------------------------------------------------------
#  Words
# ---------------------------------------------------------------------------
def words(variant):
    """(text, title) as Buffer gets them. A Short's text is its title; its hashtags go in the description."""
    text, tags = variant.text.strip(), " ".join(variant.hashtags)
    if variant.platform == "shorts":
        return "\n\n".join(filter(None, [SITE_LINE, tags])), text
    # The same as composeText in socialCore.ts, which the panel's preview shows.
    gap = " " if "\n" not in text else "\n" if variant.platform == "x" else "\n\n"
    return (text + gap + tags if text and tags else text or tags), ""


def _split(platform, row):
    """(text, hashtags) of a post in Buffer: the reverse of words()."""
    whole = (row.get("text") or "").strip()
    end = TAGS_AT_END.search(whole)
    tags = end.group(1).split() if end else []
    if platform == "shorts":
        return ((row.get("metadata") or {}).get("title") or "").strip(), tags
    return (whole[:end.start()].strip() if end else whole), tags


def _name(row, text):
    """A name for the panel's list: the first sentence."""
    first = re.split(r"(?<=[.!?])\s|\n", text.strip(), maxsplit=1)[0].rstrip(".!")
    return (first if len(first) <= 60 else first[:59].rstrip() + "…") or "Post from Buffer"


# ---------------------------------------------------------------------------
#  One post
# ---------------------------------------------------------------------------
def numbers(metrics):
    """{counts, "missing", "extra"} from Buffer's metrics, or None when Buffer has none yet."""
    got = {m["type"]: max(0, m["value"]) for m in metrics or [] if isinstance(m.get("value"), (int, float))}
    if not got:
        return None
    names = {"views": ("views", "impressions"), "likes": ("reactions", "likes"), "comments": ("comments",),
             "shares": ("shares", "reposts"), "saves": ("saves",)}
    counts, missing = {}, []
    for field, types in names.items():
        found = [got[t] for t in types if t in got]
        if not found:
            missing.append(field)
        counts[field] = int(sum(found) if field == "shares" else found[0]) if found else 0
    extra = {}
    # Buffer writes 0 when a platform leaves reach out of its answer.
    if got.get("reach"):
        extra["reach"] = int(got["reach"])
    if got.get("averageTimeWatched"):
        extra["watch_s"] = round(got["averageTimeWatched"], 1)
    return {**counts, "missing": missing, "extra": extra}


def _measure(variant, row):
    found = numbers(row.get("metrics"))
    if not found:
        return False
    read = parse_datetime(row.get("metricsUpdatedAt") or "") or timezone.now()
    if read < variant.posted_at:  # zeros from before it was online: not measured yet
        return False
    day = read.astimezone(TZ).date()  # the day Buffer read them
    old = SocialMetric.objects.filter(variant=variant, day=day).first()
    if old and all(getattr(old, f) == n for f, n in found.items()):
        return False
    SocialMetric.objects.update_or_create(
        variant=variant, day=day, defaults={**found, "source": "buffer", "updated_at": timezone.now()})
    return True


def _apply(variant, row):
    """Copies the state, the words and the numbers of one post from Buffer. True when something changed."""
    now, state, new = timezone.now(), row["status"], {}
    due = parse_datetime(row.get("dueAt") or "")
    if state == "sent" and variant.status != S.POSTED:
        link = row.get("externalLink") or ""
        new = {"status": S.POSTED, "posted_at": parse_datetime(row.get("sentAt") or "") or now, "error": "",
               "url": link if link.startswith("https://") and len(link) <= 500 else ""}
        if variant.planned_at is None and due:
            new["planned_at"] = due
    elif state == "error" and variant.status in (S.SCHEDULED, S.DRAFT):
        new = {"status": S.FAILED, "error": ((row.get("error") or {}).get("message") or "Buffer gives no reason.")[:300]}
        if due:
            new["planned_at"] = due
    elif state in ("scheduled", "sending") and variant.status != S.POSTED:
        new = {"status": S.SCHEDULED, "planned_at": due or variant.planned_at, "error": ""}
    elif state in ("draft", "needs_approval") and variant.status != S.POSTED:
        new = {"status": S.DRAFT, "planned_at": None, "error": ""}
    if state != "error" and variant.status != S.POSTED:
        text, tags = _split(variant.platform, row)
        same = text == variant.text if variant.platform == "shorts" else (row.get("text") or "").strip() == words(variant)[0]
        if not same or (variant.platform == "shorts" and tags != variant.hashtags):  # written or changed in Buffer itself
            new |= {"text": text, "hashtags": tags}
    elif state == "sent" and not variant.url and (row.get("externalLink") or "").startswith("https://"):
        new["url"] = row["externalLink"][:500]  # the link can come later than the post
    new = {f: v for f, v in new.items() if getattr(variant, f) != v}
    if new:
        # Only while it is still this post: it can be taken back in the meantime.
        if not S.objects.filter(pk=variant.pk, external_id=row["id"]).update(updated_at=now, **new):
            return False
        for field, value in new.items():
            setattr(variant, field, value)
    return (variant.status == S.POSTED and _measure(variant, row)) or bool(new)


def read_one(variant):
    """Asks Buffer about one post. True when something changed."""
    try:
        return _apply(variant, buffer.fetch(variant.external_id))
    except buffer.NotFound:
        gone = S.objects.filter(pk=variant.pk, external_id=variant.external_id)
        if variant.status == S.DRAFT:  # the draft was deleted in Buffer: the words stay here
            return bool(gone.update(external_id="", updated_at=timezone.now()))
        return bool(gone.filter(status=S.SCHEDULED).update(
            status=S.FAILED, external_id="", error="It was removed in Buffer.", updated_at=timezone.now()))


# ---------------------------------------------------------------------------
#  Posts made in Buffer itself
# ---------------------------------------------------------------------------
def _ours(platform, row):
    """A post this panel sent without hearing the answer. It is that post, not a new one."""
    due = parse_datetime(row.get("dueAt") or "")
    if due is None:
        return None
    due = due.replace(microsecond=0)
    lost = S.objects.filter(platform=platform, external_id="", planned_at__gte=due, planned_at__lt=due + datetime.timedelta(seconds=1))
    return lost.filter(status=S.SCHEDULED).first() or lost.filter(status=S.FAILED, error=LOOK_FIRST).first()


def _https(url):
    return url if isinstance(url, str) and url.startswith("https://") and len(url) <= 500 else ""


def _take_in(platform, row):
    """Gives a post from Buffer its place in the panel. Returns (its variant, the new SocialPost or None)."""
    lost = _ours(platform, row)
    if lost:
        S.objects.filter(pk=lost.pk, external_id="").update(external_id=row["id"], error="")
        lost.external_id = row["id"]
        return lost, None
    file = next(iter(row.get("assets") or []), None) or {}
    source = _https(file.get("source"))
    key = (file.get("id") or source)[:200]
    spot = S.objects.filter(post__service_key=key, post__hidden=False, platform=platform, external_id="").order_by("post_id").first() if key else None
    post, (text, tags) = None, _split(platform, row)
    if spot is None:
        mime, length = file.get("mimeType") or "", (file.get("video") or {}).get("durationMs")
        post = SocialPost.objects.create(
            title=_name(row, text), service_key=key, duration_s=length / 1000 if length else None, source_url=source, source_poster=_https(file.get("thumbnail")),
            kind=SocialPost.TEXT if not file else SocialPost.IMAGE if mime.startswith("image/") else SocialPost.VIDEO)
        S.objects.bulk_create([S(post=post, platform=p) for p in PLATFORMS])
        spot = post.variants.get(platform=platform)
    elif spot.status != S.POSTED:
        spot.status, spot.planned_at, spot.error = S.DRAFT, None, ""
    spot.text, spot.hashtags, spot.external_id = text, tags, row["id"]
    spot.save()
    return spot, post


def _fill_by_hand(post):
    """One text goes to every platform (owner, 2026-12-30): Facebook and X, posted by hand, get it too.
    LinkedIn is off for now and Reddit has its own rules, so those two are skipped until someone turns them on."""
    by_platform = {v.platform: v for v in post.variants.all()}
    base = next((by_platform[p] for p in ("tiktok", "instagram", "shorts") if by_platform[p].text), None)
    for platform in ("facebook", "x"):
        v = by_platform[platform]
        if base and not v.text and not v.external_id:
            v.text = base.text.replace(" (link in bio)", "")
            v.hashtags = base.hashtags[:1] if platform == "x" else []
            v.save()
    post.variants.filter(platform__in=("linkedin", "reddit"), text="", external_id="").update(status=S.SKIPPED)


def sync():
    """Reads what Buffer has. True when something changed here."""
    if not buffer.ready() or not cache.add("social:buffer:sync", 1, SYNC_SECONDS):
        return False
    orgs, platform_of = {}, {}
    for platform, channel in buffer.channels().items():
        orgs.setdefault(channel["org"], []).append(channel["id"])
        platform_of[channel["id"]] = platform
    rows = [r for org, ids in orgs.items() for r in buffer.listing(org, ids)]
    old = {i for ids in S.objects.exclude(past_ids=[]).values_list("past_ids", flat=True) for i in ids}
    changed, new_posts = False, []
    for row in rows:
        platform = platform_of.get(row.get("channelId"))
        if platform is None or row["id"] in old:
            continue
        variant = S.objects.filter(external_id=row["id"]).first()
        if variant is None:
            try:
                with transaction.atomic():
                    variant, post = _take_in(platform, row)
            except IntegrityError:  # someone else's look took it in at the same moment
                continue
            new_posts += [post] if post else []
            changed = True
        changed = _apply(variant, row) or changed
    for post in new_posts:
        _fill_by_hand(post)
    # Not in the list any more: removed in Buffer.
    waiting = S.objects.filter(status__in=(S.SCHEDULED, S.DRAFT)).exclude(external_id="").exclude(external_id__in=[r["id"] for r in rows])
    for variant in waiting[:10]:
        changed = read_one(variant) or changed
    return changed
