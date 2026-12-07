import json
from unittest import mock

import requests
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from trivia import admin_divisions

User = get_user_model()

URL = "/api/admin/divisions/"
BASE = "https://raw.githubusercontent.com/stefanroman22/nba-trivia-minigames/team-state/"
RUNS = {"updatedAt": "2026-12-07T02:00:00Z", "divisions": {"team": [{"id": "team-20261207T0200Z"}]}}
TICKETS = [{"id": "t-20261207-x", "status": "To Do"}]
INBOX = [{"id": "i-20261207-y", "state": "open"}]
BODIES = {BASE + "runs/index.json": RUNS, BASE + "tickets/index.json": TICKETS, BASE + "inbox/index.json": INBOX}


class FakeResponse:
    """What requests.get returns as a context manager, for a streamed body."""

    def __init__(self, body=b"{}", status=200, headers=None):
        self.status_code = status
        self.headers = headers or {}
        self._body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def iter_content(self, chunk_size=1):
        for i in range(0, len(self._body), chunk_size):
            yield self._body[i : i + chunk_size]


def ok(url, **kwargs):
    return FakeResponse(json.dumps(BODIES[url]).encode())


class AdminDivisionsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_user(username="admin", email="admin@test.dev", password="x", is_staff=True)
        cls.player = User.objects.create_user(username="player", email="player@test.dev", password="x")

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.api = APIClient()
        self.api.force_authenticate(self.admin)

    def get(self, side_effect):
        with mock.patch("requests.get", side_effect=side_effect) as get:
            res = self.api.get(URL)
        return res, get

    def test_anonymous_and_non_admin_are_refused(self):
        with mock.patch("requests.get") as get:
            anon = APIClient().get(URL)
            self.assertIn(anon.status_code, (401, 403))
            self.api.force_authenticate(self.player)
            self.assertEqual(self.api.get(URL).status_code, 403)
        get.assert_not_called()  # a refused caller never makes this server fetch anything

    def test_happy_path(self):
        res, get = self.get(ok)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(set(body), {"fetchedAt", "stale", "runs", "tickets", "inbox"})
        self.assertFalse(body["stale"])
        self.assertEqual((body["runs"], body["tickets"], body["inbox"]), (RUNS, TICKETS, INBOX))
        self.assertTrue(body["fetchedAt"].endswith("Z"))
        self.assertEqual(sorted(c.args[0] for c in get.call_args_list), sorted(BODIES))
        for call in get.call_args_list:  # short timeout, no redirects: the URL is the only thing requested
            self.assertEqual(call.kwargs["timeout"], 3)
            self.assertFalse(call.kwargs["allow_redirects"])

    def test_second_call_within_the_window_does_not_fetch(self):
        first, get = self.get(ok)
        self.assertEqual(get.call_count, 3)
        second, get = self.get(ok)
        get.assert_not_called()
        self.assertEqual(second.json(), first.json())

    def test_one_file_failing_is_null_and_stale(self):
        def side(url, **kwargs):
            if url.endswith("tickets/index.json"):
                raise requests.ConnectTimeout("slow")
            return ok(url)

        res, _ = self.get(side)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["stale"])
        self.assertIsNone(body["tickets"])
        self.assertEqual((body["runs"], body["inbox"]), (RUNS, INBOX))

    def test_non_200_is_a_failure(self):
        res, _ = self.get(lambda url, **kw: FakeResponse(b"Not Found", status=404))
        body = res.json()
        self.assertEqual(res.status_code, 200)
        self.assertTrue(body["stale"])
        self.assertEqual((body["runs"], body["tickets"], body["inbox"]), (None, None, None))

    def test_all_failing(self):
        res, _ = self.get(requests.ConnectionError("down"))
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(set(body), {"fetchedAt", "stale", "runs", "tickets", "inbox"})
        self.assertTrue(body["stale"])
        self.assertEqual((body["runs"], body["tickets"], body["inbox"]), (None, None, None))
        self.assertTrue(body["fetchedAt"])

    def test_invalid_json_is_null_and_stale(self):
        def side(url, **kwargs):
            if url.endswith("inbox/index.json"):
                return FakeResponse(b"<html>not json</html>")
            return ok(url)

        body = self.get(side)[0].json()
        self.assertTrue(body["stale"])
        self.assertIsNone(body["inbox"])
        self.assertEqual(body["runs"], RUNS)

    def test_json_that_is_not_an_object_or_array_is_a_failure(self):
        body = self.get(lambda url, **kw: FakeResponse(b"null"))[0].json()
        self.assertTrue(body["stale"])
        self.assertIsNone(body["runs"])

    def test_oversized_body_is_rejected(self):
        big = b'{"pad": "' + b"x" * admin_divisions.MAX_BYTES + b'"}'

        def side(url, **kwargs):
            if url.endswith("runs/index.json"):
                return FakeResponse(big)
            return ok(url)

        body = self.get(side)[0].json()
        self.assertTrue(body["stale"])
        self.assertIsNone(body["runs"])
        self.assertEqual(body["tickets"], TICKETS)

    def test_oversized_content_length_is_rejected_without_reading(self):
        res = FakeResponse(b"{}", headers={"Content-Length": str(admin_divisions.MAX_BYTES + 1)})
        res.iter_content = mock.Mock(side_effect=AssertionError("body must not be read"))
        body = self.get(lambda url, **kw: res)[0].json()
        self.assertTrue(body["stale"])
        self.assertIsNone(body["runs"])

    def test_failure_is_remembered_briefly_and_not_retried(self):
        self.get(requests.ConnectionError("down"))
        res, get = self.get(ok)  # GitHub is back, but the failure is cached for FAILURE_TTL
        get.assert_not_called()
        self.assertTrue(res.json()["stale"])

    def test_failure_is_not_cached_for_the_full_window(self):
        with mock.patch.object(admin_divisions, "_cache_set") as cache_set:
            self.get(requests.ConnectionError("down"))
        ttls = {c.args[0]: c.args[2] for c in cache_set.call_args_list}
        self.assertTrue(ttls)
        self.assertTrue(all(ttl == admin_divisions.FAILURE_TTL for ttl in ttls.values()))
        self.assertLess(admin_divisions.FAILURE_TTL, admin_divisions.FRESH_TTL)

    def test_last_good_copy_is_served_when_a_later_fetch_fails(self):
        self.get(ok)
        # The 5 minutes pass: the fresh entries are gone, the last good copies are not.
        cache.delete_many([admin_divisions._FRESH_KEY.format(name=n) for n in admin_divisions.FILES])
        res, _ = self.get(requests.ReadTimeout("slow"))
        body = res.json()
        self.assertEqual(res.status_code, 200)
        self.assertTrue(body["stale"])
        self.assertEqual((body["runs"], body["tickets"], body["inbox"]), (RUNS, TICKETS, INBOX))

    def test_unexpected_fetch_error_is_not_a_500(self):
        res, _ = self.get(RuntimeError("boom"))
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["stale"])

    def test_a_cache_outage_is_not_a_500(self):
        with mock.patch.object(cache, "get", side_effect=Exception("redis down")), mock.patch.object(
            cache, "set", side_effect=Exception("redis down")
        ):
            res, _ = self.get(ok)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["runs"], RUNS)

    @override_settings(TEAM_STATE_REPO="acme/widgets", TEAM_STATE_BRANCH="state/main")
    def test_url_comes_only_from_the_settings(self):
        _, get = self.get(lambda url, **kw: FakeResponse(b"{}"))
        self.assertEqual(
            sorted(c.args[0] for c in get.call_args_list),
            [
                "https://raw.githubusercontent.com/acme/widgets/state/main/inbox/index.json",
                "https://raw.githubusercontent.com/acme/widgets/state/main/runs/index.json",
                "https://raw.githubusercontent.com/acme/widgets/state/main/tickets/index.json",
            ],
        )

    def test_request_input_never_reaches_the_url(self):
        with mock.patch("requests.get", side_effect=ok) as get:
            self.api.get(URL, {"repo": "evil/x", "branch": "b", "url": "https://evil.test/", "path": "../x"})
        self.assertEqual(sorted(c.args[0] for c in get.call_args_list), sorted(BODIES))

    @override_settings(TEAM_STATE_REPO="evil.test/x?y=", TEAM_STATE_BRANCH="team-state")
    def test_malformed_settings_fetch_nothing(self):
        res, get = self.get(ok)
        get.assert_not_called()
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["stale"])
        self.assertIsNone(res.json()["runs"])
