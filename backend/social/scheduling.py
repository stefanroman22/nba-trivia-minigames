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


def _check(variant):
    if variant.status not in (S.PLANNED, S.FAILED):
        raise Refused("Only a planned post can be scheduled.")
    if variant.planned_at is None or variant.planned_at < timezone.now() + LEAD:
        raise Refused("Choose a time at least 5 minutes from now.")
    errors, _ = check(variant.platform, {"text": variant.text, "title": variant.title, "hashtags": variant.hashtags})
    if errors:
        raise Refused(f"Fix the text first: {errors[0]}.")
    if variant.post.kind != SocialPost.TEXT and not _file(variant.post):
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
        _check(variant)
        if asset and _file(variant.post) != key:
            raise Refused("The file was replaced in the meantime. Try again.")
        before = variant.status
        variant.forget_service()
        variant.status, variant.error = S.SCHEDULED, ""
        variant.save()
    text, title = reading.words(variant)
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
        reading.read_one(variant)
        variant.refresh_from_db()
        if variant.status == S.SCHEDULED:
            raise
        return
    _set(pk, status=S.PLANNED, external_id="", error="")


