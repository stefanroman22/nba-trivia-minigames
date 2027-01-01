"""The posting service: Buffer puts a post online at its time, and tells us how the post did.

One personal API key (BUFFER_API_KEY, docs/CREDENTIALS.md 14) reaches every account connected in Buffer. It is
a secret: only this server uses it. Without it the panel works as before and everything is posted by hand.
API: https://developers.buffer.com (GraphQL; files go to a separate upload address).

This module only talks to Buffer. What an answer means for a post is decided in social/scheduling.py.
"""
from django.conf import settings
from django.core.cache import cache

API = "https://api.buffer.com"
UPLOADS = "https://uploads.buffer.com/uploads/url"
TIMEOUT = 10
UPLOAD_WAIT = 20  # seconds Buffer may take to fetch a video before it answers "processing"
SERVICES = {"tiktok": "tiktok", "instagram": "instagram", "youtube": "shorts", "facebook": "facebook",
            "twitter": "x", "linkedin": "linkedin"}
# Buffer's free plan does not put these online by itself (YouTube: refused on 2027-01-01, Buffer calls it temporary).
# They are posted by hand, and a draft Buffer holds of them is left alone. Buffer still counts their numbers once they
# are online. Take one out when Buffer posts it again.
BY_HAND = {"shorts"}
YOUTUBE_SPORTS = "17"
UNSURE = ("UnexpectedError", "RestProxyError")  # something broke on Buffer's side, maybe after it was done
CHANNELS_KEY = "social:buffer:channels:3"


class BufferError(Exception):
    """Buffer refused, and nothing was done. The message can be shown to the admin."""


class NoAnswer(BufferError):
    """Buffer did not answer: what was asked may or may not have happened."""


class NotFound(BufferError):
    """Buffer does not have this post (any more)."""


def ready():
    return bool(settings.BUFFER_API_KEY)


def _request(url, body, headers=None, timeout=TIMEOUT):
    import requests  # lazy, like users/google_auth.py

    if not ready():
        raise BufferError("The posting service is not connected on this server.")
    try:
        res = requests.post(url, json=body, timeout=timeout,
                            headers={"Authorization": f"Bearer {settings.BUFFER_API_KEY}", **(headers or {})})
    except requests.ConnectTimeout as exc:
        raise BufferError("Buffer can't be reached. Try again in a minute.") from exc
    except requests.RequestException as exc:
        raise NoAnswer("Buffer did not answer.") from exc
    if res.status_code in (401, 403):
        raise BufferError("Buffer refused our key. It may have expired: make a new one in Buffer and put it in Vercel.")
    if res.status_code == 429:
        raise BufferError("Buffer gets too many requests from us right now. Try again later.")
    try:
        data = res.json()
    except ValueError as exc:
        raise NoAnswer("Buffer did not answer as expected.") from exc
    if res.status_code >= 500:
        raise NoAnswer("Buffer has a problem right now.")
    return res, data if isinstance(data, dict) else {}


def _graphql(query, variables=None, partial=False):
    """`data` of the answer. partial: a field that failed (statistics, say) may be missing."""
    res, body = _request(API, {"query": query, "variables": variables or {}})
    errors = body.get("errors") or []
    if body.get("data") and (partial or not errors):
        return body["data"]
    first = errors[0] if errors and isinstance(errors[0], dict) else {}
    code = (first.get("extensions") or {}).get("code", "")
    if code == "NOT_FOUND":
        raise NotFound("Buffer does not have this post.")
    if code in ("UNAUTHORIZED", "FORBIDDEN"):
        raise BufferError("Buffer refused our key. It may have expired: make a new one in Buffer and put it in Vercel.")
    if code == "UNEXPECTED":
        raise NoAnswer("Buffer has a problem right now.")
    raise BufferError(f"Buffer refused: {str(first.get('message') or res.status_code)[:200]}")


# ---------------------------------------------------------------------------
#  Accounts
# ---------------------------------------------------------------------------
def channels(fresh=False):
    """{platform: {"id", "org", "name", "ok"}} of the accounts Buffer can post to; one per platform."""
    return {p: c for p, c in accounts(fresh).items() if p not in BY_HAND}


def accounts(fresh=False):
    """The same for every account connected in Buffer, also those it only reads."""
    if not ready():
        return {}
    known = None if fresh else cache.get(CHANNELS_KEY)
    if known is not None:
        return known
    found = {}
    for org in _graphql("query { account { organizations { id } } }")["account"]["organizations"]:
        rows = _graphql(
            "query($org: OrganizationId!) { channels(input: {organizationId: $org}) "
            "{ id name service isDisconnected isLocked } }", {"org": org["id"]})["channels"]
        for c in rows:
            platform = SERVICES.get(c["service"])
            ok = not (c["isDisconnected"] or c["isLocked"])
            if platform and (platform not in found or (ok and not found[platform]["ok"])):
                found[platform] = {"id": c["id"], "org": org["id"], "name": c["name"], "ok": ok}
    cache.set(CHANNELS_KEY, found, 60 * 60)
    return found


# ---------------------------------------------------------------------------
#  Posts
# ---------------------------------------------------------------------------
def upload(url, filename, org):
    """(asset id, ready). Buffer fetches the file from `url` itself."""
    res, asset = _request(UPLOADS, {"url": url, "metadata": {"filename": filename, "organizationId": org}},
                          {"Prefer": f"wait={UPLOAD_WAIT}"}, timeout=UPLOAD_WAIT + TIMEOUT)
    if not res.ok or not asset.get("id"):
        raise BufferError(f"Buffer could not take the file ({res.status_code}).")
    if asset.get("status") == "failed":
        raise BufferError("Buffer could not read the file.")
    return asset["id"], asset.get("status") != "processing"


def asset_ready(asset_id, org):
    rows = _graphql("query($org: OrganizationId!, $ids: [AssetId!]) { assets(input: {organizationId: $org, ids: $ids}) "
                    "{ edges { node { id status } } } }", {"org": org, "ids": [asset_id]})["assets"]["edges"]
    status = next((r["node"]["status"] for r in rows if r["node"]["id"] == asset_id), "failed")
    if status == "failed":
        raise BufferError("Buffer could not read the file.")
    return status == "ready"


def metadata(platform, kind, title):
    if platform == "instagram":
        return {"instagram": {"type": "reel" if kind == "video" else "post", "shouldShareToFeed": True}}
    if platform == "shorts":
        return {"youtube": {"type": "short", "title": title, "categoryId": YOUTUBE_SPORTS, "privacy": "public",
                            "madeForKids": False}}
    if platform == "tiktok":  # TikTok's rule for a post about your own business: the label "Promotional content"
        return {"tiktok": {"isBrandOrganic": True}}
    return {}


def _when(due_at):
    """When Buffer posts it: at `due_at`, or at once when that is None."""
    if due_at is None:
        return {"mode": "shareNow"}
    return {"mode": "customScheduled", "dueAt": due_at.strftime("%Y-%m-%dT%H:%M:%S.000Z")}


def create(channel_id, text, due_at, asset, meta):
    """The id of the new post. `asset`: {"video": {"id"}}, {"image": {"id"}} or None."""
    answer = _graphql(
        "mutation($input: CreatePostInput!) { createPost(input: $input) { __typename "
        "... on PostActionSuccess { post { id } } ... on MutationError { message } } }",
        {"input": {"channelId": channel_id, "text": text, "assets": [asset] if asset else [], "metadata": meta,
                   "schedulingType": "automatic", "needsApproval": False, **_when(due_at)}})["createPost"]
    if answer.get("post"):
        return answer["post"]["id"]
    if answer.get("__typename") in UNSURE:
        raise NoAnswer("Buffer did not say whether this went through.")
    raise BufferError(f"Buffer refused: {str(answer.get('message') or 'no reason given')[:200]}")


def release(post_id, due_at):
    """Gives a post Buffer already has (a draft, or a scheduled one) a time, or posts it at once. Its text, file and
    settings stay as they are in Buffer. It stays the same post, so nothing is left behind that could go out again."""
    answer = _graphql(
        "mutation($input: EditPostInput!) { editPost(input: $input) { __typename "
        "... on PostActionSuccess { post { id status } } ... on MutationError { message } } }",
        {"input": {"id": post_id, "schedulingType": "automatic", "saveToDraft": False, **_when(due_at)}})["editPost"]
    if answer.get("__typename") in UNSURE:
        raise NoAnswer("Buffer did not say whether this went through.")
    if not answer.get("post"):
        raise BufferError(f"Buffer refused: {str(answer.get('message') or 'no reason given')[:200]}")
    if answer["post"].get("status") in ("draft", "needs_approval"):
        raise BufferError("Buffer kept this as a draft. Schedule it in Buffer itself.")


def delete(post_id):
    answer = _graphql(
        "mutation($input: DeletePostInput!) { deletePost(input: $input) { __typename "
        "... on DeletePostSuccess { id } ... on MutationError { message } } }", {"input": {"id": post_id}})["deletePost"]
    if not answer.get("id"):
        raise BufferError(f"Buffer refused: {str(answer.get('message') or 'no reason given')[:200]}")


FIELDS = """id status text channelId dueAt sentAt externalLink error { message } metrics { type value } metricsUpdatedAt
  assets { id mimeType source thumbnail ... on VideoAsset { video { durationMs } } } metadata { ... on YoutubePostMetadata { title } }"""
PAGE, PAGES = 50, 4


def listing(org, channel_ids):
    """Every post Buffer has for these accounts, also the ones made in Buffer itself. One request per 50 posts."""
    found, after = [], None
    for _ in range(PAGES):
        page = _graphql(
            "query($first: Int, $after: String, $input: PostsInput!) { posts(first: $first, after: $after, input: $input) "
            "{ edges { node { " + FIELDS + " } } pageInfo { hasNextPage endCursor } } }",
            {"first": PAGE, "after": after, "input": {"organizationId": org, "sort": [{"field": "createdAt", "direction": "desc"}], "filter": {
                "channelIds": channel_ids, "status": ["draft", "needs_approval", "scheduled", "sending", "sent", "error"]}}},
            partial=True).get("posts")
        if not page:
            raise BufferError("Buffer did not give its list of posts.")
        found += [e["node"] for e in page["edges"] if e and e.get("node")]
        after = page["pageInfo"]["endCursor"]
        if not page["pageInfo"]["hasNextPage"] or not after:
            break
    return found


def fetch(post_id):
    """What became of one post: the same fields as in listing()."""
    post = _graphql(
        "query($id: PostId!) { post(input: {id: $id}) { " + FIELDS + " } }", {"id": post_id}, partial=True).get("post")
    if not post:
        raise NotFound("Buffer does not have this post.")
    return post
