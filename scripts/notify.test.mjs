// node --test scripts/notify.test.mjs — scripts/notify.mjs against a plain directory (BOARD_DIR: no git, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reportText, answerHint, muted, waitingOnDev } from "./lib/report-format.mjs";
import { reportSlot } from "./lib/report-window.mjs";

const NOTIFY = fileURLToPath(new URL("./notify.mjs", import.meta.url));
const BOARD = fileURLToPath(new URL("./board.mjs", import.meta.url));

function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "notify-test-"));
  const env = { ...process.env, BOARD_DIR: path.join(dir, "board"), TEAM_ATTACH_DIR: path.join(dir, "att") };
  delete env.TEAM_PIPELINE_RUN;
  const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env });
  const n = (...args) => { const r = run(NOTIFY, args); assert.equal(r.status, 0, r.stderr); return r; };
  const b = (...args) => { const r = run(BOARD, args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const file = (name, v) => { const p = path.join(dir, name); writeFileSync(p, typeof v === "string" ? v : JSON.stringify(v)); return p; };
  const read = (p) => JSON.parse(readFileSync(path.join(env.BOARD_DIR, p), "utf8"));
  return { dir, env, n, b, file, read, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("needs-you opens one item per ticket (or division + title); a routine line is a note, not an item", () => {
  const t = setup();
  try {
    const out = JSON.parse(t.n("needs-you", t.file("a.json", { division: "data", kind: "decision", title: "Upload the dataset?", why: "The PR was not merged.", look: "https://x/pr/1" })).stdout);
    assert.equal(out.kind, "decision");
    t.n("needs-you", t.file("a2.json", { division: "data", kind: "decision", title: "Upload the dataset?", why: "Still not merged." }));
    const items = t.read("inbox/index.json").items;
    assert.equal(items.length, 1);
    assert.deepEqual([items[0].why, items[0].look, items[0].state], ["Still not merged.", "https://x/pr/1", "open"]);
    // config notify.mute: "^nba-checks " unless "push error|…"
    const routine = t.n("needs-you", t.file("r.json", { division: "checks", kind: "failed", title: "nba-checks weekly: 2 FAIL", why: "carded" }));
    assert.match(routine.stdout, /^note \(routine/);
    t.n("needs-you", t.file("r2.json", { division: "checks", kind: "failed", title: "nba-checks weekly: push error", why: "the store push failed" }));
    assert.equal(t.read("inbox/index.json").items.length, 2);
    assert.match(readFileSync(path.join(t.env.BOARD_DIR, "runs/checks/current.json"), "utf8"), /nba-checks weekly: 2 FAIL/);
    // fail: the triage's json
    const id = JSON.parse(t.b("create-card", "Stuck card", "--body-file", t.file("body.md", "## Goal\nx\n"))).id;
    t.n("fail", t.file("f.json", { ticket: id, division: "team", title: "Stuck card", stage: "qa", reason: "flaky", question: "Can I use a paid API?" }));
    const f = t.read("inbox/index.json").items.find((i) => i.ticket === id);
    assert.deepEqual([f.kind, f.why], ["failed", "Can I use a paid API?"]);
  } finally { t.done(); }
});

test("run: one record with the division's notes; the index keeps the newest first", () => {
  const t = setup();
  try {
    t.n("note", "--division", "team", "picked", "2", "cards");
    t.n("note", "--division", "team", "--note-file", t.file("n.txt", "lane 2 parked a hard card"));
    const rec = t.file("rec.json", { startedAt: "2026-12-07T01:00:00Z", finishedAt: "2026-12-07T02:10:00Z", counts: { shipped: 2, held: 1 }, items: Array.from({ length: 50 }, (_, i) => ({ title: `c${i}`, result: "shipped", ref: `t-${i}` })) });
    const out = JSON.parse(t.n("run", "--division", "team", "--name", "team-run", "--status", "partial", "--summary-file", t.file("s.txt", "Two shipped,\n one held."), "--record", rec).stdout);
    assert.equal(out.id, "team-20261207T0100Z");
    const r = t.read(`runs/team/${out.id}.json`);
    assert.deepEqual([r.status, r.summary, r.items.length, r.notes.map((x) => x.text)], ["partial", "Two shipped, one held.", 40, ["picked 2 cards", "lane 2 parked a hard card"]]);
    assert.ok(!readdirSync(path.join(t.env.BOARD_DIR, "runs/team")).includes("current.json"), "the notes moved into the record");
    t.n("run", "--division", "team", "--name", "team-run", "--status", "ok", "--summary-file", t.file("s2.txt", "Nothing to do."), "--record", t.file("r2.json", { startedAt: "2026-12-07T09:00:00Z" }));
    assert.deepEqual(t.read("runs/index.json").divisions.team.map((x) => x.summary), ["Nothing to do.", "Two shipped, one held."]);
  } finally { t.done(); }
});

test("decisions: what the owner answered since the last call, once", () => {
  const t = setup();
  try {
    const id = JSON.parse(t.b("create-card", "Held one", "--body-file", t.file("b.md", "x"))).id;
    t.b("hold-card", id, "--branch", "review/held-one", "--reason", "owner-only");
    assert.deepEqual(JSON.parse(t.n("decisions").stdout), []);
    t.b("decide", id, "approved");
    const got = JSON.parse(t.n("decisions").stdout);
    assert.deepEqual(got.map((d) => [d.ticket, d.decision]), [[id, "approved"]]);
    assert.deepEqual(JSON.parse(t.n("decisions").stdout), [], "read once");
    assert.equal(JSON.parse(t.n("decisions", "--division", "all").stdout).length, 1);
  } finally { t.done(); }
});

test("report: one headline line when nothing needs him; every open item with how to answer it otherwise", () => {
  const t = setup();
  try {
    const quiet = t.n("report", "--no-git", "--now", "2026-12-07T16:35:00Z").stdout;
    assert.match(quiet.split("\n")[0], /^\*\*Nothing needs you\.\*\* 0 in production, 0 on dev, 0 runs since Mon 7 Dec 07:30\.$/);
    assert.equal(t.n("report", "--inbox").stdout.trim(), "Nothing needs you.");
    const done = JSON.parse(t.b("create-card", "Shipped today", "--status", "Done", "--commit", "c0ffee12", "--created-at", "2026-12-07T08:00:00Z", "--done-at", "2026-12-07T09:00:00Z")).id;
    const held = JSON.parse(t.b("create-card", "Held today", "--body-file", t.file("b.md", "x"))).id;
    t.b("hold-card", held, "--branch", `review/held-today`, "--reason", "it changes the consent banner");
    const parked = JSON.parse(t.b("create-card", "Parked", "--body-file", t.file("b2.md", "x"))).id;
    t.b("set-props", parked, "--needs-human");
    t.n("run", "--division", "team", "--name", "team-run", "--status", "ok", "--summary-file", t.file("s.txt", "One shipped."), "--record", t.file("r.json", { startedAt: "2026-12-07T09:00:00Z", finishedAt: "2026-12-07T09:30:00Z", counts: { shipped: 1 } }));
    const text = t.n("report", "--no-git", "--now", "2026-12-07T16:35:00Z").stdout;
    assert.match(text, /^\*\*2 things need you\.\*\* 1 in production, 0 on dev, 1 run since Mon 7 Dec 07:30\./);
    assert.match(text, /1\. \*\*Held today\*\* \(team, held\) — it changes the consent banner\n {3}Look: branch review\/held-today\n {3}Answer: "ship it", or say what to change/);
    assert.match(text, /2\. \*\*Parked\*\*/);
    assert.match(text, /In production \(1\):\n- Shipped today \(c0ffee1\)/);
    assert.match(text, /- \*\*team\*\*: 1 run, ok · 1 shipped — One shipped\./);
    assert.ok(text.includes(done) === false, "ids of shipped tickets are not noise in his report");
    assert.match(t.n("report", "--inbox").stdout, /Ref: `i-\d{8}-held-today`/);
  } finally { t.done(); }
});

test("notify never fails a run: bad input and an unwritable store are warnings with exit 0", () => {
  const t = setup();
  try {
    const blocker = t.file("not-a-dir", "x");
    const env = { ...t.env, BOARD_DIR: path.join(blocker, "board") };
    for (const args of [["run", "--division", "team", "--status", "ok", "--summary-file", t.file("s.txt", "x")], ["needs-you", "/no/such.json"], ["bogus"], ["run", "--division", "Bad Div", "--status", "ok"]]) {
      const r = spawnSync(process.execPath, [NOTIFY, ...args], { encoding: "utf8", env });
      assert.equal(r.status, 0, args.join(" "));
      assert.match(r.stderr, /^notify: warning: /);
    }
  } finally { t.done(); }
});

test("report: the production part says how many changes wait on dev and since when", () => {
  const commits = [
    { sha: "bbbbbbbbbbbbbbbb", at: "2026-12-09T10:00:00+00:00" },
    { sha: "aaaaaaaaaaaaaaaa", at: "2026-12-07T23:30:00+00:00" }, // Tuesday in Amsterdam
    { sha: "cccccccccccccccc", at: "2026-12-08T12:00:00+00:00" },
  ];
  const waiting = waitingOnDev(commits, ["BBBBBBBBBBBB", "", undefined], "Europe/Amsterdam");
  assert.deepEqual(waiting, { other: 2, since: "Tue 8 Dec" });
  assert.deepEqual(waitingOnDev([], ["bbbbbbbbbbbb"]), { other: 0, since: null });
  const base = { window: { label: "x" }, open: [], runs: [], promote: { eligible: false, mode: "off", why: 'auto-promote is "off"' } };
  const { headline, text } = reportText({ ...base, onDev: [{ title: "A card", id: "t-1" }], waiting });
  assert.match(headline, /0 in production, 3 on dev \(oldest Tue 8 Dec\),/); // on a quiet day the headline is all he reads
  assert.match(text, /On dev, not in production yet \(3, the oldest since Tue 8 Dec\): waiting for your release:\n- A card\n- 2 commits without a ticket/);
  assert.doesNotMatch(text, /auto-promote/);
  // switched on, the gate's reason is what he needs
  const held = { eligible: false, mode: "approved", why: "1 commit(s) on dev were not cleared for production" };
  assert.match(reportText({ ...base, promote: held, onDev: [], waiting }).text, /: waiting, 1 commit\(s\) on dev were not cleared for production:/);
  // session work alone still shows: it waits for the same release
  assert.match(reportText({ ...base, onDev: [], waiting: { other: 1, since: "Tue 8 Dec" } }).text, /\(1, the oldest since Tue 8 Dec\).*\n- 1 commit without a ticket/);
  assert.doesNotMatch(reportText({ ...base, onDev: [], waiting: { other: 0, since: null } }).text, /On dev/);
});

test("report helpers: slots, hints, mute rules", () => {
  const s = reportSlot(new Date("2026-07-07T05:25:00Z"), { timeZone: "Europe/Amsterdam", at: { morning: "07:30", evening: "17:30" } });
  assert.deepEqual([s.name, s.start.toISOString(), s.end.toISOString()], ["morning", "2026-07-06T15:30:00.000Z", "2026-07-07T05:30:00.000Z"]);
  assert.match(answerHint({ kind: "failed", ticket: "t-1" }), /retry/);
  assert.equal(muted("seo: run ok", [{ match: "^seo: run ", unless: "failed:" }]).match, "^seo: run ");
  assert.equal(muted("seo: run failed: x", [{ match: "^seo: run ", unless: "failed:" }]), null);
  const { headline } = reportText({ window: { label: "x" }, open: [], runs: [], queue: null });
  assert.match(headline, /^\*\*Nothing needs you\.\*\*/);
});
