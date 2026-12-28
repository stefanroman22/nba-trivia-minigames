// node --test scripts/team/intake.test.mjs — intake.mjs on the board (BOARD_DIR, no network). The scripts are copied
// into a temporary root so the run dirs (.team/run) of this checkout are never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "intake-test-"));
  const root = path.join(dir, "root");
  for (const p of ["scripts/lib", "scripts/team", "scripts/board.mjs", "scripts/notify.mjs", "scripts/check-core/lib", ".claude/team/config.json"]) {
    mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    cpSync(path.join(REPO, p), path.join(root, p), { recursive: true });
  }
  const env = { ...process.env, BOARD_DIR: path.join(dir, "board"), TEAM_ATTACH_DIR: path.join(root, ".team/attachments") };
  delete env.TEAM_PIPELINE_RUN; delete env.TEAM_ONLY;
  const run = (script, args) => spawnSync(process.execPath, [path.join(root, script), ...args], { cwd: root, encoding: "utf8", env });
  const board = (...a) => { const r = run("scripts/board.mjs", a); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const file = (name, text) => { const p = path.join(dir, name); writeFileSync(p, text); return p; };
  const create = (title, ...flags) => JSON.parse(board("create-card", title, "--body-file", file("b.md", `## Goal\n${title}\n`), ...flags)).id;
  return { dir, root, run, board, file, create, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("intake picks from the board's queue, P0 first, and writes card.json with the spec", () => {
  const t = setup();
  try {
    t.create("Tidy the footer", "--priority", "P2", "--category", "frontend");
    const p0 = t.create("Fix the api health route", "--priority", "P0", "--category", "backend");
    const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "1"]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.picks[0].id, p0);
    assert.equal(out.leftTodo, 2);
    const card = JSON.parse(readFileSync(path.join(t.root, ".team/run", out.picks[0].slug, "card.json"), "utf8"));
    assert.match(card.spec, /## Goal\nFix the api health route/);
    assert.equal(card.target, "dev");
  } finally { t.done(); }
});

test("a paused board stops intake with exit 3", () => {
  const t = setup();
  try {
    t.create("Anything");
    t.board("pause");
    const r = t.run("scripts/team/intake.mjs", ["--remaining", "90"]);
    assert.equal(r.status, 3);
    assert.equal(JSON.parse(r.stdout).paused, true);
  } finally { t.done(); }
});

test("a held ticket the owner approved in a chat comes back with his decision; one he did not answer stays out", () => {
  const t = setup();
  try {
    const answered = t.create("Center the score", "--category", "frontend");
    const waiting = t.create("Change the consent text", "--category", "backend");
    for (const [id, br] of [[answered, "review/center-the-score"], [waiting, "review/change-the-consent-text"]]) {
      t.board("claim", id, "--model", "m");
      t.board("hold-card", id, "--branch", br, "--reason", "owner-only surface");
    }
    t.board("decide", answered, "approved", "--note-file", t.file("n.txt", "With the offered text: A, ship it"));
    // an item a pipeline step closed later is not what he read
    const inbox = path.join(t.dir, "board/inbox");
    const his = readdirSync(inbox).map((f) => JSON.parse(readFileSync(path.join(inbox, f), "utf8"))).find((i) => i.ticket === answered);
    writeFileSync(path.join(inbox, "i-later.json"), JSON.stringify({ ...his, id: "i-later", why: "words he never saw", answer: { ...his.answer, by: "pipeline", at: "2099-01-01T00:00:00Z" } }));
    const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "2"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, new RegExp(`owner answered held ${answered}: approved`));
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.picks.map((p) => p.id), [answered]);
    // no git remote in the temp root: the held branch's work cannot be checked, which counts as work (never a rebuild)
    assert.deepEqual(out.picks[0].held, { branch: "review/center-the-score", decision: "approved", note: "With the offered text: A, ship it", offered: "owner-only surface" });
    assert.equal(out.picks[0].slug, "center-the-score");
    assert.equal(out.picks[0].stage, "held-resume");
    assert.ok(existsSync(path.join(t.root, ".team/run/center-the-score/state.json")));
    // the same words written as a comment are not an answer
    t.board("comment", waiting, "--by", "owner-agent", "--note-file", t.file("c.txt", "approved, ship it"));
    t.board("set-status", waiting, "To Do");
    t.board("set-props", waiting, "--no-needs-human");
    const r2 = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "2", "--running", "center-the-score"]);
    const p = JSON.parse(r2.stdout).picks.find((x) => x.id === waiting);
    assert.ok(p, r2.stderr);
    assert.equal(p.held, undefined, "no decision line: it starts like any other card, never as approved");
  } finally { t.done(); }
});

test("--only compares ticket ids exactly: t-…-share-2 and t-…-share2 are two tickets", () => {
  const t = setup();
  try {
    const share = t.create("Share", "--category", "docs", "--created-at", "2026-12-07T08:00:00Z");
    const share2nd = t.create("Share", "--category", "frontend", "--created-at", "2026-12-07T09:00:00Z");
    const share2 = t.create("Share2", "--category", "backend", "--created-at", "2026-12-07T10:00:00Z");
    assert.deepEqual([share, share2nd, share2], ["t-20261207-share", "t-20261207-share-2", "t-20261207-share2"]);
    for (const [only, want] of [[share2, share2], [share2nd, share2nd]]) {
      const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "2", "--only", only]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).picks.map((p) => p.id), [want], `--only ${only}`);
      rmSync(path.join(t.root, ".team"), { recursive: true, force: true });
    }
  } finally { t.done(); }
});

test("the offered text reaches the owner gate only when his recorded answer starts with the marker", () => {
  const notes = [null, "ship it", "B: ship without the row", "A", "not With the offered text: x", "B: without the row\nWith the offered text: no", "with the offered text: A"];
  for (const note of notes) {
    const t = setup();
    try {
      const id = t.create("Center the score", "--category", "frontend");
      t.board("claim", id, "--model", "m");
      t.board("hold-card", id, "--branch", "review/center-the-score", "--reason", 'Add this row? "Your unfinished daily board"');
      t.board("decide", id, "approved", ...(note ? ["--note-file", t.file("n.txt", note)] : []));
      const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "1"]);
      assert.equal(r.status, 0, r.stderr);
      const { held } = JSON.parse(r.stdout).picks[0];
      assert.deepEqual([held.decision, held.offered], ["approved", ""], String(note));
    } finally { t.done(); }
  }
});

test("the stale sweep: a dead run's ticket goes back to To Do and is picked; a heartbeat keeps a live one", () => {
  const t = setup();
  try {
    const dead = t.create("Dead run", "--category", "docs");
    const live = t.create("Live run", "--category", "backend");
    t.board("claim", dead);
    const token = t.board("claim", live).split(" ")[1];
    // both claimed 91 minutes ago; since then a stranger commented on both, and only the live run sent a heartbeat
    for (const id of [dead, live]) {
      const p = path.join(t.dir, "board/tickets", `${id}.md`);
      writeFileSync(p, readFileSync(p, "utf8").replace(/^(heartbeatAt|updatedAt): .*$/gm, `$1: "${new Date(Date.now() - 91 * 60_000).toISOString()}"`));
      t.board("comment", id, "--by", "owner-agent", "any news?");
    }
    t.board("touch", live, "--token", token);
    const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "2"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, new RegExp(`swept stale card ${dead}`));
    assert.doesNotMatch(r.stderr, new RegExp(`swept stale card ${live}`));
    assert.deepEqual(JSON.parse(r.stdout).picks.map((p) => [p.id, p.resumed]), [[dead, false]]);
    assert.deepEqual(JSON.parse(t.board("list-in-progress")).map((c) => c.id), [live]);
  } finally { t.done(); }
});

test("a local run dir is resumed only while its claim holds the ticket, and a running lane's ticket is never picked again", () => {
  const t = setup();
  try {
    const id = t.create("Resume me", "--category", "backend");
    const intake = (...a) => { const r = t.run("scripts/team/intake.mjs", ["--remaining", "90", "--lanes", "2", ...a]); assert.equal(r.status, 0, r.stderr); return { ...JSON.parse(r.stdout), err: r.stderr }; };
    const [{ slug }] = intake().picks;
    assert.deepEqual(intake("--running", slug).picks, [], "picked but not claimed yet: still this lane's");
    const statePath = path.join(t.root, ".team/run", slug, "state.json");
    const token = t.board("claim", id).split(" ")[1];
    writeFileSync(statePath, JSON.stringify({ ...JSON.parse(readFileSync(statePath, "utf8")), claimToken: token }));
    assert.deepEqual(intake().picks.map((p) => [p.id, p.resumed]), [[id, true]]);

    // swept, then claimed by another run: the leftover run dir is not a resume
    t.board("set-status", id, "To Do");
    assert.deepEqual(intake("--running", slug).picks, [], "the lane has not noticed yet: its run dir is in use");
    t.board("claim", id);
    const other = intake();
    assert.deepEqual(other.picks, []);
    assert.match(other.err, /another claim holds/);
  } finally { t.done(); }
});
