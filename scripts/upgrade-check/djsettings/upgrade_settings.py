"""Settings of the upgrade check's API processes: the app's own settings, minus the TLS requirement that settings.py
puts on every Postgres URL (the job's throwaway Postgres has no TLS). Nothing else differs from the version under test."""
from backend.settings import *  # noqa: F401,F403
from backend.settings import DATABASES

DATABASES["default"].get("OPTIONS", {}).pop("sslmode", None)
