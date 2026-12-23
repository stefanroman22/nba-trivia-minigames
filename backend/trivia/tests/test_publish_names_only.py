"""The unattended question-names publish: when the daily check starts it, the proof that
nothing else changes, and the workflow lines that connect the two."""
import copy
import json
import os
import re
import subprocess
import tempfile
import textwrap
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from trivia.data_pipeline import publish_v3
from trivia.data_pipeline.publish_v3 import ALL_GAMES, GAMES, QNAMES_GAME, QUESTION_GAMES, publish
from trivia.tests.flaky_server import flaky_server
from trivia.tests.published_pool import published_pool

DAY = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)
WORKFLOWS = Path(__file__).resolve().parents[3] / ".github" / "workflows"


def _question(game):
    return {"qid": f"{game}-1", "item": [f"{game}-1"], "dataset": "curated-1",
            "question": {"schema": 1, "game": game, "qid": f"{game}-1", "answer": "Stephen Curry"}}


def _load(*parts):
    with open(os.path.join(*parts), encoding="utf-8") as f:
        return json.load(f)


class NamesOnlyTestCase(TestCase):
    """A live publication of every game; ``self.rows`` is what the builders give now."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = self._tmp.name
        env = patch.dict(os.environ, {"GITHUB_OUTPUT": os.path.join(self.tmp, "gh-output")})
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("DATA_PUBLIC_BASE", None)
        os.environ.pop("GITHUB_STEP_SUMMARY", None)
        self.rows = {**{g: published_pool(g) for g in GAMES},
                     **{g: [_question(g)] for g in QUESTION_GAMES},
                     QNAMES_GAME: [{"id": 201939, "full_name": "Stephen Curry", "aliases": []}]}
        self.live = os.path.join(self.tmp, "live")
        publish(list(ALL_GAMES), self.live, builders=self._builders(), now=DAY, warn=lambda m: None)
        self.rows[QNAMES_GAME] = [{"id": 201939, "full_name": "Stephen Curry", "aliases": ["Steph"]}]

    def _builders(self, **_):
        return {g: (lambda rows=rows: copy.deepcopy(rows)) for g, rows in self.rows.items()}

    def _call(self, *args):
        """The command's $GITHUB_OUTPUT values (it is truncated first)."""
        open(os.environ["GITHUB_OUTPUT"], "w").close()
        with patch.object(publish_v3, "default_builders", side_effect=self._builders):
            call_command("publish_game_data_v3", *args, stdout=StringIO())
        with open(os.environ["GITHUB_OUTPUT"], encoding="utf-8") as f:
            return dict(line.rstrip("\n").split("=", 1) for line in f)


class NamesOnlyPublishTests(NamesOnlyTestCase):
    def setUp(self):
        super().setUp()
        self.out = os.path.join(self.tmp, "out")

    def _aborts(self, message, previous=None):
        with self.assertRaisesMessage(CommandError, message):
            self._call("--names-only", "--out", self.out, *(("--previous", previous) if previous else ()))
        self.assertFalse(os.path.exists(self.out), "nothing is left to deploy")
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "game-data-report.json")))
        with open(os.environ["GITHUB_OUTPUT"], encoding="utf-8") as f:
            self.assertEqual(f.read(), "", "no result=publish for the deploy step")

    def test_publishes_the_names_list_alone(self):
        # A question changed in the DB too: the names-only publish must leave it where it is.
        self.rows["contexto"][0]["question"]["answer"] = "Klay Thompson"
        output = self._call("--names-only", "--games", "contexto", "--out", self.out, "--previous", self.live)
        self.assertEqual(output["result"], "publish")
        old, new = _load(self.live, "manifest.json"), _load(self.out, "manifest.json")
        self.assertEqual(new["games"], old["games"])
        self.assertEqual(new["names"], old["names"])
        self.assertNotEqual(new["question_names"], old["question_names"])
        report = _load(self.tmp, "game-data-report.json")
        self.assertEqual([f["path"] for f in report["changed_files"]], [new["question_names"]])

    def test_unchanged_names_are_nothing_to_publish(self):
        self.rows[QNAMES_GAME][0]["aliases"] = []
        output = self._call("--names-only", "--out", self.out, "--previous", self.live)
        self.assertEqual(output["result"], "nothing-to-publish")
        self.assertFalse(os.path.exists(self.out))

    def test_no_live_manifest_aborts(self):
        self._aborts("no live manifest")
        self._aborts("no live manifest", previous=os.path.join(self.tmp, "nowhere"))

    def test_any_other_manifest_entry_changing_aborts(self):
        real = publish_v3.build_manifest

        def with_change(change):
            def build(previous, builds, now):
                manifest = copy.deepcopy(real(previous, builds, now))
                change(manifest)
                return manifest
            return patch.object(publish_v3, "build_manifest", build)

        old = _load(self.live, "manifest.json")
        for change, name in (
                (lambda m: m["games"]["contexto"].update(rows=2), "games.contexto"),
                (lambda m: m["games"].pop("mvps"), "games.mvps"),
                (lambda m: m.update(names=old["question_names"]), "names"),
                (lambda m: m.update(extra=1), "extra")):
            with self.subTest(name), with_change(change):
                self._aborts(f"other manifest entries would change: {name}", previous=self.live)

    def test_problems_of_the_report_and_a_moved_live_version(self):
        old = _load(self.live, "manifest.json")
        built = {**old, "version": "2026-12-02.1", "question_names": "shared/question-names.0123456789ab.json"}
        good = {"previous_version": old["version"], "changed_files": [{"path": built["question_names"]}]}
        self.assertEqual(publish_v3.names_only_problems(built, old, good), [])
        self.assertIn("contexto/index.json", publish_v3.names_only_problems(
            built, old, {**good, "changed_files": [{"path": "contexto/index.json"}]})[0])
        self.assertIn("moved", publish_v3.names_only_problems(built, old, {**good, "previous_version": "x"})[0])

    def test_the_proof_reads_the_live_manifest_past_the_edge_cache(self):
        files = {}
        for path in Path(self.live).rglob("*"):
            if path.is_file():
                files["/" + path.relative_to(self.live).as_posix()] = path.read_bytes()
        with patch.dict(os.environ, {"NO_PROXY": "*", "no_proxy": "*"}), flaky_server(files) as server:
            self._call("--names-only", "--out", self.out, "--previous", server.base)
            reads = [r for r in server.requests if r[0].startswith("/manifest.json")]
        self.assertEqual(reads[0], ("/manifest.json", None))
        self.assertRegex(reads[-1][0], r"^/manifest\.json\?fresh=\d+$")
        self.assertEqual(reads[-1][1], "no-cache")

    def test_refuses_the_modes_that_build_no_folder(self):
        for flag in ("--dry-run", "--check-only"):
            with self.assertRaises(CommandError):
                self._call("--names-only", flag, "--previous", self.live)


def _job(text, name):
    return re.search(rf"^  {name}:\n(.*?)(?=^  \S|\Z)", text, re.M | re.S).group(1)


def _step(job, name):
    return re.search(rf"^      - name: {re.escape(name)}\n(.*?)(?=^      - |\Z)", job, re.M | re.S).group(1)


def _condition(block):
    return re.search(r"^ +if: ([^#\n]+)", block, re.M).group(1).strip()


def _evaluate(expression, values):
    """A workflow ``if:`` made of names, 'strings', ==, !=, && and always(), with GitHub's meaning."""
    python = re.sub(r"'[^']*'|[a-z]+(?:\.[\w-]+)+", lambda m: m.group(0) if m.group(0)[0] == "'"
                    else repr(values.get(m.group(0), "")), expression)
    python = python.replace("&&", " and ").replace("always()", "True")
    return bool(eval(python, {"__builtins__": {}}))  # noqa: S307 - our own workflow file


class DailyCheckDecisionTests(NamesOnlyTestCase):
    """The check's outputs, run through the ``if:`` lines of game-data-freshness.yml."""

    def setUp(self):
        super().setUp()
        self.yml = (WORKFLOWS / "game-data-freshness.yml").read_text(encoding="utf-8")

    def _day(self, ref="refs/heads/main", publish=("success", "publish")):
        output = self._call("--check-only", "--previous", self.live)
        check, report = _job(self.yml, "check"), _job(self.yml, "publish-report")
        values = {f"steps.check.outputs.{k}": v for k, v in output.items()}
        values["github.ref"] = ref
        auto = _evaluate(_condition(_step(check, "Start the question-names publish")), values)
        values["steps.auto.outputs.publish"] = "true" if auto else ""
        self.assertIn("auto_publish: ${{ steps.auto.outputs.publish }}", check)
        values["needs.check.outputs.auto_publish"] = values["steps.auto.outputs.publish"]
        publishes = _evaluate(_condition(_job(self.yml, "publish")), values)
        reports = _evaluate(_condition(report), values)
        self.assertIn("PUBLISHED: ${{ needs.publish.result == 'success' && needs.publish.outputs.result != '' }}", report)
        values["env.PUBLISHED"] = "true" if publish[0] == "success" and publish[1] else "false"
        failed_item = reports and _evaluate(_condition(_step(report, "Tell the owner the publish failed")), values)
        closes = reports and _evaluate(_condition(_step(report, "Close the settled inbox items")), values)
        self.assertEqual(closes, reports and not failed_item, "closed on success, left open on failure")
        return {
            "stale": output["stale"],
            "publishes": publishes,
            "item": _evaluate(_condition(_step(check, "Ask the owner to publish stale games")), values),
            "failed_item": failed_item,
            "records": [_evaluate(_condition(_step(check, "Run record")), values), reports].count(True),
        }

    def test_only_question_names_stale_starts_one_publish_and_opens_no_item(self):
        self.assertEqual(self._day(), {"stale": QNAMES_GAME, "publishes": True, "item": False,
                                       "failed_item": False, "records": 1})

    def test_a_failed_publish_opens_the_item(self):
        for publish_result in (("failure", ""), ("failure", "publish"), ("cancelled", ""), ("success", "")):
            day = self._day(publish=publish_result)
            self.assertTrue(day["publishes"] and day["failed_item"], publish_result)

    def _run_step(self, name, published, result):
        """The calls a publish-report step makes, with ``node`` replaced by a recorder."""
        run = re.search(r"^        run: \|\n(.*)", _step(_job(self.yml, "publish-report"), name), re.M | re.S).group(1)
        script = 'node() { printf "%s\\n" "$*"; }\n' + textwrap.dedent(run)
        return subprocess.run(["bash", "-eo", "pipefail", "-c", script], capture_output=True, text=True, check=True,
                              env={"PATH": os.environ["PATH"], "PUBLISHED": published, "RESULT": result,
                                   "VERSION": "2026-12-22.1", "RUN_URL": "https://example.com/run"}).stdout

    def test_the_run_record_says_published_only_after_a_publish(self):
        self.assertIn("RESULT: ${{ needs.publish.outputs.result }}", _job(self.yml, "publish-report"))
        for published, result, status, says in (
                ("true", "publish", "ok", "published it by itself (live data version 2026-12-22.1)"),
                ("true", "nothing-to-publish", "ok", "nothing was published"),
                ("false", "", "failed", "did not succeed")):
            record = self._run_step("Run record of the publish", published, result)
            self.assertIn(f"--status {status} ", record)
            self.assertIn(says, record)
            self.assertEqual("published it by itself" in record, result == "publish", record)

    def test_the_closed_titles_are_the_titles_the_workflow_opens(self):
        closed = self._run_step("Close the settled inbox items", "true", "publish")
        opened = re.findall(r'needs-you --division data .*?--title "([^"]+)"', self.yml, re.S)
        self.assertEqual(len(opened), 2)
        for title in opened:
            self.assertIn(f"close --division data --title {title} --note", closed)

    def test_another_stale_game_opens_an_item_and_starts_nothing(self):
        self.rows["contexto"][0]["question"]["answer"] = "Klay Thompson"
        self.assertEqual(self._day(), {"stale": f"contexto,{QNAMES_GAME}", "publishes": False, "item": True,
                                       "failed_item": False, "records": 1})

    def test_another_game_alone_opens_an_item_and_starts_nothing(self):
        self.rows[QNAMES_GAME][0]["aliases"] = []
        self.rows["mvps"][0]["mvp"] = "Someone Else"
        day = self._day()
        self.assertEqual((day["stale"], day["publishes"], day["item"]), ("mvps", False, True))

    def test_a_game_in_doubt_starts_nothing(self):
        self.rows["playoff"] = []  # fails validation: status "error"
        day = self._day()
        self.assertEqual((day["stale"], day["publishes"], day["item"]), (QNAMES_GAME, False, True))

    def test_a_run_on_another_branch_starts_nothing(self):
        day = self._day(ref="refs/heads/dev")
        self.assertEqual((day["publishes"], day["item"], day["records"]), (False, True, 1))

    def test_nothing_stale_does_nothing(self):
        self.rows[QNAMES_GAME][0]["aliases"] = []
        self.assertEqual(self._day(), {"stale": "", "publishes": False, "item": False,
                                       "failed_item": False, "records": 1})

    def test_a_partial_check_never_auto_publishes(self):
        self.assertEqual(self._call("--check-only", "--games", QNAMES_GAME, "--previous", self.live)["auto_publish"],
                         "false")
        self.assertEqual(self._call("--check-only")["auto_publish"], "false")


class WorkflowWiringTests(TestCase):
    """The called publish can only be the names-only one, with no new permission."""

    def test_the_check_calls_the_publish_with_names_only_and_a_read_only_token(self):
        yml = (WORKFLOWS / "game-data-freshness.yml").read_text(encoding="utf-8")
        job = _job(yml, "publish")
        self.assertIn("uses: ./.github/workflows/publish-game-data.yml\n    with:\n      names_only: true\n", job)
        self.assertIn("permissions:\n      contents: read\n", job)
        self.assertNotRegex(yml, r"(?m)^\s*actions:\s*write")
        self.assertNotIn("gh workflow run", yml)
        self.assertNotIn("secrets: inherit", yml)

    def test_the_publish_tests_names_only_before_the_callers_event(self):
        yml = (WORKFLOWS / "publish-game-data.yml").read_text(encoding="utf-8")
        for line in yml.splitlines():
            if "github.event_name ==" in line and not line.lstrip().startswith("#"):
                self.assertRegex(line, r"\$\{\{ inputs\.names_only && '[^']+' \|\| github\.event_name", line)
        gate = _job(yml, "gate")
        names, refuse, event = (gate.index(t) for t in (
            '[ "$NAMES_ONLY" = "true" ]', "*/.github/workflows/publish-game-data.yml@*", '[ "$EVENT" != "schedule" ]'))
        self.assertTrue(names < refuse < event)
        self.assertIn('if [ "$NAMES_ONLY" = "true" ]; then extra+=(--names-only); fi', _job(yml, "publish"))
