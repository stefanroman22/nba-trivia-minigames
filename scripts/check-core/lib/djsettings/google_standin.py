"""A stand-in for Google's answers in the check stack, so `POST /api/login/google/` runs end to end without Google.

check_settings.py (the check stack's settings module, never part of the deployed `backend/` directory) calls
install(). It replaces only the network: `requests.adapters.HTTPAdapter.send` answers exactly two URLs in this process
and passes every other request on. users.google_auth.verify_google_code runs unmodified, so the signature, expiry and
audience of the id_token are really verified:
    GET  https://www.googleapis.com/oauth2/v1/certs   {kid: certificate} of a key generated in this process
    POST https://oauth2.googleapis.com/token          never forwarded; the code says what Google "answers":
         sq-standin.<base64url JSON {sub, email, name, case}>   (check-core/lib/google-standin.mjs builds it)
             ok              200 {id_token}, a valid one for {sub, email, name}
             expired         an id_token that expired an hour ago
             wrong_audience  an id_token issued to another client id
             wrong_key       an id_token signed by another key under the same key id
             down            no answer: requests.exceptions.ConnectTimeout
         anything else, or a request that is not the app's own token exchange → 400 {"error": "invalid_grant"}, like Google

It vouches only for @uicheck.test addresses, CLIENT_ID / CLIENT_SECRET are overwritten with dummies (a real pair in
backend/.env is never used or sent), the signing keys live in this process's memory, and install() refuses to run
on anything but a local sqlite stack.
"""
import base64
import json
import os
import threading
import time
from urllib.parse import parse_qs

from django.core.exceptions import ImproperlyConfigured

CERTS_URL = "https://www.googleapis.com/oauth2/v1/certs"
TOKEN_URL = "https://oauth2.googleapis.com/token"
CLIENT_ID = "sq-standin-client.apps.googleusercontent.com"
CLIENT_SECRET = "sq-standin-dummy-secret"
CODE_PREFIX = "sq-standin."
EMAIL_DOMAIN = "@uicheck.test"
KEY_ID = "sq-standin-key"
CASES = ("ok", "expired", "wrong_audience", "wrong_key", "down")

_lock = threading.Lock()
_keys = {}


def _refuse_outside_a_local_stack(databases):
    engine = databases["default"]["ENGINE"]
    reasons = [
        (bool(os.environ.get("DATABASE_URL")), "DATABASE_URL is set"),
        (not engine.endswith("sqlite3"), f"the database is {engine}"),
        (bool(os.environ.get("VERCEL")), "VERCEL is set"),
        (os.environ.get("VERCEL_ENV") in ("production", "preview"), "VERCEL_ENV names a deployment"),
        (bool(os.environ.get("RENDER_EXTERNAL_HOSTNAME")), "RENDER_EXTERNAL_HOSTNAME is set"),
    ]
    for refused, why in reasons:
        if refused:
            raise ImproperlyConfigured(f"google_standin: local check stack (sqlite) only, and {why}")


def _signing_keys():
    """{"right", "wrong", "cert"}: two RSA keys and the certificate of the first. Made on first use: the check stack
    also starts short `manage.py shell` processes that never sign anybody in."""
    with _lock:
        if not _keys:
            from datetime import datetime, timedelta, timezone

            from cryptography import x509
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import rsa
            from cryptography.x509.oid import NameOID

            right, wrong = (rsa.generate_private_key(public_exponent=65537, key_size=2048) for _ in range(2))
            name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "sq-standin")])
            now = datetime.now(timezone.utc)
            cert = (
                x509.CertificateBuilder()
                .subject_name(name).issuer_name(name)
                .public_key(right.public_key())
                .serial_number(x509.random_serial_number())
                .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=30))
                .sign(right, hashes.SHA256())
            )
            _keys.update(right=right, wrong=wrong, cert=cert.public_bytes(serialization.Encoding.PEM).decode())
        return _keys


def _identity(code):
    """The {sub, email, name, case} of a stand-in code, or None for any other code."""
    if not code.startswith(CODE_PREFIX):
        return None
    raw = code[len(CODE_PREFIX):]
    try:
        who = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    except ValueError:
        return None
    if not isinstance(who, dict) or who.get("case") not in CASES:
        return None
    if not who.get("sub") or not str(who.get("email") or "").lower().endswith(EMAIL_DOMAIN):
        return None
    return who


def _id_token(who):
    import jwt

    case, now, keys = who["case"], int(time.time()), _signing_keys()
    issued = now - 7200 if case == "expired" else now
    claims = {
        "iss": "https://accounts.google.com",
        "aud": "another-client.apps.googleusercontent.com" if case == "wrong_audience" else CLIENT_ID,
        "sub": str(who["sub"]),
        "email": who["email"],
        "email_verified": True,
        "name": who.get("name") or "",
        "iat": issued,
        "exp": issued + 3600,
    }
    return jwt.encode(claims, keys["wrong" if case == "wrong_key" else "right"], algorithm="RS256", headers={"kid": KEY_ID})


def _token_answer(request):
    """(status, body) of the token endpoint; raises ConnectTimeout for the `down` case."""
    from requests.exceptions import ConnectTimeout

    body = request.body or ""
    form = {k: v[0] for k, v in parse_qs(body.decode() if isinstance(body, bytes) else body).items()}
    exchange = {
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "redirect_uri": "postmessage",
        "grant_type": "authorization_code",
    }
    who = _identity(form.get("code", ""))
    if request.method != "POST" or who is None or any(form.get(k) != v for k, v in exchange.items()):
        return 400, {"error": "invalid_grant", "error_description": "not a stand-in code or not the app's exchange"}
    if who["case"] == "down":
        raise ConnectTimeout("stand-in: Google did not answer", request=request)
    return 200, {"id_token": _id_token(who)}


def _response(request, status, body):
    from requests import Response

    res = Response()
    res.status_code = status
    res.headers["Content-Type"] = "application/json"
    res.encoding = "utf-8"
    res.url = request.url
    res.request = request
    res._content = json.dumps(body).encode()
    return res


def install(databases):
    """Answer Google's two URLs in this process. Raises ImproperlyConfigured outside a local sqlite stack."""
    _refuse_outside_a_local_stack(databases)
    from requests.adapters import HTTPAdapter

    os.environ["CLIENT_ID"] = CLIENT_ID
    os.environ["CLIENT_SECRET"] = CLIENT_SECRET
    real_send = HTTPAdapter.send

    def send(self, request, *args, **kwargs):
        if request.url == TOKEN_URL:
            return _response(request, *_token_answer(request))
        if request.url == CERTS_URL:
            return _response(request, 200, {KEY_ID: _signing_keys()["cert"]})
        return real_send(self, request, *args, **kwargs)

    HTTPAdapter.send = send
