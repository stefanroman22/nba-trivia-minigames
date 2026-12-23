"""The two hidden test players of the live match check (MP-LIVE-01, .github/workflows/live-match.yml)."""
import json
import os
import secrets
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from users.consent import CONSENT_FIELDS, EMAIL_SIGNUP_SOURCE, stamp_consent
from users.models import TEST_ACCOUNT_DOMAIN
from users.tokens import revoke_sessions

User = get_user_model()

ACCOUNTS = (
    ("A", f"live-check-a@{TEST_ACCOUNT_DOMAIN}", "LiveCheckA"),
    ("B", f"live-check-b@{TEST_ACCOUNT_DOMAIN}", "LiveCheckB"),
)


class Command(BaseCommand):
    help = (
        "open: create the live match check's two test players if missing, give both a new random password and "
        "write them to --out (mode 0600). lock: make both passwords unusable and end their sessions. Refuses to "
        "touch an account that is not marked is_test."
    )

    def add_arguments(self, parser):
        parser.add_argument("action", choices=("open", "lock"))
        parser.add_argument("--out", help="open: the JSON file the browser step reads the logins from")

    def handle(self, *args, **options):
        if options["action"] == "lock":
            self._lock()
            return
        if not options["out"]:
            raise CommandError("open needs --out <file>")
        self._open(Path(options["out"]))

    def _open(self, out):
        logins = []
        with transaction.atomic():
            found = {email: User.objects.select_for_update().filter(email__iexact=email).first() for _, email, _ in ACCOUNTS}
            for user in found.values():
                if user is not None and not user.is_test:
                    # Checked for both before the first write: a real player's account is never touched.
                    raise CommandError(f"#{user.public_id} uses a test player's email but is not a test account; nothing changed")
            for label, email, username in ACCOUNTS:
                user = found[email] or User(email=email, is_test=True)
                password = secrets.token_urlsafe(32)
                user.username = username
                user.is_staff = user.is_superuser = False
                user.set_password(password)
                # The Terms version of today, as a sign-up writes it, so no re-consent step can stop the check.
                stamp_consent(user, EMAIL_SIGNUP_SOURCE)
                fields = ["username", "is_staff", "is_superuser", "password", *CONSENT_FIELDS]
                user.save(update_fields=fields if user.pk else None)
                logins.append({"label": label, "email": email, "username": username, "public_id": user.public_id, "password": password})
        # GitHub Actions hides these values in every later log line, so they come before anything else is printed.
        for login in logins:
            self.stdout.write(f"::add-mask::{login['password']}")
            self.stdout.write(f"::add-mask::{login['email']}")
        out.unlink(missing_ok=True)
        with os.fdopen(os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as fh:
            json.dump(logins, fh)
        self.stdout.write(f"opened {len(logins)} test accounts")

    def _lock(self):
        locked = 0
        for _, email, _ in ACCOUNTS:
            user = User.objects.filter(email__iexact=email, is_test=True).first()
            if user is None:
                continue
            user.set_unusable_password()
            user.save(update_fields=["password"])
            revoke_sessions(user)
            locked += 1
        self.stdout.write(f"locked {locked} test accounts")
