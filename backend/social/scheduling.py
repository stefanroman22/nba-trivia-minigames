"""Hands a platform's post to the posting service and takes it back. What became of it: social/reading.py.

The one thing that must never happen is the same post going online twice. So a post is claimed in the database
(status scheduled, no external_id) before Buffer is asked, and when Buffer does not answer it is marked failed
with the advice to look in Buffer first: it is never sent again by itself.
"""
import datetime

from django.db import transaction
from django.utils import timezone

from social import buffer, media, reading
from social.models import SocialPost, SocialVariant
from social.text_rules import check

LEAD = datetime.timedelta(minutes=5)
CLAIM = datetime.timedelta(minutes=5)
LOOK_FIRST = reading.LOOK_FIRST
S = SocialVariant


class Refused(Exception):
    """The message is shown to the admin."""


def _file(post):
    """What names the post's file: our own copy, else the one Buffer has of a post made there."""
    return post.media_key or (post.service_key if post.source_url else "")


def _check(variant, at):
    """`at`: the time it goes online, or None for at once."""
    if variant.status == S.POSTED:
        raise Refused("This is already online.")
    if variant.status == S.SCHEDULED and not variant.external_id:
        raise Refused("This post is being handed to Buffer. Try again in a few minutes.")
    if variant.status == S.SCHEDULED and variant.planned_at and variant.planned_at <= timezone.now():
        raise Refused("Buffer is posting this already.")
    if variant.status == S.SKIPPED:
        raise Refused("This platform is skipped.")
    if at is not None and at < timezone.now() + LEAD:
        raise Refused("Choose a time at least 5 minutes from now.")
    if _with_buffer(variant):
        return  # Buffer checked its own post
    errors, _ = check(variant.platform, {"text": variant.text, "title": variant.title, "hashtags": variant.hashtags})
    if errors:
        raise Refused(f"Fix the text first: {errors[0]}.")
    if variant.post.kind != SocialPost.TEXT and not _file(variant.post):
        raise Refused(f"Add the {variant.post.kind} first.")
    if variant.post.kind == SocialPost.TEXT and variant.platform in ("tiktok", "instagram", "shorts"):
        raise Refused("This platform needs a video or an image.")
    if variant.post.kind == SocialPost.IMAGE and variant.platform == "shorts":
        raise Refused("YouTube needs a video.")


def _with_buffer(variant):
    """Buffer has this post as a draft or scheduled. One that failed there is made again."""
    return bool(variant.external_id) and variant.status in (S.DRAFT, S.SCHEDULED)


def _set(pk, **values):
    S.objects.filter(pk=pk).update(updated_at=timezone.now(), **values)


def _channel(platform):
    channel = buffer.channels().get(platform)
    if channel is None or not channel["ok"]:
        channel = buffer.channels(fresh=True).get(platform)
    if channel is None:
        raise Refused("This account is not connected in Buffer, so you post here by hand.")
    if not channel["ok"]:
        raise Refused("Buffer lost the connection with this account. Connect it again in Buffer.")
    return channel


def publish(pk, request, at=None):
    """Hands one platform's post to Buffer, to go online at `at`, or at once when that is None.
    True when Buffer has it, False when Buffer is still reading the file: ask again in a few seconds."""
    variant = S.objects.select_related("post").get(pk=pk)
    _check(variant, at)
    channel = _channel(variant.platform)
    if variant.error == LOOK_FIRST and not variant.external_id:
        # The time before, Buffer did not answer. Is the post there after all?
        reading.sync(force=True)
        variant.refresh_from_db()
        if variant.external_id:
            raise Refused("Buffer had this post after all, so it was not sent again.")
    if _with_buffer(variant):
        _release(variant, at)
        return True
    return _create(variant, request, at, channel)


def _release(variant, at):
    """The post is in Buffer: that same post gets the time. A second one would leave the first behind."""
    pk = variant.pk
    try:
        row = buffer.fetch(variant.external_id)
    except buffer.NotFound as exc:
        reading.read_one(variant)
        raise Refused("Buffer does not have this post any more.") from exc
    if row["status"] in ("sent", "sending", "error"):
        reading.apply(variant, row)
        raise Refused({"sent": "This is already online.", "sending": "Buffer is posting this already."}.get(
            row["status"], "This post failed in Buffer. Look at the reason first."))
    if reading.differs(variant, row):
        reading.apply(variant, row)
        raise Refused("This post was changed in Buffer. Look at it again before it goes out.")
    with transaction.atomic():
        variant = S.objects.select_for_update(of=("self",)).select_related("post").get(pk=pk)
        _check(variant, at)
        if not _with_buffer(variant):
            raise Refused("This post was changed in the meantime. Look at it again.")
        before = {"status": variant.status, "planned_at": variant.planned_at}
        # A time that has come says that Buffer is posting it: a second press is refused.
        variant.status, variant.planned_at, variant.error = S.SCHEDULED, at or timezone.now(), ""
        variant.save()
    try:
        buffer.release(variant.external_id, at and at.astimezone(datetime.timezone.utc))
    except buffer.NoAnswer as exc:
        # It is one and the same post, so the next look in Buffer (reading.py) shows what happened.
        raise Refused("Buffer did not answer, so this may or may not have gone through. Wait a few minutes and open this page "
                      "again: it then shows what Buffer did.") from exc
    except buffer.BufferError:
        _set(pk, **before)
        raise


def _create(variant, request, at, channel):
    pk, asset = variant.pk, None
    key = _file(variant.post)
    if key:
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
            own = bool(variant.post.media_key)
            url = media.view_urls([key], request).get(key) if own else variant.post.source_url
            if not url:
                raise Refused("The file is missing in the storage. Add it again.")
            name = key.rsplit("/", 1)[-1] if own else "video.mp4" if variant.post.kind == SocialPost.VIDEO else "image.jpg"
            asset_id, done = buffer.upload(url, name, channel["org"])
            _set(pk, asset_id=asset_id, asset_key=key)
        if not done:
            return False
        asset = {variant.post.kind: {"id": asset_id}}

    with transaction.atomic():
        variant = S.objects.select_for_update(of=("self",)).select_related("post").get(pk=pk)
        _check(variant, at)
        if _with_buffer(variant):
            raise Refused("Buffer has this post now. Look at it again.")
        if asset and _file(variant.post) != key:
            raise Refused("The file was replaced in the meantime. Try again.")
        before = {f: getattr(variant, f) for f in ("status", "planned_at", "error", "external_id", "past_ids")}
        variant.forget_service()
        variant.status, variant.planned_at, variant.error = S.SCHEDULED, at or timezone.now(), ""
        variant.save()
    text, title = reading.words(variant)
    try:
        external_id = buffer.create(channel["id"], text, at and at.astimezone(datetime.timezone.utc), asset,
                                    buffer.metadata(variant.platform, variant.post.kind, title))
    except buffer.NoAnswer as exc:
        _set(pk, status=S.FAILED, error=LOOK_FIRST, asset_id="", asset_key="")
        raise Refused(LOOK_FIRST) from exc
    except buffer.BufferError:
        _set(pk, **before)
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
        reading.read_one(variant)
        variant.refresh_from_db()
        if variant.status == S.SCHEDULED:
            raise
        return
    _set(pk, status=S.PLANNED, external_id="", error="")


