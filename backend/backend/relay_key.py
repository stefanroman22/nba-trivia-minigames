"""Is this request from the multiplayer relay (multiplayer_server/)? Server to server only: the shared
secret in X-Relay-Key is the only credential, and browsers never have it."""
import hmac

from django.conf import settings


def is_relay(request):
    secret = settings.MULTIPLAYER_SHARED_SECRET
    given = request.headers.get("X-Relay-Key", "")
    return bool(secret) and hmac.compare_digest(given.encode(), secret.encode())
