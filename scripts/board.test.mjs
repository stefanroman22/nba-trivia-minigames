// node --test scripts/board.test.mjs — scripts/board.mjs against a plain directory (BOARD_DIR: no git, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findingsFileFrom } from "./team/lib/check-card.mjs";
import { DONE_INDEXED, serializeTicket, withIndexes } from "./lib/board-model.mjs";

const BOARD = fileURLToPath(new URL("./board.mjs", import.meta.url));

function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "board-test-"));
  const env = { ...process.env, BOARD_DIR: path.join(dir, "board"), TEAM_ATTACH_DIR: path.join(dir, "att") };
  delete env.TEAM_PIPELINE_RUN;
  const run = (args, extraEnv = {}) => spawnSync(process.execPath, [BOARD, ...args], { encoding: "utf8", env: { ...env, ...extraEnv } });
  const ok = (...args) => { const r = run(args); assert.equal(r.status, 0, `board ${args.join(" ")}: ${r.stderr}`); return r.stdout.trim(); };
  const j = (...args) => JSON.parse(ok(...args));
  const file = (name, text) => { const p = path.join(dir, name); writeFileSync(p, text); return p; };
  const create = (title, ...flags) => JSON.parse(ok("create-card", title, "--body-file", file("body.md", `## Goal\n${title}\n`), ...flags)).id;
  const board = (p) => JSON.parse(readFileSync(path.join(env.BOARD_DIR, p), "utf8"));
  /** The ticket and its log as stored. */
  const stored = (id) => ["md", "log.jsonl"].map((ext) => { const p = path.join(env.BOARD_DIR, "tickets", `${id}.${ext}`); return existsSync(p) ? readFileSync(p, "utf8") : ""; });
  const claim = (id, ...flags) => ok("claim", id, ...flags).replace(/^claimed /, "");
  /** Front matter times moved `min` minutes into the past. */
  const age = (id, min, ...keys) => {
    const p = path.join(env.BOARD_DIR, "tickets", `${id}.md`);
    const at = new Date(Date.now() - min * 60_000).toISOString();
    writeFileSync(p, keys.reduce((s, k) => { const next = s.replace(new RegExp(`^${k}: .*$`, "m"), `${k}: "${at}"`); assert.notEqual(next, s, k); return next; }, readFileSync(p, "utf8")));
  };
  return { dir, env, run, ok, j, file, create, board, stored, claim, age, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("create-card prints {id}, the queue is P0 first then oldest, and the indexes have their documented shape", () => {
  const b = setup();
  try {
    const p2 = b.create("Polish the footer", "--priority", "P2", "--created-at", "2026-12-01T10:00:00Z");
    const p0 = b.create("Fix the score line", "--priority", "P0", "--category", "frontend", "--created-at", "2026-12-02T10:00:00Z");
    const p1 = b.create("Fix the score line", "--priority", "P1", "--created-at", "2026-12-03T10:00:00Z");
    assert.match(p0, /^t-20261202-fix-the-score-line$/);
    assert.equal(p1, "t-20261203-fix-the-score-line");
    const again = b.create("Fix the score line", "--created-at", "2026-12-02T11:00:00Z");
    assert.equal(again, "t-20261202-fix-the-score-line-2", "a clash gets -2");
    assert.deepEqual(b.j("list-todo").map((r) => r.id), [p0, again, p1, p2]);
    const idx = b.board("tickets/index.json");
    assert.ok(idx.updatedAt && Array.isArray(idx.tickets) && idx.tickets.length === 4);
    for (const k of ["id", "title", "status", "priority", "category", "difficulty", "target", "source", "needsOwner", "paused", "attempts", "branch", "commit", "model", "createdAt", "updatedAt", "doneAt"]) assert.ok(k in idx.tickets[0], k);
    assert.deepEqual(Object.keys(b.board("inbox/index.json")).sort(), ["items", "updatedAt"]);
    assert.ok(b.board("runs/index.json").divisions);
    assert.equal(b.run(["create-card", "x", "--priority", "P9"]).status, 2);
  } finally { b.done(); }
});

test("create-card takes every front matter key (a migrated Done ticket keeps its commit and dates)", () => {
  const b = setup();
  try {
    const id = b.create("Old shipped card", "--status", "Done", "--priority", "P2", "--category", "docs", "--difficulty", "trivial", "--target", "main",
      "--source", "notion 2026-11", "--attempts", "1", "--branch", "team/old", "--commit", "abcdef1234567", "--model", "sonnet · medium",
      "--created-at", "2026-11-01T08:00:00Z", "--done-at", "2026-11-02T09:00:00Z");
    const c = b.j("get-card", id);
    assert.equal(c.status, "Done");
    assert.equal(c.commit, "abcdef1234567");
    assert.equal(c.doneAt, "2026-11-02T09:00:00.000Z");
    assert.equal(c.createdAt, "2026-11-01T08:00:00.000Z");
    assert.deepEqual([c.target, c.difficulty, c.attempts, c.branch, c.model], ["main", "trivial", 1, "team/old", "sonnet · medium"]);
    assert.equal(b.j("list-todo").length, 0);
    assert.deepEqual(b.j("list-done-since", "2026-11-02T00:00:00Z").map((r) => r.id), [id]);
    assert.deepEqual(b.j("list-done-since", "2026-11-03T00:00:00Z"), []);
    assert.deepEqual(b.j("find-by-commit", "abcdef1234567890").map((r) => r.id), [id]);
    const parked = b.create("Needs a key", "--needs-owner", "true");
    assert.equal(b.j("inbox")[0].ticket, parked, "a ticket filed for the owner opens its inbox item");
    assert.equal(b.j("list-todo").length, 0, "a needsOwner ticket is not in the queue");
  } finally { b.done(); }
});

test("claim, ship, mark-done; set-status Done sets doneAt", () => {
  const b = setup();
  try {
    const id = b.create("Ship me");
    assert.match(b.ok("claim", id, "--model", "sonnet · medium"), /^claimed [0-9a-f-]{36}$/);
    assert.deepEqual(b.j("list-in-progress").map((r) => r.id), [id]);
    assert.equal(b.ok("ship-card", id, "--commit", "1234567abcdef", "--branch", `team/${id}`, "--model", "m"), "shipped");
    const qa = b.j("list-qa");
    assert.equal(qa[0].commit, "1234567abcdef");
    assert.equal(qa[0].held, false);
    assert.equal(b.ok("mark-done", id), "done");
    assert.ok(b.j("get-card", id).doneAt);
    const other = b.create("Set by hand");
    b.ok("set-status", other, "Done");
    assert.ok(b.j("get-card", other).doneAt);
    assert.equal(b.run(["set-status", other, "Shipped"]).status, 2);
    assert.equal(b.run(["claim", "t-20990101-nope"]).status, 1);
  } finally { b.done(); }
});

test("claim: only a To Do ticket; a second claim exits 4 and writes nothing; the holder's own token passes", () => {
  const b = setup();
  try {
    const id = b.create("Claim me once");
    const token = b.claim(id, "--model", "m1");
    assert.equal(b.j("list-in-progress")[0].holder, token);
    const before = b.stored(id);
    for (const extra of [[], ["--token", "not-the-holder"]]) {
      const r = b.run(["claim", id, "--model", "m2", ...extra]);
      assert.equal(r.status, 4, r.stderr);
      assert.match(r.stderr, /claim refused: .* is In progress/);
    }
    assert.deepEqual(b.stored(id), before, "the ticket and its log are unchanged");
    assert.equal(b.claim(id, "--token", token), token, "a run resuming its own card");
    assert.equal(b.j("get-card", id).model, "m1");
    assert.equal(b.run(["claim", id, "--token"]).status, 2, "a missing token is a usage error, not a new claim");

    for (const status of ["Backlog", "QA", "Done"]) {
      const other = b.create(`Not claimable ${status}`, "--status", status);
      assert.equal(b.run(["claim", other]).status, 4, status);
      assert.equal(b.j("get-card", other).status, status);
    }
    const byHand = b.create("Set by hand");
    b.ok("set-status", byHand, "In progress");
    assert.equal(b.run(["claim", byHand]).status, 4, "In progress without a holder is taken too");
  } finally { b.done(); }
});

test("a ticket that leaves In progress is held by nobody", () => {
  const b = setup();
  try {
    const leave = {
      ship: ["ship-card", "ID", "--commit", "1234567"], hold: ["hold-card", "ID", "--branch", "review/x", "--reason", "r"],
      fail: ["fail-card", "ID", "--stage", "qa", "--reason", "r"], release: ["set-status", "ID", "To Do"],
    };
    for (const [name, args] of Object.entries(leave)) {
      const id = b.create(`Leaves by ${name}`);
      const token = b.claim(id);
      assert.match(b.stored(id)[0], /^holder: .*\nheartbeatAt: /m);
      b.ok(...args.map((x) => (x === "ID" ? id : x)));
      assert.doesNotMatch(b.stored(id)[0], /^(holder|heartbeatAt):/m, name);
      assert.equal(b.run(["touch", id, "--token", token]).status, 4, name);
    }
  } finally { b.done(); }
});

test("touch keeps a ticket from the sweep; a dead run is swept, whatever others write on the ticket", () => {
  const b = setup();
  try {
    const sweep = (id) => b.run(["sweep", id, "--max-age", "90"]);
    const live = b.create("Live run");
    const token = b.claim(live);
    b.age(live, 200, "heartbeatAt", "updatedAt");
    b.ok("touch", live, "--token", token);
    const before = b.stored(live);
    assert.equal(sweep(live).status, 4);
    assert.deepEqual(b.stored(live), before, "a refused sweep writes nothing");

    const dead = b.create("Dead run");
    b.claim(dead);
    b.age(dead, 91, "heartbeatAt");
    b.ok("comment", dead, "--by", "owner-agent", "looks fine to me");
    b.ok("comment", dead, "another run's words, also as pipeline");
    b.ok("set-props", dead, "--priority", "P0");
    assert.equal(b.run(["touch", dead, "--token", "somebody-else"]).status, 4);
    assert.ok(Date.now() - Date.parse(b.j("list-in-progress").find((r) => r.id === dead).lastEditedTime) > 90 * 60_000);
    assert.equal(sweep(dead).status, 0);
    assert.equal(b.j("get-card", dead).status, "To Do");
    assert.match(b.j("list-comments", dead).at(-1).text, /previous run died/);
    assert.equal(sweep(dead).status, 4, "swept once");

    // a ticket without a holder (claimed before tokens, or set by hand) goes by updatedAt
    const old = b.create("No holder");
    b.ok("set-status", old, "In progress");
    assert.equal(sweep(old).status, 4);
    b.age(old, 91, "updatedAt");
    assert.equal(sweep(old).status, 0);
    assert.equal(b.run(["sweep", live]).status, 2);
    assert.equal(b.run(["touch", live]).status, 2);
  } finally { b.done(); }
});

test("the pre-ship check: a run whose ticket was swept is refused, also after another run claimed it", () => {
  const b = setup();
  try {
    const id = b.create("Swept under a run");
    const first = b.claim(id);
    b.ok("touch", id, "--token", first);
    b.age(id, 91, "heartbeatAt");
    b.ok("sweep", id, "--max-age", "90");
    assert.equal(b.run(["touch", id, "--token", first]).status, 4, "swept");
    const second = b.claim(id);
    assert.notEqual(second, first);
    const before = b.stored(id);
    assert.equal(b.run(["touch", id, "--token", first]).status, 4, "claimed by another run");
    assert.equal(b.run(["claim", id, "--token", first]).status, 4);
    assert.deepEqual(b.stored(id), before, "the first run's calls change nothing for the second");
    b.ok("touch", id, "--token", second);
  } finally { b.done(); }
});

test("fail-card counts attempts up to maxAttempts, triage retry gives one more, backlog parks quietly", () => {
  const b = setup();
  try {
    const id = b.create("Flaky");
    const pm = b.file("pm.md", "tried X; failed at Y");
    assert.deepEqual(JSON.parse(b.ok("fail-card", id, "--stage", "verify", "--reason", "lint", "--postmortem-file", pm)), { attempts: 1, needsHuman: false, maxAttempts: 2 });
    assert.deepEqual(JSON.parse(b.ok("fail-card", id, "--stage", "qa", "--reason", "x", "--postmortem-file", pm)), { attempts: 2, needsHuman: true, maxAttempts: 2 });
    assert.deepEqual(b.j("list-needs-human").map((r) => [r.id, r.status, r.held]), [[id, "To Do", false]]);
    assert.equal(b.j("list-todo").length, 0);
    assert.equal(b.run(["triage-card", id, "--action", "retry"]).status, 2, "retry needs guidance");
    b.ok("triage-card", id, "--action", "retry", "--note-file", b.file("g.txt", "look at the reducer first"));
    const c = b.j("get-card", id);
    assert.deepEqual([c.status, c.needsOwner, c.attempts], ["To Do", false, 1]);
    assert.match(b.ok("get-spec", id), /## Triage guidance \(\d{4}-\d\d-\d\d\)\nlook at the reducer first/);
    b.ok("triage-card", id, "--action", "backlog", "--note-file", b.file("g2.txt", "not now"));
    assert.equal(b.j("get-card", id).status, "Backlog");
  } finally { b.done(); }
});

test("hold → the owner's decision: only `decide` writes it, only after the last hold counts, and never inside a run", () => {
  const b = setup();
  try {
    const id = b.create("Center the score");
    b.ok("claim", id, "--model", "m");
    b.ok("hold-card", id, "--branch", "review/center-the-score", "--note-file", b.file("why.txt", "touches an owner-only surface"));
    assert.equal(b.ok("held-decision", id), "null");
    assert.deepEqual(b.j("list-qa").map((r) => r.held), [true]);
    const [item] = b.j("inbox");
    assert.deepEqual([item.kind, item.ticket, item.state, item.why, item.look], ["held", id, "open", "touches an owner-only surface", "branch review/center-the-score"]);

    // words that look like an answer are not one, and nobody but `decide` writes as the owner
    b.ok("comment", id, "OWNER-DECISION:", "approved");
    for (const who of ["owner", "Owner "]) {
      const r = b.run(["comment", id, "--by", who, "--note-file", b.file("c.txt", "approved")]);
      assert.equal(r.status, 2, `--by ${who} is refused`);
      assert.match(r.stderr, /only `decide` writes as the owner/);
    }
    b.ok("comment", id, "--by", "owner-agent", "--note-file", b.file("c.txt", "approved"));
    b.ok("comment", id, "--by", "marketing", "--note-file", b.file("c.txt", "approved"));
    assert.deepEqual(b.j("list-comments", id).filter((c) => c.kind === "comment").map((c) => c.by), ["pipeline", "owner-agent", "marketing"]);
    assert.equal(b.ok("held-decision", id), "null");

    // inside a pipeline run decide refuses
    const note = b.file("n.txt", "make it 2px lower");
    const refused = b.run(["decide", id, "changes", "--note-file", note], { TEAM_PIPELINE_RUN: "1" });
    assert.equal(refused.status, 1);
    assert.equal(b.ok("held-decision", id), "null");
    assert.equal(b.run(["decide", id, "changes"]).status, 2, "changes need his words");

    const d = JSON.parse(b.ok("decide", item.id, "answer", "--note-file", note));
    assert.deepEqual([d.ticket, d.decision, d.status, d.closed], [id, "changes", "To Do", [item.id]]);
    const hd = JSON.parse(b.ok("held-decision", id));
    assert.deepEqual([hd.decision, hd.note], ["changes", "make it 2px lower"]);
    assert.deepEqual(b.j("inbox"), []);
    assert.equal(b.j("inbox", "--all")[0].answer.note, "make it 2px lower");
    assert.equal(b.j("inbox", "--all")[0].answer.decision, "changes", "the item records the same word as the log line");
    assert.match(b.ok("get-spec", id), /## Owner decision \(\d{4}-\d\d-\d\d\)\nchanges — make it 2px lower/);
    assert.deepEqual(b.j("list-todo").map((r) => r.id), [id], "back in the queue");

    // held again: the earlier answer no longer counts
    b.ok("hold-card", id, "--branch", "review/center-the-score", "--note-file", b.file("why2.txt", "round 3"));
    assert.equal(b.ok("held-decision", id), "null");
    b.ok("decide", id, "approved");
    assert.equal(JSON.parse(b.ok("held-decision", id)).decision, "approved");
    const log = b.j("list-comments", id).map((c) => c.kind);
    assert.deepEqual(log.filter((k) => ["hold", "decision"].includes(k)), ["hold", "decision", "hold", "decision"]);
  } finally { b.done(); }
});

test("decide --backlog drops: Backlog, paused, attempts kept, item closed as dropped, never an answer to resume", () => {
  const b = setup();
  try {
    const held = b.create("Maybe");
    b.ok("claim", held);
    b.ok("hold-card", held, "--branch", "review/maybe", "--reason", "taste");
    // an earlier answer, a failed attempt, then held again and dropped: nothing of it may come back as something to resume
    b.ok("decide", held, "changes", "--note-file", b.file("c1.txt", "smaller"));
    b.ok("claim", held);
    b.ok("fail-card", held, "--stage", "verify", "--reason", "lint");
    b.ok("claim", held);
    b.ok("hold-card", held, "--branch", "review/maybe", "--reason", "taste again");
    const [item] = b.j("inbox");
    const d = JSON.parse(b.ok("decide", held, "answer", "--backlog", "--note-file", b.file("d.txt", "drop it")));
    assert.deepEqual([d.decision, d.status, d.closed], ["dropped", "Backlog", [item.id]]);
    const c = b.j("get-card", held);
    assert.deepEqual([c.status, c.needsOwner, c.paused, c.attempts], ["Backlog", false, true, 1]);
    const log = b.j("list-comments", held).filter((l) => l.kind === "decision");
    assert.deepEqual(log.at(-1).text, "dropped — drop it");
    assert.equal(b.ok("held-decision", held), "null");
    const answered = b.j("inbox", "--all").find((i) => i.id === item.id);
    assert.deepEqual([answered.state, answered.answer.decision, answered.answer.note], ["answered", "dropped", "drop it"]);
    assert.doesNotMatch(b.ok("get-spec", held), /drop it/, "the spec never tells a later build to drop it");
    assert.deepEqual(b.j("list-todo"), []);
    assert.deepEqual(b.j("find-cards", "--releasable"), [], "a dropped ticket is not released by rule");
    // `changes --backlog` (PIPELINE.md's "not now") is the same drop; his later yes releases it with his words
    const other = b.create("Not now");
    b.ok("decide", other, "changes", "--backlog", "--note-file", b.file("d2.txt", "not now"));
    assert.equal(b.j("get-card", other).paused, true);
    const back = JSON.parse(b.ok("decide", other, "changes", "--note-file", b.file("d3.txt", "ok, do it, blue not red")));
    assert.deepEqual([back.decision, back.status], ["changes", "To Do"]);
    const o = b.j("get-card", other);
    assert.deepEqual([o.paused, o.needsOwner, o.attempts], [false, false, 0]);
    assert.match(b.ok("get-spec", other), /## Owner decision \(\d{4}-\d\d-\d\d\)\nchanges — ok, do it, blue not red/);
    assert.doesNotMatch(b.ok("get-spec", other), /not now/);
    assert.deepEqual(b.j("list-todo").map((r) => r.id), [other]);
  } finally { b.done(); }
});

test("decide on a question waiting in Backlog: approved, changes and answer release it to To Do; --backlog keeps it", () => {
  const b = setup();
  try {
    const q = (t) => b.create(t, "--status", "Backlog", "--needs-owner", "true", "--source", "owner agent 2026-12-07");
    const yes = q("[owner · question] Add a dark mode toggle");
    b.ok("comment", yes, "--by", "owner-agent", "Should we?", "--mention");
    assert.equal(b.j("inbox").length, 1);
    const r = JSON.parse(b.ok("decide", yes, "approved"));
    assert.deepEqual([r.decision, r.status], ["approved", "To Do"]);
    assert.deepEqual([b.j("get-card", yes).needsOwner, b.j("inbox").length], [false, 0]);
    assert.deepEqual(b.j("list-todo").map((x) => x.id), [yes]);

    for (const word of ["changes", "answer"]) {
      const id = q(`Question ${word}`);
      const d = JSON.parse(b.ok("decide", id, word, "--note-file", b.file(`${word}.txt`, `yes, but only on the profile page (${word})`)));
      assert.deepEqual([d.decision, d.status], [word, "To Do"], word);
      assert.equal(b.j("get-card", id).needsOwner, false);
      assert.match(b.ok("get-spec", id), new RegExp(`## Owner decision \\(\\d{4}-\\d\\d-\\d\\d\\)\\n${word} — yes, but only on the profile page`));
    }
    const kept = q("Question kept");
    const k = JSON.parse(b.ok("decide", kept, "answer", "--backlog", "--note-file", b.file("k.txt", "not now")));
    assert.deepEqual([k.decision, k.status], ["dropped", "Backlog"]);
    assert.deepEqual([b.j("get-card", kept).needsOwner, b.j("get-card", kept).paused], [false, true]);
  } finally { b.done(); }
});

test("find-cards --releasable: plain Backlog tickets the owner agent may release, oldest first", () => {
  const b = setup();
  try {
    const bl = (title, ...f) => b.create(title, "--status", "Backlog", ...f);
    const newer = bl("Newer idea", "--created-at", "2026-12-05T10:00:00Z");
    const older = bl("Older idea", "--created-at", "2026-12-01T10:00:00Z");
    bl("Paused idea", "--paused");
    bl("Asked idea", "--needs-owner", "true");
    bl("Tried idea", "--attempts", "1");
    bl("[owner · question] Ask him");
    bl("[declined] Not this");
    // a ticket otherwise releasable, with one line of each kind in its log (written straight into the store)
    for (const kind of ["decision", "triage", "fail", "hold"]) {
      const id = bl(`Logged ${kind}`);
      appendFileSync(path.join(b.env.BOARD_DIR, "tickets", `${id}.log.jsonl`), JSON.stringify({ at: "2026-12-06T00:00:00Z", by: "pipeline", kind, text: "x" }) + "\n");
    }
    const triaged = bl("Triaged idea");
    b.ok("triage-card", triaged, "--action", "backlog", "--note-file", b.file("t.txt", "later"));
    b.create("A To Do ticket");
    const commented = bl("Commented idea", "--created-at", "2026-12-03T10:00:00Z");
    b.ok("comment", commented, "--by", "marketing", "context only");
    assert.deepEqual(b.j("find-cards", "--releasable").map((r) => r.id), [older, commented, newer]);
    assert.deepEqual(b.j("find-cards", "--releasable", "--title", "older").map((r) => r.id), [older]);
  } finally { b.done(); }
});

test("decide --drop-rule records his drop of one rule and nothing else: no follow-up, not inside a run, not for an unknown ref", () => {
  const b = setup();
  try {
    const id = b.create("Add a rule from the owner's answers", "--source", "owner feedback 2026-12-24");
    const other = b.create("Another ticket");
    b.ok("ship-card", id, "--commit", "abcdef1234567");
    const ref = "t-20261220-share@2026-12-23T10:00:00.000Z";
    const rule = { rule: "Short copy.", file: "docs/team/OWNER_PROFILE.md" };
    const feedbackPath = path.join(b.env.BOARD_DIR, "inbox/feedback.json");
    mkdirSync(path.dirname(feedbackPath), { recursive: true });
    writeFileSync(feedbackPath, JSON.stringify({ cursor: "2026-12-23T11:00:00.000Z", rules: [{ at: "2026-12-23T12:00:00.000Z", ...rule, ticket: id, ref }] }));
    const note = b.file("d.txt", "drop that one");
    const decide = (ticket, word, dropped, ...more) => ["decide", ticket, word, "--note-file", note, "--drop-rule", dropped, ...more];
    const logFile = path.join(b.env.BOARD_DIR, `tickets/${id}.log.jsonl`);
    const before = [readFileSync(feedbackPath, "utf8"), readFileSync(logFile, "utf8")];

    const inRun = b.run(decide(id, "answer", ref), { TEAM_PIPELINE_RUN: "1" });
    assert.equal(inRun.status, 1);
    assert.match(inRun.stderr, /never run inside a pipeline run/);
    for (const args of [decide(id, "answer", "t-20261220-none@2026-12-23T10:00:00.000Z"), decide(other, "answer", ref)]) {
      const r = b.run(args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no rule .* was filed on/);
    }
    assert.equal(b.run(decide(id, "changes", ref)).status, 2);
    assert.equal(b.run(decide(id, "answer", ref, "--backlog")).status, 2);
    assert.deepEqual([readFileSync(feedbackPath, "utf8"), readFileSync(logFile, "utf8")], before, "a refusal writes nothing");

    assert.deepEqual(b.j(...decide(id, "answer", ref)), { ticket: id, decision: "answer", droppedRule: ref });
    const line = JSON.parse(readFileSync(logFile, "utf8").trim().split("\n").at(-1));
    assert.deepEqual([line.kind, line.by, line.decision, line.note, line.dropRule], ["decision", "owner", "answer", "drop that one", ref]);
    const drops = b.board("inbox/feedback.json").drops;
    assert.deepEqual(drops, [{ ref, ...rule, at: line.at, note: "drop that one", ticket: null }]);
    assert.equal(b.j("get-card", id).status, "QA");
    assert.equal(b.board("tickets/index.json").tickets.length, 2, "no follow-up ticket");
    b.ok(...decide(id, "answer", ref));
    assert.equal(b.board("inbox/feedback.json").drops.length, 1, "a second time adds no second drop");
  } finally { b.done(); }
});

test("decide: changes on shipped work files a follow-up; an item without a ticket is just answered", () => {
  const b = setup();
  try {
    const ask = b.file("ask.json", JSON.stringify({ kind: "decision", division: "marketing", title: "Try a new channel?", why: "Needs your yes." }));
    assert.equal(spawnSync(process.execPath, [fileURLToPath(new URL("./notify.mjs", import.meta.url)), "needs-you", ask], { encoding: "utf8", env: b.env }).status, 0);
    const [lone] = b.j("inbox");
    assert.deepEqual(JSON.parse(b.ok("decide", lone.id, "answer", "--backlog", "--note-file", b.file("l.txt", "not now"))), { item: lone.id, ticket: null, decision: "dropped" });
    assert.equal(b.j("inbox", "--all")[0].answer.decision, "dropped");

    const shipped = b.create("Shipped thing", "--category", "frontend", "--priority", "P1");
    b.ok("ship-card", shipped, "--commit", "aaaaaaa1");
    const r = JSON.parse(b.ok("decide", shipped, "changes", "--note-file", b.file("e.txt", "the button is too big")));
    assert.ok(r.followUp);
    const f = b.j("get-card", r.followUp);
    assert.deepEqual([f.title, f.status, f.category, f.priority], ["Follow-up: Shipped thing", "To Do", "frontend", "P1"]);
    assert.match(f.body, /the button is too big/);
    assert.equal(b.j("get-card", shipped).status, "QA", "the shipped ticket stays where it is");
  } finally { b.done(); }
});

test("attach and get-spec: a checker's findings.json lands where the brief and verify --from read it; images in the body", () => {
  const b = setup();
  try {
    const findings = b.file("findings.json", JSON.stringify({ findings: [{ id: "UI-1" }] }));
    const png = b.file("shot.png", "PNGDATA");
    const body = b.file("body2.md", `## Goal\nFix it\n![phone](${png})\n`);
    const id = JSON.parse(b.ok("create-card", "[ui-check] Fix it", "--body-file", body, "--source", "ui-check fp:k1,k2 ids:UI-1 run:r9", "--target", "main", "--attach", findings)).id;
    assert.deepEqual(b.j("get-card", id).files.sort(), ["findings.json", "shot.png"]);
    const extra = b.file("notes.txt", "more");
    assert.equal(b.j("attach", id, extra).file, "notes.txt");
    const spec = b.ok("get-spec", id);
    const local = path.join(b.dir, "att", id);
    assert.match(spec, new RegExp(`\\[Image attached: ${local.replace(/[\\/.]/g, ".")}.shot\\.png\\]`));
    const ff = findingsFileFrom(spec);
    assert.equal(ff, path.join(local, "findings.json"));
    assert.deepEqual(JSON.parse(readFileSync(ff, "utf8")), { findings: [{ id: "UI-1" }] });
    assert.ok(existsSync(path.join(local, "notes.txt")));
    assert.deepEqual(b.j("find-cards", "--source-fp", "k2").map((c) => c.id), [id]);
    assert.deepEqual(b.j("find-cards", "--title", "fix IT").map((c) => c.id), [id]);
    assert.deepEqual(b.j("find-cards", "--source-fp", "k9"), []);
    const big = b.file("big.bin", "x".repeat((1 << 20) + 1));
    assert.equal(b.run(["attach", id, big]).status, 2);
  } finally { b.done(); }
});

test("set-props --needs-human and comment --mention open one inbox item; pause stops the queue", () => {
  const b = setup();
  try {
    const id = b.create("Relay fix");
    b.ok("ship-card", id, "--commit", "bbbbbbb2", "--target", "main", "--pr", "https://github.com/o/r/pull/5");
    b.ok("set-props", id, "--needs-human", "--target", "main");
    const items = b.j("inbox");
    assert.equal(items.length, 1);
    assert.match(items[0].why, /relay change — PR to main/);
    b.ok("comment", id, "⚠️ production did not check out", "--mention");
    assert.equal(b.j("inbox").length, 1, "the same ticket keeps one open item");
    assert.match(b.j("inbox")[0].why, /production did not check out/);
    b.ok("mark-done", id);
    assert.deepEqual(b.j("inbox"), [], "in production closes it");
    assert.equal(b.ok("check-pause"), "RUNNING");
    b.ok("pause");
    const r = b.run(["check-pause"]);
    assert.deepEqual([r.status, r.stdout.trim()], [3, "PAUSED"]);
    b.ok("resume");
    assert.equal(b.ok("check-pause"), "RUNNING");
    b.ok("archive-card", id);
    assert.equal(b.board("tickets/index.json").tickets.length, 0);
  } finally { b.done(); }
});

test("tickets/index.json: every ticket not Done, then the 200 newest Done by doneAt; the commands still read every ticket", () => {
  const b = setup();
  try {
    const files = {};
    const put = (id, meta) => { files[`tickets/${id}.md`] = serializeTicket({ id, title: id, priority: "P2", category: "docs", createdAt: "2026-01-01T00:00:00.000Z", ...meta }, "## Goal\nx\n"); };
    const DONE = DONE_INDEXED + 5;
    for (let i = 0; i < DONE; i++) {
      // created in reverse order of shipping, so doneAt (not createdAt) has to decide
      const day = new Date(Date.UTC(2026, 0, 2) + i * 3600_000).toISOString();
      put(`t-20260101-done-${String(i).padStart(3, "0")}`, { status: "Done", createdAt: new Date(Date.UTC(2026, 0, 1) - i * 1000).toISOString(), doneAt: day, updatedAt: day });
    }
    put("t-20250101-old-todo", { status: "To Do", createdAt: "2025-01-01T00:00:00.000Z" });
    put("t-20250102-old-backlog", { status: "Backlog", createdAt: "2025-01-02T00:00:00.000Z" });
    put("t-20250103-archived", { status: "To Do", archived: true });
    const out = withIndexes(files, "2026-12-07T00:00:00.000Z");
    const idx = JSON.parse(out["tickets/index.json"]);
    assert.equal(idx.tickets.length, 2 + DONE_INDEXED);
    assert.deepEqual(idx.tickets.slice(0, 2).map((t) => t.id), ["t-20250101-old-todo", "t-20250102-old-backlog"]);
    const done = idx.tickets.slice(2);
    assert.equal(done[0].id, `t-20260101-done-${DONE - 1}`, "newest Done first");
    assert.equal(done.at(-1).id, "t-20260101-done-005");
    assert.ok(done.every((t, i) => i === 0 || t.doneAt <= done[i - 1].doneAt));
    assert.ok(!idx.tickets.some((t) => t.id === "t-20260101-done-000" || t.archived));

    // the store as withIndexes left it: the commands read the ticket files, so the 5 oldest Done are still there
    for (const [p, v] of Object.entries(out)) { const f = path.join(b.env.BOARD_DIR, ...p.split("/")); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, v); }
    assert.equal(b.j("get-card", "t-20260101-done-000").status, "Done");
    assert.equal(b.j("list-done-since", "2026-01-01T00:00:00Z").length, DONE);
    assert.equal(b.j("find-cards", "--status", "Done").length, DONE);
    // a write rebuilds the index with the same cap
    b.ok("comment", "t-20250101-old-todo", "still here");
    assert.equal(b.board("tickets/index.json").tickets.length, 2 + DONE_INDEXED);
  } finally { b.done(); }
});

const PNG_HEAD = Buffer.from("89504e470d0a1a0a", "hex");

test("an image manifest publishes nothing but real pictures from its own directory", () => {
  const b = setup();
  try {
    const id = b.create("Move the score");
    const dir = path.join(b.dir, "shots");
    mkdirSync(dir);
    b.file("secret.env", "TOKEN=1"); b.file("outside.png", Buffer.concat([PNG_HEAD, Buffer.from("x")]));
    writeFileSync(path.join(dir, "text.png"), "TOKEN=1");
    symlinkSync(path.join(b.dir, "outside.png"), path.join(dir, "link.png"));
    symlinkSync(b.dir, path.join(dir, "up"));
    mkdirSync(path.join(dir, "folder.png"));
    writeFileSync(path.join(dir, "ok.jpg"), Buffer.from("ffd8ffe000", "hex"));
    const hold = (file) => { writeFileSync(path.join(dir, "images.json"), JSON.stringify([{ file, caption: "x" }])); return b.run(["hold-card", id, "--branch", "review/x", "--reason", "taste", "--images", path.join(dir, "images.json")]); };
    for (const [file, says] of [["text.png", /does not hold a png or jpg picture/], ["link.png", /is a link/], ["folder.png", /not a regular file/], ["../outside.png", /is outside/], [path.join(b.dir, "outside.png"), /is outside/], ["up/outside.png", /is outside/], ["../secret.env", /is outside/]]) {
      const r = hold(file);
      assert.equal(r.status, 2, file);
      assert.match(r.stderr, says);
    }
    assert.deepEqual(b.j("get-card", id).files, []);
    assert.equal(hold("ok.jpg").status, 0);
    assert.deepEqual(b.j("get-card", id).files, ["ok.jpg"]);
  } finally { b.done(); }
});

test("hold-card takes pictures or the reason there are none; the limits refuse the hold; Done deletes the images only", () => {
  const b = setup();
  try {
    const id = b.create("Move the score");
    b.ok("attach", id, b.file("findings.json", "{}"));
    const shots = (n, bytes = 100) => b.file("images.json", JSON.stringify(Array.from({ length: n }, (_, i) => {
      writeFileSync(path.join(b.dir, `s${i}.png`), Buffer.concat([PNG_HEAD, Buffer.alloc(bytes - PNG_HEAD.length, i + 1)]));
      return { file: `s${i}.png`, caption: `Step ${i + 1}` };
    })));
    const hold = (...flags) => b.run(["hold-card", id, "--branch", "review/move-the-score", "--reason", "taste", ...flags]);
    const stored = () => b.j("get-card", id).files.sort();

    for (const [manifest, says] of [[() => shots(5), /5 images given, at most 4/], [() => shots(1, 300_000), /s0\.png is 300 KB, it must be under 300 KB/], [() => b.file("none.json", "[]"), /no image given/], [() => b.file("bad.json", JSON.stringify([{ file: "findings.json", caption: "x" }])), /not a png or jpg/]]) {
      const r = hold("--images", manifest());
      assert.equal(r.status, 2);
      assert.match(r.stderr, says);
    }
    assert.deepEqual([b.j("get-card", id).status, stored(), b.j("inbox")], ["To Do", ["findings.json"], []], "a refused hold writes nothing");

    assert.equal(hold("--images", shots(2)).status, 0);
    assert.deepEqual(stored(), ["findings.json", "s0.png", "s1.png"]);
    assert.deepEqual(b.j("inbox")[0].images, [{ name: "s0.png", caption: "Step 1" }, { name: "s1.png", caption: "Step 2" }]);
    // held again without pictures, with a reason: the item no longer lists the old ones
    assert.equal(hold("--no-image-file", b.file("why-not.txt", "the screen needs a live opponent")).status, 0);
    const [item] = b.j("inbox");
    assert.deepEqual([item.images, item.noImage], [undefined, "the screen needs a live opponent"]);

    b.ok("mark-done", id);
    assert.deepEqual(stored(), ["findings.json"]);
    assert.ok(!existsSync(path.join(b.env.BOARD_DIR, "tickets", `${id}.files`, "s0.png")));
    const other = b.create("Set by hand", "--attach", path.join(b.dir, "s0.png"));
    b.ok("set-status", other, "Done");
    assert.deepEqual(b.j("get-card", other).files, []);
  } finally { b.done(); }
});
