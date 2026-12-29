"""Where the videos and images of social posts live: a PRIVATE Supabase Storage bucket.

Drafts must not be public, and the repository is, so the files are neither in git nor in a public bucket.
The panel's browser uploads straight to storage with a one-time address (a video is larger than a request
to our own server may be) and plays from an address that expires.

Settings (docs/CREDENTIALS.md): SOCIAL_STORAGE_URL (https://<ref>.supabase.co), SOCIAL_STORAGE_KEY (secret,
server only) and SOCIAL_STORAGE_BUCKET. Without them a DEBUG server keeps the files in MEDIA_ROOT, and any
other server says that storage is not set up.
"""
import re
import uuid
from urllib.parse import quote

from django.conf import settings

TYPES = {"video/mp4": "mp4", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
MAX_BYTES = 50 * 1024 * 1024  # Supabase's own limit per file on the free plan
VIEW_SECONDS = 2 * 60 * 60
TIMEOUT = 8
KEY_RE = re.compile(r"^posts/\d+/[0-9a-f]{32}\.(mp4|jpg|png|webp)$")


class MediaError(Exception):
    """Storage is not set up, or did not answer. The message can be shown to the admin."""


def _remote():
    url = (settings.SOCIAL_STORAGE_URL or "").rstrip("/")
    return (url, settings.SOCIAL_STORAGE_KEY, settings.SOCIAL_STORAGE_BUCKET) if url and settings.SOCIAL_STORAGE_KEY else None


def is_local():
    return _remote() is None and settings.DEBUG


def ready():
    return _remote() is not None or is_local()


def new_key(post_id, content_type):
    return f"posts/{post_id}/{uuid.uuid4().hex}.{TYPES[content_type]}"


def valid_key(key, post_id):
    return isinstance(key, str) and bool(KEY_RE.match(key)) and key.startswith(f"posts/{post_id}/")


def _call(path, body):
    import requests  # lazy, like users/google_auth.py

    base, secret, _ = _remote()
    try:
        res = requests.post(
            f"{base}/storage/v1{path}", json=body, timeout=TIMEOUT,
            headers={"Authorization": f"Bearer {secret}", "apikey": secret},
        )
        data = res.json()
    except (requests.RequestException, ValueError) as exc:
        raise MediaError("The video storage did not answer. Try again in a minute.") from exc
    if not res.ok:
        raise MediaError(f"The video storage refused the request ({res.status_code}).")
    return base, data


def upload_target(key):
    """{"url", "method"}: where the browser sends the file."""
    remote = _remote()
    if remote:
        base, data = _call(f"/object/upload/sign/{remote[2]}/{quote(key)}", {})
        return {"url": f"{base}/storage/v1{data['url']}", "method": "PUT", "local": False}
    if is_local():
        return {"url": f"/admin/social/local-upload/{key}", "method": "PUT", "local": True}
    raise MediaError("Video storage is not set up on this server yet.")


def view_urls(keys, request):
    """{key: address that works for VIEW_SECONDS}. A key storage does not know is left out."""
    keys = [k for k in keys if k]
    remote = _remote()
    if not keys:
        return {}
    if remote:
        base, rows = _call(f"/object/sign/{remote[2]}", {"expiresIn": VIEW_SECONDS, "paths": keys})
        return {r["path"]: f"{base}/storage/v1{r['signedURL']}" for r in rows if r.get("signedURL")}
    if is_local():
        return {k: request.build_absolute_uri(f"{settings.MEDIA_URL}social/{k}") for k in keys}
    return {}
