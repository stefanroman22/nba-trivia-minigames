"""Admin-only read of the automated divisions' state (/admin -> Divisions tab).

The pipelines (team, marketing, testers, checkers, SEO, security) keep their state as JSON files on the
public branch `team-state` of this repository (docs/team/BOARD.md is the contract). This view fetches the
three index files from raw.githubusercontent.com and returns them in one payload:

    { "fetchedAt": ISO, "stale": bool, "runs": ..., "tickets": ..., "inbox": ... }

The server makes an outbound request on an admin's behalf, so the URL is built ONLY from the two settings
TEAM_STATE_REPO / TEAM_STATE_BRANCH and the three fixed paths below, never from request input, and
redirects are not followed.

Caching (Django's default cache, the same tiers as users/leaderboard.py: Redis, DatabaseCache, locmem):
a file is fetched at most once per FRESH_TTL; a failure is remembered for FAILURE_TTL so a slow GitHub is
not hit on every poll; the last good copy is kept for GOOD_TTL and served (with stale: true) while the
file cannot be read. A file that cannot be read and has no earlier copy is null. The view never answers
5xx because GitHub was slow: it always returns 200 with what it has.
"""
import json
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone as dt_timezone

from django.conf import settings
from django.core.cache import cache
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

logger = logging.getLogger(__name__)

# The three files, response key -> path on the branch. Fixed: nothing from a request reaches the URL.
FILES = {
    "runs": "runs/index.json",
    "tickets": "tickets/index.json",
    "inbox": "inbox/index.json",
}
RAW_URL = "https://raw.githubusercontent.com/{repo}/{branch}/{path}"

FRESH_TTL = 5 * 60  # a good copy is served without a fetch for this long
FAILURE_TTL = 30  # a failed fetch is not retried for this long (never the full FRESH_TTL)
GOOD_TTL = 24 * 60 * 60  # the last good copy outlives GitHub outages for this long
FETCH_TIMEOUT = 3  # seconds per file, connect + read, and a total deadline for the body
MAX_BYTES = 1024 * 1024  # a body over 1 MB is rejected

_FRESH_KEY = "admin:divisions:fresh:v1:{name}"  # {"data", "at"} for FRESH_TTL, or {"failed": True} for FAILURE_TTL
_GOOD_KEY = "admin:divisions:good:v1:{name}"  # {"data", "at"} for GOOD_TTL (the last copy that parsed)

# GitHub owner/repo and branch charsets. Settings come from env, not from a request, but a malformed value
# must still not be able to shape the URL (extra path, query, host).
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_BRANCH_RE = re.compile(r"^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$")


class _FetchError(Exception):
    """A file could not be read: network error, non-200, over MAX_BYTES, or not a JSON object/array."""


def _iso(moment):
    return moment.astimezone(dt_timezone.utc).isoformat().replace("+00:00", "Z")


def _urls():
    """{name: url} from the settings, or None when a setting is malformed."""
    repo = str(getattr(settings, "TEAM_STATE_REPO", "") or "")
    branch = str(getattr(settings, "TEAM_STATE_BRANCH", "") or "")
    if not _REPO_RE.match(repo) or not _BRANCH_RE.match(branch) or ".." in branch:
        logger.warning("admin divisions: TEAM_STATE_REPO/TEAM_STATE_BRANCH are malformed; not fetching")
        return None
    return {name: RAW_URL.format(repo=repo, branch=branch, path=path) for name, path in FILES.items()}


def _fetch_json(url):
    """GET `url` and return the parsed JSON (an object or an array). Raises _FetchError otherwise."""
    import requests  # lazy, like users/google_auth.py (guard: trivia/tests/test_startup.py)

    deadline = time.monotonic() + FETCH_TIMEOUT
    try:
        with requests.get(
            url,
            timeout=FETCH_TIMEOUT,
            stream=True,
            allow_redirects=False,
            headers={"User-Agent": "nba-minigames-admin", "Accept": "application/json"},
        ) as resp:
            if resp.status_code != 200:
                raise _FetchError(f"HTTP {resp.status_code}")
            declared = resp.headers.get("Content-Length")
            if declared and declared.isdigit() and int(declared) > MAX_BYTES:
                raise _FetchError("body too large")
            body = bytearray()
            for chunk in resp.iter_content(chunk_size=64 * 1024):
                body.extend(chunk)
                if len(body) > MAX_BYTES:
                    raise _FetchError("body too large")
                if time.monotonic() > deadline:
                    raise _FetchError("timed out")
    except requests.RequestException as exc:
        raise _FetchError(type(exc).__name__) from exc
    try:
        data = json.loads(bytes(body))
    except ValueError as exc:  # includes UnicodeDecodeError
        raise _FetchError("not valid JSON") from exc
    if not isinstance(data, (dict, list)):
        raise _FetchError("not a JSON object or array")
    return data


def _cache_get(key):
    try:
        return cache.get(key)
    except Exception as exc:  # a cache outage is a miss, never a 5xx
        logger.warning("admin divisions cache unavailable (get): %s", exc)
        return None


def _cache_set(key, value, ttl):
    try:
        cache.set(key, value, ttl)
    except Exception as exc:
        logger.warning("admin divisions cache unavailable (set): %s", exc)


def _try_fetch(name, url, fetch):
    """(data, None) or (None, reason). Runs in a worker thread, so it never touches the cache or the DB."""
    try:
        return fetch(url), None
    except _FetchError as exc:
        return None, str(exc)
    except Exception as exc:  # never let one file turn the response into a 5xx
        logger.exception("admin divisions: %s fetch failed unexpectedly", name)
        return None, type(exc).__name__


def get_divisions_state(fetch=_fetch_json):
    """The payload of GET /api/admin/divisions/. Never raises."""
    now = datetime.now(dt_timezone.utc)
    urls = _urls()
    if urls is None:
        return {"fetchedAt": _iso(now), "stale": True, **{name: None for name in FILES}}

    # name -> (data, at, ok); `ok` is False for a fallback (the last good copy, or None).
    results, goods, to_fetch = {}, {}, []
    for name in FILES:  # cache reads stay on this thread (DatabaseCache opens a connection per thread)
        fresh = _cache_get(_FRESH_KEY.format(name=name))
        if isinstance(fresh, dict) and "data" in fresh:
            results[name] = (fresh["data"], fresh["at"], True)
            continue
        good = _cache_get(_GOOD_KEY.format(name=name))
        goods[name] = good if isinstance(good, dict) and "data" in good else None
        if isinstance(fresh, dict) and fresh.get("failed"):
            results[name] = _fallback(goods[name])  # failed in the last FAILURE_TTL: no new request
        else:
            to_fetch.append(name)

    if to_fetch:
        # One after the other would be up to 3 x FETCH_TIMEOUT, too long for a serverless request.
        with ThreadPoolExecutor(max_workers=len(to_fetch)) as pool:
            fetched = dict(zip(to_fetch, pool.map(lambda n: _try_fetch(n, urls[n], fetch), to_fetch)))
        for name, (data, reason) in fetched.items():
            if reason is None:
                entry = {"data": data, "at": _iso(datetime.now(dt_timezone.utc))}
                _cache_set(_FRESH_KEY.format(name=name), entry, FRESH_TTL)
                _cache_set(_GOOD_KEY.format(name=name), entry, GOOD_TTL)
                results[name] = (data, entry["at"], True)
            else:
                logger.warning("admin divisions: %s not readable (%s)", name, reason)
                _cache_set(_FRESH_KEY.format(name=name), {"failed": True}, FAILURE_TTL)
                results[name] = _fallback(goods[name])

    stamps = [at for _, at, _ in results.values() if at]
    return {
        # When the oldest data in this response was read from GitHub (now when nothing could be read).
        "fetchedAt": min(stamps) if stamps else _iso(now),
        "stale": not all(ok for _, _, ok in results.values()),
        **{name: results[name][0] for name in FILES},
    }


def _fallback(good):
    return (good["data"], good["at"], False) if good else (None, None, False)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def admin_divisions(request):
    """The runs, tickets and inbox indexes of the automated divisions (docs/team/BOARD.md)."""
    return Response(get_divisions_state())
