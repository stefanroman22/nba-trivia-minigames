"""Leaderboard service.

Uses a Redis sorted set (ZSET) when REDIS_URL is set — O(log N) rank/top-N at any
scale — and falls back to the original Postgres queries otherwise, so behavior is
unchanged with no Redis configured. The `redis` package is imported lazily, so local
and CI (no REDIS_URL) need not install it.

Entries are keyed by the player's permanent PUBLIC ID (usernames are display
names and may repeat), so renames never touch the board and two players with
the same name can't collide.

Banned accounts (users.strikes) are hidden, not deleted: every Postgres path filters them out,
`remove()` drops them from the ZSET at ban time and `record_score` never re-adds them; an unban
re-records the score, so the row comes back with its points.

Admin accounts (`is_staff`) have no place on the global board, the weekly board or the ladder (owner,
2027-01-01): they test the live app, and every player below them moves up. Their points, rank title and
profile work as usual, and they stay on the friends board.

Two reads every landing-page visit makes are cached for BOARD_CACHE_TTL in Django's cache (the
settings.py tiers, as users/friends_cache.py; a cache failure is a miss): the guest global board
(`guest_top`) and this week's board (`weekly_board`, whose per-player total stays live). Rows may
lag a finished game by up to that TTL; `remove()` drops both at ban time and `restore()` at unban.
"""
import datetime
import logging
import os
import time

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import transaction

from users.counted import COUNTED_USERS

User = get_user_model()
logger = logging.getLogger(__name__)

ZKEY = "leaderboard"
_client = None
DRIFT_WARNING_INTERVAL = 60  # seconds between two "out of sync" warnings
_last_drift_warning = float("-inf")


def _ranked():
    """Every account that has a place on the global and weekly boards: every account except banned ones,
    which are hidden (users.strikes), and admin ones (see the module docstring). Age plays no part (no age rules at all since the owner decision of 2026-10-11,
    users.consent)."""
    return User.objects.filter(COUNTED_USERS, banned_at__isnull=True)


# Seconds a cached board may lag (S-08). Keys are versioned like users:friends-overview:v1, apart from
# DRF's throttle_<scope>_<ident> counters in the same cache.
BOARD_CACHE_TTL = 60
GUEST_TOP_KEY = "users:leaderboard-guest-top:v2:{n}"
WEEKLY_KEY = "users:leaderboard-weekly:v2:{week}"
GUEST_TOP_N = 100


def _cache_get(key):
    try:
        return cache.get(key)
    except Exception as exc:
        logger.warning("leaderboard cache unavailable (%s): %s", "get", exc)
        return None


def _cache_set(key, value):
    try:
        cache.set(key, value, BOARD_CACHE_TTL)
    except Exception as exc:
        logger.warning("leaderboard cache unavailable (%s): %s", "set", exc)


def _drop_cached_boards():
    """Forget the cached guest board and this week's board (a ban must hide the player at once)."""
    from trivia.wordle_daily import cet_today

    try:
        cache.delete_many([GUEST_TOP_KEY.format(n=GUEST_TOP_N), WEEKLY_KEY.format(week=_week_label(cet_today()))])
    except Exception as exc:
        logger.warning("leaderboard cache unavailable (%s): %s", "delete", exc)


def _week_label(today):
    """The Monday (Paris) of `today`'s week, which names that week's cached board."""
    return (today - datetime.timedelta(days=today.weekday())).isoformat()


def _redis():
    """Return a redis client if REDIS_URL is set, else None (Postgres fallback)."""
    global _client
    url = os.environ.get("REDIS_URL")
    if not url:
        return None
    if _client is None:
        import redis  # lazy: only needed when REDIS_URL is configured

        _client = redis.from_url(url, decode_responses=True)
    return _client


def _warn_drift(detail):
    """Log that the ZSET has drifted and Postgres is answering, at most once a minute per process (the
    fallback is silent to players, so this is how it shows up)."""
    global _last_drift_warning
    now = time.monotonic()
    if now - _last_drift_warning >= DRIFT_WARNING_INTERVAL:
        _last_drift_warning = now
        logger.warning("leaderboard ZSET out of sync (%s); answering from Postgres until sync_leaderboard runs", detail)


def _in_sync(r):
    """True when the ZSET holds as many members as there are ranked accounts. A ZSET that is
    missing players (never synced, or written while they were hidden) or still holds hidden or
    deleted ones has drifted: the callers then answer from Postgres, which is always right, until
    `sync_leaderboard` rebuilds it."""
    members, ranked = r.zcard(ZKEY), _ranked().count()
    if members != ranked:
        _warn_drift(f"{members} members for {ranked} ranked accounts")
        return False
    return True


def _row(public_id, username, rank, points, photo_version):
    """One board row. `photo_version` (0 = no photo) lets the client build the cacheable photo URL
    /api/users/<id>/photo/?v=<version> (users.photos); the photo bytes never travel in a board."""
    return {"id": public_id, "username": username, "rank": rank, "points": points, "photo_version": photo_version}


def _is_ranked(user):
    """`_ranked()` for one account already in hand."""
    return not getattr(user, "banned_at", None) and not user.is_staff


def _postgres_top(n):
    rows = _ranked().order_by("-points")[:n].values("public_id", "username", "points", "rank", "profile_photo_version")
    return [_row(u["public_id"], u["username"], u["rank"], u["points"], u["profile_photo_version"]) for u in rows]


def top(n=100):
    """Top `n` rows as [{"id", "username", "rank", "points"}], highest first."""
    r = _redis()
    if r is None or not _in_sync(r):
        return _postgres_top(n)
    entries = r.zrevrange(ZKEY, 0, n - 1, withscores=True)
    ids = [m for m, _ in entries]
    # One query resolves the display names for the whole page.
    info = {
        pid: (name, rank, photo)
        for pid, name, rank, photo in _ranked().filter(public_id__in=ids).values_list("public_id", "username", "rank", "profile_photo_version")
    }
    if len(info) < len(ids):
        # A member that is not on the board (hidden or deleted since it was added) means the ZSET has
        # drifted even though its size matches, so a real player is missing from it: Postgres answers.
        _warn_drift(f"{len(ids) - len(info)} of the top {len(ids)} members are not on the board")
        return _postgres_top(n)
    return [_row(m, info[m][0], info[m][1], int(s), info[m][2]) for m, s in entries]


def rank_of(user):
    """1-based rank of `user` (number of players with strictly more points, + 1), or None for an
    account that is not on the board."""
    if not _is_ranked(user):
        return None
    r = _redis()
    if r is None or not _in_sync(r):
        return _ranked().filter(points__gt=user.points).count() + 1
    score = r.zscore(ZKEY, user.public_id)
    if score is None:
        # Not in the ZSET yet (e.g. before the first sync) — fall back to a count.
        return _ranked().filter(points__gt=user.points).count() + 1
    # Members with strictly more points, + 1: tied players share a rank (zrevrank would split them).
    return r.zcount(ZKEY, f"({score}", "+inf") + 1


def total():
    """Total number of ranked players, from Postgres: the ZSET can hold members that are no
    longer on the board, or miss some that are (see `_in_sync`)."""
    return _ranked().count()


def record_score(user):
    """Upsert a user's score into the ZSET (no-op without Redis). An account without a place on the board
    is taken out instead, so a member left from before it became an admin does not keep the ZSET drifted."""
    r = _redis()
    if r is None:
        return
    if not _is_ranked(user):
        r.zrem(ZKEY, user.public_id)
        return
    r.zadd(ZKEY, {user.public_id: user.points})


def remove(user):
    """Drop a user from the ZSET (no-op without Redis) and from the cached boards. Called when an account is
    banned, deleted or made an admin."""
    _drop_cached_boards()
    r = _redis()
    if r is None:
        return
    r.zrem(ZKEY, user.public_id)


def restore(user):
    """Put an unbanned account, or one that is no longer an admin, back: re-record its score in the ZSET and drop the cached boards, so the
    weekly and guest boards show it at once. The drop waits for the caller's commit: a board read before
    it would cache the player as still banned for another BOARD_CACHE_TTL. It is registered first, so a
    Redis failure in record_score cannot skip it (outside a transaction it runs right here)."""
    transaction.on_commit(_drop_cached_boards)
    record_score(user)


def friends_board(user):
    """Rows for `user` + their friends, highest first, as (board, rank, count).

    Always Postgres-backed, bypassing Redis entirely: friend groups are small,
    so the ZSET's O(log N)-at-scale advantage doesn't apply, and computing the
    rank within an already-small sorted list is just its index — no need for
    a scoped ZSET primitive, and it stays correct for accounts that predate
    Redis being wired in.
    """
    from django.db.models import Q

    from users.models import Friendship

    pairs = Friendship.objects.filter(Q(user_low=user) | Q(user_high=user)).values_list(
        "user_low_id", "user_high_id"
    )
    friend_ids = {hi if lo == user.pk else lo for lo, hi in pairs}
    ids = list(friend_ids) + [user.pk]

    # Banned accounts are hidden, as on every board. Admin accounts stay: friends chose each other.
    rows = list(
        User.objects.filter(banned_at__isnull=True, pk__in=ids)
        .order_by("-points")
        .values("pk", "public_id", "username", "points", "rank", "profile_photo_version")
    )
    board = [_row(r["public_id"], r["username"], r["rank"], r["points"], r["profile_photo_version"]) for r in rows]
    my_rank = next((i + 1 for i, r in enumerate(rows) if r["pk"] == user.pk), len(board))
    return board, my_rank, len(board)


def guest_top():
    """(top GUEST_TOP_N rows, total) for a visitor who is not signed in, cached BOARD_CACHE_TTL: the landing
    page reads it on every visit. Signed-in players get `top()` live, next to their live rank."""
    key = GUEST_TOP_KEY.format(n=GUEST_TOP_N)
    cached = _cache_get(key)
    if cached is not None:
        return cached["rows"], cached["total"]
    rows, count = top(GUEST_TOP_N), total()
    _cache_set(key, {"rows": rows, "total": count})
    return rows, count


def _weekly_snapshot(today):
    """This week's board rows (top 100) and every public account's weekly total (highest first), cached
    BOARD_CACHE_TTL per week: the GROUP BY over the week's sessions runs at most once a minute."""
    from django.db.models import Sum

    from trivia.awarding import week_start_utc
    from trivia.models import GameSession

    key = WEEKLY_KEY.format(week=_week_label(today))
    cached = _cache_get(key)
    if cached is not None:
        return cached
    rows = list(
        GameSession.objects.filter(user__in=_ranked(), finished_at__gte=week_start_utc(today), awarded__gt=0)
        .values("user__public_id", "user__username", "user__rank", "user__profile_photo_version")
        .annotate(points=Sum("awarded"))
        .order_by("-points", "user__public_id")
    )
    snapshot = {
        "board": [
            _row(r["user__public_id"], r["user__username"], r["user__rank"], r["points"], r["user__profile_photo_version"])
            for r in rows[:100]
        ],
        "totals": [r["points"] for r in rows],
    }
    _cache_set(key, snapshot)
    return snapshot


def weekly_board(user=None):
    """This week's board (Monday 00:00 Paris to now) as (rows, my_rank, count, my_points): each public
    account's summed GameSession.awarded. Postgres only — the window is small and resets weekly, so the
    ZSET's advantage doesn't apply. The rows and the count come from a snapshot cached BOARD_CACHE_TTL;
    the signed-in player's own total is read live (one indexed query) and ranked against it. `my_rank`
    is None and `my_points` 0 for a guest, an admin or a player with nothing this week."""
    from django.db.models import Sum

    from trivia.awarding import week_start_utc
    from trivia.models import GameSession
    from trivia.wordle_daily import cet_today

    today = cet_today()
    snapshot = _weekly_snapshot(today)
    my_rank = None
    mine = 0
    if user is not None and _is_ranked(user):
        mine = GameSession.objects.filter(
            user=user, finished_at__gte=week_start_utc(today), awarded__gt=0
        ).aggregate(total=Sum("awarded"))["total"] or 0
        if mine:
            my_rank = sum(1 for points in snapshot["totals"] if points > mine) + 1
    return snapshot["board"], my_rank, len(snapshot["totals"]), mine
