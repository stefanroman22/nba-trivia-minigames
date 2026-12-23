"""Verify a game-data publish is live: manifest version + SHA-256 of every changed file.

Used by .github/workflows/publish-game-data.yml after the upload step. Reads the
report written by ``manage.py publish_game_data_v3`` and compares it with what
the data host actually serves. A deploy takes a moment to reach every edge, so the
old manifest version, a 404 on a new file, a 408, a 429, a 5xx and a dropped connection are retried
for up to --retry-for seconds (once for the manifest, once for all files together);
wrong bytes are not. Exits 1 on any mismatch. Standard library only.

    python backend/scripts/verify_game_data.py --base https://data.example.com \
        --report build/game-data-report.json
"""

import argparse
import hashlib
import http.client
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor


class NotReady(Exception):
    """The answer is not the published one yet; worth another try."""


def fetch(url, timeout=30):
    req = urllib.request.Request(url, headers={
        "User-Agent": "nba-minigames-publish-verify", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def retry(attempt, deadline, delay, log=None):
    """attempt() until it returns, for as long as its failure can pass and ``deadline``
    (time.monotonic) is ahead; then its last error is raised."""
    while True:
        try:
            return attempt()
        except urllib.error.HTTPError as e:
            if e.code not in (404, 408, 429) and e.code < 500:
                raise
            error = e
        except (OSError, http.client.HTTPException, NotReady) as e:  # URLError and timeouts are OSErrors
            error = e
        left = deadline - time.monotonic()
        if left <= 0:
            raise error
        if log:
            log(f"not live yet: {error}")
        time.sleep(min(delay, left))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base", required=True, help="Public base URL of the data host")
    parser.add_argument("--report", required=True, help="game-data-report.json from the publisher")
    parser.add_argument("--retry-for", type=float, default=120.0,
                        help="Seconds to keep retrying the manifest, then the changed files (default 120)")
    parser.add_argument("--delay", type=float, default=5.0, help="Seconds between two tries (default 5)")
    args = parser.parse_args()

    base = args.base.rstrip("/")
    with open(args.report, encoding="utf-8") as f:
        report = json.load(f)
    expected = report["version"]

    def live_manifest():
        raw = fetch(f"{base}/manifest.json?verify={int(time.time())}")
        try:
            version = json.loads(raw).get("version")
        except (ValueError, AttributeError) as e:
            raise NotReady(f"manifest is not a JSON object: {e}") from e
        if version != expected:
            raise NotReady(f"live version {version!r}, want {expected!r}")
        return raw

    try:
        raw = retry(live_manifest, time.monotonic() + args.retry_for, args.delay, log=print)
    except (OSError, http.client.HTTPException, NotReady) as e:
        print(f"::error::live manifest at {base} is not version {expected}: {e}")
        return 1
    if report.get("manifest_sha256") and hashlib.sha256(raw).hexdigest() != report["manifest_sha256"]:
        print("::error::live manifest bytes differ from the built manifest")
        return 1

    files_deadline = time.monotonic() + args.retry_for

    def check(item):
        url = f"{base}/{item['path']}"
        try:
            got = hashlib.sha256(retry(lambda: fetch(url), files_deadline, args.delay)).hexdigest()
        except (OSError, http.client.HTTPException) as e:
            return f"::error::{item['path']}: fetch failed: {e}"
        if got != item["sha256"]:
            return f"::error::{item['path']}: sha256 {got} != {item['sha256']}"
        return None

    # A first question publish changes ~800 small files: check them in parallel.
    with ThreadPoolExecutor(16) as pool:
        errors = [e for e in pool.map(check, report.get("changed_files", [])) if e]
    for e in errors:
        print(e)
    failures = len(errors)
    if failures:
        print(f"::error::{failures} changed file(s) failed verification")
        return 1
    print(f"verified version {expected}: manifest + {len(report.get('changed_files', []))} changed file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
