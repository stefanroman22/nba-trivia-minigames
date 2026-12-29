"""Upgrade check: test data for the job's own Postgres, run inside one version's `manage.py shell` (scripts/upgrade-check/run.mjs).

UPG_OP=seed     Player and Team rows (the relay deals online Wordle from Player) and the accounts in UPG_USERS (JSON
                [{username, email}], password UPG_PASSWORD).  -> {"players": n, "ids": {username: public_id}}
UPG_OP=expired  An access token for UPG_USERS[0] that expired 60 s ago, minted the way login does.  -> {"access": "..."}

The rows and accounts are made by the checkers' own helpers (prepare_sqlite.seed_*, mint_tokens.account), loaded from
scripts/check-core/lib. Only their sqlite guard is replaced: here the database must be a Postgres on this machine.
Prints one line `UPGRADE_JSON:<json>`.
"""
import importlib.util
import json
import os
import time
from pathlib import Path

from django.conf import settings

CORE = Path(os.environ["UPG_CHECK_CORE"])


def load(name):
    spec = importlib.util.spec_from_file_location(name, CORE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


db = settings.DATABASES["default"]
if not db["ENGINE"].endswith("postgresql") or db["HOST"] not in ("localhost", "127.0.0.1"):
    raise SystemExit(f"upgrade check: refusing to run against {db['ENGINE']} on {db['HOST']!r} - a local Postgres only")

mint = load("mint_tokens")
mint.EMAIL_DOMAIN = "@upgrade-check.invalid"
users, password = json.loads(os.environ["UPG_USERS"]), os.environ["UPG_PASSWORD"]

if os.environ["UPG_OP"] == "seed":
    rows = load("prepare_sqlite")
    rows.seed_teams()
    out = {"players": rows.seed_players(), "ids": {u["username"]: mint.account(u, password)[0].public_id for u in users}}
else:
    user, _ = mint.account(users[0], password)
    access = mint.issue_session_tokens(user).access_token
    access["exp"] = int(time.time()) - 60
    out = {"access": str(access)}
print("UPGRADE_JSON:" + json.dumps(out), flush=True)
