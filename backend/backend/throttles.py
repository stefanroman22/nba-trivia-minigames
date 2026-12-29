"""Rate limits for the endpoints worth abusing.

Project-level rather than per-app because the policy spans both `users/` (sign-in)
and `trivia/` (score submission), and the limits only make sense read together.

All four subclass `UserRateThrottle`, which keys by account when the caller is
authenticated and by IP when it isn't — so an unauthenticated brute-force is
bounded per source, while a signed-in abuser is bounded per account no matter how
many addresses they come from.

The rates live in `settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]`, keyed by the
`scope` strings below. Counters are stored in Django's cache; see the CACHES block
in settings.py for why that must not be LocMemCache in production.
"""
import hashlib

from rest_framework.exceptions import ParseError
from rest_framework.throttling import SimpleRateThrottle, UserRateThrottle

from backend.relay_key import is_relay


class LoginRateThrottle(UserRateThrottle):
    """Sign-in attempts. Bounds password guessing, which was previously unlimited."""
    scope = "auth-login"


class SignupRateThrottle(UserRateThrottle):
    """Account creation. Bounds automated signup floods."""
    scope = "auth-signup"


class RefreshRateThrottle(UserRateThrottle):
    """Token refresh. A real client needs ~4/hour (15-minute access tokens); the
    limit leaves room for several devices and tabs while capping churn, since each
    refresh writes a blacklist row.

    A refresh request carries no access token, so the stock key was always the IP and
    every player behind one address (a school, an office, a mobile carrier's NAT) shared
    one bucket (S-02). The key is the account the refresh token belongs to, read from a
    token whose signature and expiry verify (the body's `refresh`, else the HttpOnly
    refresh cookie of /api/auth/refresh/). A token that doesn't verify can't name an
    account, so junk is still counted per IP; a forged account id fails the signature."""
    scope = "auth-refresh"

    def get_cache_key(self, request, view):
        user_id = _refresh_token_user_id(request)
        if user_id is None:
            return super().get_cache_key(request, view)
        return self.cache_format % {"scope": self.scope, "ident": f"refresh-user-{user_id}"}


def _refresh_token_user_id(request):
    """The account id in the request's refresh token when it verifies (signature + expiry), else None.
    The blacklist is not consulted: a rotated-out token still names its owner's bucket."""
    from django.conf import settings
    from rest_framework_simplejwt.settings import api_settings
    from rest_framework_simplejwt.state import token_backend

    try:
        data = request.data if isinstance(request.data, dict) else {}
        raw = data.get("refresh") or request.COOKIES.get(settings.REFRESH_COOKIE_NAME)
        if not raw or not isinstance(raw, str):
            return None
        payload = token_backend.decode(raw, verify=True)
    except Exception:
        return None
    if payload.get(api_settings.TOKEN_TYPE_CLAIM) != "refresh":
        return None
    user_id = payload.get(api_settings.USER_ID_CLAIM)
    return None if user_id is None else str(user_id)[:64]


class ScoreSubmitRateThrottle(UserRateThrottle):
    """Finished-game submissions — the points award path. A game takes minutes, so
    the limit is far above real play and exists to bound scripted score farming."""
    scope = "score-submit"


class FeedbackRateThrottle(UserRateThrottle):
    """Feedback submissions. The endpoint is unauthenticated by design (guests get
    to rate too), so without a limit it is an open write path; a person with
    something to say needs a handful, not dozens."""
    scope = "feedback-submit"


def _guest_device_ident(request):
    """The bucket name of the device a guest's daily play comes from: a hash of the id the once-per-day gate
    uses, since it is client-chosen text and a cache key must stay short and plain. None for a signed-in
    player, when no id is sent, or when none can be read (a body that is not a JSON object)."""
    from trivia.wordle_daily import resolve_device_id

    if request.user and request.user.is_authenticated:
        return None
    try:
        device_id = resolve_device_id(request)
        return hashlib.sha256(device_id.encode("utf-8")).hexdigest()[:32] if device_id else None
    except ParseError:
        # DRF reads a malformed body as empty from the second access on, so swallowing this would let
        # the view record a play for it instead of answering 400. allow_request counts it, then raises.
        raise
    except Exception:
        return None


class _GuestIpCeiling(SimpleRateThrottle):
    """Requests from one address by guests who send a device id, under the given scope's rate. Used by
    WordlePlayRateThrottle; not applied to a view on its own."""

    def __init__(self, scope):
        self.scope = scope
        super().__init__()

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class WordlePlayRateThrottle(UserRateThrottle):
    """Daily-Wordle play attempts. The real gate is the once-per-day check in
    trivia.wordle_daily; this just bounds a script hammering the endpoint to
    probe device ids or race the once-per-day insert.

    A signed-in player is keyed by account. A guest is keyed by device id, so players behind one
    address (a school, a mobile carrier) don't use up each other's allowance (C-17), or by IP when
    no id is sent or the body is malformed. The client picks its device id, so guests who send one
    also share a per-IP ceiling (`<scope>-guest-ip`). It is checked first, and a request it refuses
    never reaches the device bucket: rotating ids neither gets past it nor fills the cache with
    counters. That is why it lives in here: DRF runs every class in `throttle_classes`, even after
    a refusal."""
    scope = "wordle-play"
    _refused_by = None  # the ceiling, when it is what refused this request

    def allow_request(self, request, view):
        try:
            device = _guest_device_ident(request)
        except ParseError:
            # The body now reads as empty, so this counts against the IP: 429 once that is full, else the 400.
            if not super().allow_request(request, view):
                return False
            raise
        if device is not None:
            ceiling = _GuestIpCeiling(f"{self.scope}-guest-ip")
            if not ceiling.allow_request(request, view):
                self._refused_by = ceiling
                return False
        return super().allow_request(request, view)

    def get_cache_key(self, request, view):
        device = _guest_device_ident(request)
        if device is None:
            return super().get_cache_key(request, view)
        return self.cache_format % {"scope": self.scope, "ident": f"device-{device}"}

    def wait(self):
        return self._refused_by.wait() if self._refused_by else super().wait()


class ContextoPlayRateThrottle(WordlePlayRateThrottle):
    """Daily-Contexto play attempts: the same policy and rate as Wordle's, in a bucket of its own
    so playing one daily game never eats into the other's allowance."""
    scope = "contexto-play"


class UserSearchRateThrottle(UserRateThrottle):
    """Friend search. A real person typing a name needs a handful of requests
    a minute at most; unbounded, this is a way to scrape the user directory."""
    scope = "user-search"


class FriendActionRateThrottle(UserRateThrottle):
    """Sending a friend request or blocking someone. Genuine use is a handful
    per session; without a limit it's a spam-add / harassment vector."""
    scope = "friend-action"


class NameCheckRateThrottle(UserRateThrottle):
    """The live username check (users.views.check_name). Debounced typing needs a few per
    form; unbounded, it would be an oracle for probing the server-side word lists. The multiplayer
    relay asks for every guest from one address, so its key is exempt (it limits each guest itself)."""
    scope = "name-check"

    def get_cache_key(self, request, view):
        return None if is_relay(request) else super().get_cache_key(request, view)


class AccountDataRateThrottle(UserRateThrottle):
    """Account export and deletion: heavy or irreversible, and never needed more than a few times."""
    scope = "account-data"


class GuessLogRateThrottle(UserRateThrottle):
    """Anonymous answer logging for question statistics. A game sends one batch, so the limit is far above
    real play and only stops someone flooding the table or poisoning the statistics."""
    scope = "guess-log"


class SeenRateThrottle(UserRateThrottle):
    """Recording which questions a signed-in player has been shown. A game sends one batch at the end,
    so the limit is far above real play and only bounds someone filling the table."""
    scope = "seen"


class ActivityRateThrottle(UserRateThrottle):
    """Time-on-site reports (users.activity). A tab reports every 5 minutes and when it is hidden,
    so even several open devices stay far below this; it only bounds a script filling the table."""
    scope = "activity"


class ReportRateThrottle(UserRateThrottle):
    """"Report a problem" on a question. Open to guests, so without a limit it is an open write path;
    a player with a real problem reports a few, not dozens."""
    scope = "report"


class LeaderboardRateThrottle(UserRateThrottle):
    """The leaderboard list (users.views.get_users), which every landing-page visit reads, guests
    included. Far above the client's own refresh (on open, then every 5 minutes) and generous for
    many players behind one address; it only bounds a script hammering the board's queries."""
    scope = "leaderboard"

    def allow_request(self, request, view):
        # Unlike the other throttles this one fails open: the board is the public landing-page read and
        # users/leaderboard.py already falls back to Postgres when the cache is down, so a counter
        # read/write error must not turn it into a 500.
        try:
            return super().allow_request(request, view)
        except Exception:
            return True


class UsernameChangeRateThrottle(UserRateThrottle):
    """Username changes on update-profile (S-15). Each one runs the moderation word check and
    rewrites the leaderboard entry; a person renames a few times, not dozens. Only a request that
    asks for a different name counts: photo uploads and no-op saves on the same view are not
    throttled here."""
    scope = "username-change"

    def allow_request(self, request, view):
        if not _is_username_change(request):
            return True
        return super().allow_request(request, view)


def _is_username_change(request):
    if not (request.content_type or "").startswith("application/json"):
        return False
    try:
        data = request.data
    except Exception:
        return False
    username = data.get("username") if isinstance(data, dict) else None
    return bool(username) and username != getattr(request.user, "username", None)


class PhotoUploadRateThrottle(UserRateThrottle):
    """Profile photo uploads on update-profile. Each one calls the moderation service; a person changes
    a photo a few times, not dozens. Only a multipart request counts: a username change on the same
    view does not."""
    scope = "photo-upload"

    def allow_request(self, request, view):
        if not _is_photo_upload(request):
            return True
        return super().allow_request(request, view)


def _is_photo_upload(request):
    return (request.content_type or "").startswith("multipart/form-data")


class WhoWouldWinGuestVoteRateThrottle(UserRateThrottle):
    """Guest Who Would Win votes through log-guesses (B-08). The split decides whether other players
    score 10 or 5, and a guest row carries no identifier to deduplicate on, so guest votes are
    bounded per IP far below the shared guess-log rate. The renderer posts one vote per matchup
    (10 a session), so this is a few sessions an hour per address; signed-in votes are deduplicated
    per account and question in trivia.views.log_guesses instead and are not counted here."""
    scope = "who-would-win-guest-vote"

    def allow_request(self, request, view):
        if getattr(request.user, "is_authenticated", False):
            return True
        try:
            data = request.data
        except Exception:
            return True
        if not isinstance(data, dict) or str(data.get("game", ""))[:40] != "who-would-win":
            return True
        return super().allow_request(request, view)
