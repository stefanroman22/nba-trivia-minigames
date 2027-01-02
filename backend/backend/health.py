"""GET /api/health/ — the pre-warm target (src/utils/session.ts prewarmBackend).

No DB, no auth, no throttle: it exists so a guest's first real request (guess log, login,
leaderboard) finds an already-warm serverless function. Guarded by trivia/tests/test_startup.py."""
import time

from django.http import JsonResponse
from django.views.decorators.http import require_GET


@require_GET
def health_view(request):
    resp = JsonResponse({"ok": True})
    resp["Cache-Control"] = "no-store"
    return resp


GOOGLE_CHECK_TTL = 60  # seconds: however often this is called, one instance asks Google once a minute
_google_check = None  # (checked at, problem or None)


@require_GET
def google_health_view(request):
    """GET /api/health/google/ — 200 when Google accepts our sign-in client, 503 when it does not.
    Called by the uptime monitor (docs/DEPLOYMENT.md, Alerts)."""
    global _google_check
    from users.google_auth import google_login_problem

    now = time.monotonic()
    if _google_check is None or now - _google_check[0] > GOOGLE_CHECK_TTL:
        _google_check = (now, google_login_problem())
    problem = _google_check[1]
    resp = JsonResponse({"ok": problem is None, "problem": problem}, status=503 if problem else 200)
    resp["Cache-Control"] = "no-store"
    return resp
