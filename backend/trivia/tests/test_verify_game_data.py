"""backend/scripts/verify_game_data.py against a local server that is not ready yet."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from django.test import SimpleTestCase

from trivia.tests.flaky_server import flaky_server

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "verify_game_data.py"
NEW = "/shared/question-names.0123456789ab.json"


def _manifest(version):
    return json.dumps({"schema": 3, "version": version}).encode()


class VerifyGameDataTests(SimpleTestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.files = {"/manifest.json": _manifest("2026-12-22.1"), NEW: b"[1]"}
        self.report = {"version": "2026-12-22.1",
                       "manifest_sha256": hashlib.sha256(self.files["/manifest.json"]).hexdigest(),
                       "changed_files": [{"path": NEW[1:], "sha256": hashlib.sha256(b"[1]").hexdigest()}]}

    def _verify(self, script, retry_for="20"):
        path = os.path.join(self._tmp.name, "report.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.report, f)
        with flaky_server(self.files, script) as server:
            run = subprocess.run([sys.executable, str(SCRIPT), "--base", server.base, "--report", path,
                                  "--retry-for", retry_for, "--delay", "0.05"],
                                 capture_output=True, text=True, timeout=60,
                                 env={**os.environ, "NO_PROXY": "*", "no_proxy": "*"})
            return run, server.hits

    def test_404_twice_then_200_passes(self):
        run, hits = self._verify({NEW: [404, 404, 200]})
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(hits[NEW], 3)
        self.assertIn("verified version 2026-12-22.1", run.stdout)

    def test_always_404_fails_after_the_limit(self):
        run, hits = self._verify({NEW: [404]}, retry_for="0.5")
        self.assertEqual(run.returncode, 1)
        self.assertGreater(hits[NEW], 2)
        self.assertIn(f"{NEW[1:]}: fetch failed: HTTP Error 404", run.stdout)

    def test_a_dropped_connection_a_408_a_429_a_5xx_and_a_short_body_are_retried(self):
        run, hits = self._verify({"/manifest.json": ["drop", 503, 404, "short", 200],
                                  NEW: ["drop", 500, 408, 429, "short", 200]})
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual((hits["/manifest.json"], hits[NEW]), (5, 6))

    def test_an_old_manifest_version_is_waited_for_within_the_limit(self):
        self.report["version"] = "2026-12-22.2"
        run, hits = self._verify({}, retry_for="0.5")
        self.assertEqual(run.returncode, 1)
        self.assertGreater(hits["/manifest.json"], 2)
        self.assertEqual(hits[NEW], 0)
        self.assertIn("is not version 2026-12-22.2", run.stdout)

    def test_wrong_bytes_and_a_403_fail_at_once(self):
        self.files[NEW] = b"[2]"
        run, hits = self._verify({})
        self.assertEqual((run.returncode, hits[NEW]), (1, 1))
        self.assertIn("sha256", run.stdout)
        run, hits = self._verify({NEW: [403]})
        self.assertEqual((run.returncode, hits[NEW]), (1, 1))
