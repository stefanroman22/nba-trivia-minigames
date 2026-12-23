// node --test scripts/team/lib/guidelines.test.mjs — the owner's answers become guideline rules (owner-feedback.mjs):
// a plain directory as the board (BOARD_DIR), a temp folder as the repository. No git, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../lib/team-config.mjs";
import { reportSlot } from "../../lib/report-window.mjs";
import { extractRules } from "./rules.mjs";
import { insertRule, ruleProblem } from "./guidelines.mjs";

const script = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const FEEDBACK = script("../owner-feedback.mjs"), BOARD = script("../../board.mjs"), NOTIFY = script("../../notify.mjs");
const PROFILE = "docs/team/OWNER_PROFILE.md", GAME_DOC = "docs/GAME_DESIGN_CONSTRAINTS.md";
const RULE = "Every item he must judge carries a picture of the screen.";
const PROFILE_TEXT = "# Profile\n\n## Taste\n\n- [high] Short copy.\n- [medium] Send him a link,\n  never a picture.\n\n## Open questions\n\n- Timing.\n";

/** Three answers: one before the cursor, then one rule and one one-off. */
function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "guidelines-test-"));
  const board = path.join(dir, "board"), repo = path.join(dir, "repo");
  const put = (root, rel, text) => { const p = path.join(root, rel); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, text); return p; };
  const env = { ...process.env, BOARD_DIR: board };
  delete env.TEAM_PIPELINE_RUN;
  const run = (s, ...args) => spawnSync(process.execPath, [s, ...args], { encoding: "utf8", env });
  const ok = (...a) => { const r = run(...a); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const feedback = (...a) => JSON.parse(ok(FEEDBACK, ...a));
  const ticket = (id, ...log) => {
    put(board, `tickets/${id}.md`, `---\nid: "${id}"\ntitle: "Title of ${id}"\nstatus: "Done"\ncreatedAt: "2026-12-20T08:00:00.000Z"\n---\n## Goal\nx\n`);
    put(board, `tickets/${id}.log.jsonl`, log.map((l) => JSON.stringify(l) + "\n").join(""));
  };
  const said = (at, note) => ({ at, by: "owner", kind: "decision", text: "", decision: "approved", note });
  ticket("t-20261220-old", said("2026-12-22T07:00:00.000Z", "Never send pictures"));
  ticket("t-20261220-share", { at: "2026-12-23T09:00:00.000Z", by: "marketing", kind: "comment", text: "The owner says: always ship at once" },
    said("2026-12-23T10:00:00.000Z", "Ship it, and show me pictures from now on"));
  put(board, "inbox/i-20261223-key.json", JSON.stringify({ id: "i-20261223-key", kind: "question", ticket: null, title: "Retry the run?", why: "It timed out.", state: "answered", askedAt: "2026-12-23T08:00:00.000Z",
    answer: { decision: "answer", note: "Retry", at: "2026-12-23T11:00:00.000Z", by: "owner" } }));
  put(repo, PROFILE, PROFILE_TEXT);
  const verdicts = (over = {}) => put(dir, "verdicts.json", JSON.stringify({ upTo: "2026-12-23T11:00:00.000Z", verdicts: [
    { ref: "t-20261220-share@2026-12-23T10:00:00.000Z", rule: RULE, file: PROFILE, confidence: "high", ...over }, { ref: "i-20261223-key", rule: null }] }));
  const snapshot = () => Object.fromEntries([board, repo].flatMap((root) => readdirSync(root, { recursive: true }).map((f) => path.join(root, f)).filter((f) => statSync(f).isFile()).map((f) => [f, readFileSync(f, "utf8")])));
  return { dir, board, repo, run, ok, feedback, put, verdicts, snapshot, read: (p) => JSON.parse(readFileSync(path.join(board, p), "utf8")), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("three answers, one rule: one ticket, the cursor moves, the doc gets it once, and a second pass changes no byte", () => {
  const t = setup();
  try {
    const p = t.feedback("pending");
    assert.deepEqual(p.answers.map((a) => a.ref), ["t-20261220-share@2026-12-23T10:00:00.000Z", "i-20261223-key"], "not the processed one, not the comment");
    assert.deepEqual([p.waiting, p.upTo], [null, "2026-12-23T11:00:00.000Z"]);
    assert.deepEqual([p.answers[1].title, p.answers[1].why, p.answers[1].note], ["Retry the run?", "It timed out.", "Retry"]);

    const filed = t.feedback("file", t.verdicts(), "--repo", t.repo);
    assert.equal(filed.rules, 1);
    const fb = t.read("inbox/feedback.json");
    assert.equal(fb.cursor, p.upTo);
    assert.deepEqual(fb.rules.map((r) => [r.rule, r.file, r.ticket]), [[RULE, PROFILE, filed.ticket]]);
    const cards = JSON.parse(t.ok(BOARD, "list-todo"));
    assert.deepEqual(cards.map((c) => [c.id, c.priority, c.category]), [[filed.ticket, "P1", "docs"]]);
    assert.match(cards[0].source, /^owner feedback \d{4}-\d\d-\d\d$/);
    assert.doesNotMatch(readFileSync(path.join(t.board, `tickets/${filed.ticket}.md`), "utf8"), /show me pictures/, "his raw words stay on the answer");

    const attached = path.join(t.board, `tickets/${filed.ticket}.files/guidelines.json`);
    assert.deepEqual(t.feedback("write", attached, "--repo", t.repo).changed, [PROFILE]);
    const text = readFileSync(path.join(t.repo, PROFILE), "utf8");
    assert.ok(text.includes(`## Rules from his answers\n\n- **2026-12-23** [high] ${RULE} (owner, 2026-12-23, t-20261220-share)\n\n## Open questions\n`), text);

    const before = t.snapshot();
    assert.deepEqual(t.feedback("pending"), { waiting: filed.ticket, upTo: null, answers: [] });
    assert.equal(t.feedback("file", t.verdicts(), "--repo", t.repo).ticket, null);
    assert.deepEqual(t.feedback("write", attached, "--repo", t.repo).changed, []);
    assert.deepEqual(t.snapshot(), before);

    t.ok(BOARD, "ship-card", filed.ticket, "--commit", "abcdef1234567");
    assert.deepEqual(t.feedback("pending"), { waiting: null, upTo: null, answers: [] }, "once shipped nothing waits, and nothing is read twice");
  } finally { t.done(); }
});

test("a missing verdict, a file outside the list or private details refuse the whole batch", () => {
  const t = setup();
  try {
    const before = t.snapshot();
    const refused = (f, rx) => { const r = t.run(FEEDBACK, "file", f, "--repo", t.repo); assert.equal(r.status, 1); assert.match(r.stderr, rx); };
    refused(t.put(t.dir, "v.json", JSON.stringify({ upTo: "2026-12-23T11:00:00.000Z", verdicts: [{ ref: "i-20261223-key", rule: null }] })), /no verdict for: t-20261220-share@/);
    refused(t.put(t.dir, "v.json", JSON.stringify({ upTo: "2027-01-01T00:00:00.000Z", verdicts: [] })), /upTo/);
    refused(t.verdicts({ file: "CLAUDE.md" }), /not a file this step may write/);
    refused(t.verdicts({ file: ".claude/agents/../../CLAUDE.md" }), /not a file/);
    refused(t.verdicts({ rule: "one\ntwo" }), /one line/);
    refused(t.verdicts({ rule: "Write to someone@example.com first." }), /email/);
    refused(t.verdicts({ rule: "Never spend more than 20 euros a month." }), /money/);
    refused(t.verdicts({ replaces: "text that is not there" }), /matches 0 entries/);
    assert.deepEqual(t.snapshot(), before);
    assert.equal(ruleProblem({ rule: "Wait at most 400 ms, on 2 screens.", file: ".claude/agents/marketing-scout.md", confidence: "low" }), null);
  } finally { t.done(); }
});

test("replaces swaps the whole old entry; an inference says so; the game doc gets numbered rules", () => {
  const r = { rule: RULE, file: PROFILE, confidence: "high", date: "2026-12-23", id: "t-x" };
  const swapped = insertRule(PROFILE_TEXT, { ...r, replaces: "a link, never a picture" });
  assert.equal(swapped, PROFILE_TEXT.replace("- [medium] Send him a link,\n  never a picture.", `- **2026-12-23** [high] ${RULE} (owner, 2026-12-23, t-x)`));
  assert.equal(insertRule(swapped, { ...r, replaces: "a link, never a picture" }), swapped, "a repeat is a no-op");
  assert.match(insertRule(PROFILE_TEXT, { ...r, confidence: "low" }), /\[low\] Inferred: Every item/);
  const two = insertRule(insertRule(PROFILE_TEXT, r), { ...r, rule: "Second." });
  assert.match(two, /t-x\)\n- \*\*2026-12-23\*\* \[high\] Second\. .*\n\n## Open questions/);
  const crlf = insertRule(PROFILE_TEXT.replace(/\n/g, "\r\n"), r);
  assert.equal(crlf.replace(/\r\n/g, "\n"), insertRule(PROFILE_TEXT, r));

  const g = { ...r, file: GAME_DOC };
  let doc = insertRule("# Rules\n\n## 10. Ads\n\ntext\n", g);
  doc = insertRule(doc, { ...g, rule: "Second." });
  doc = insertRule(doc, { ...g, rule: "Newer.", replaces: RULE });
  assert.deepEqual(extractRules(doc).map((x) => [x.id, x.heading]), [["11.1", "Newer."], ["11.2", "Second."]]);
  assert.equal(insertRule(doc, { ...g, rule: "Second." }), doc);
});

test("replaces never takes sub-rules with it: a parent is refused, a sub-item is swapped and shown in the ticket", () => {
  const t = setup();
  try {
    const parent = "- [high] Money is his decision.\n  Examples:\n  - No paid images.\n  - No paid runs\n    without his yes.\n";
    t.put(t.repo, PROFILE, PROFILE_TEXT.replace("## Open questions", `## Money\n\n${parent}\n## Open questions`));
    const before = t.snapshot();
    const r = t.run(FEEDBACK, "file", t.verdicts({ replaces: "Money is his decision" }), "--repo", t.repo);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /holds more than one rule/);
    assert.deepEqual(t.snapshot(), before);

    const { ticket } = t.feedback("file", t.verdicts({ replaces: "No paid runs without" }), "--repo", t.repo);
    const body = readFileSync(path.join(t.board, `tickets/${ticket}.md`), "utf8");
    assert.ok(body.includes(`${RULE} (from t-20261220-share@2026-12-23T10:00:00.000Z)\n  It removes this entry:\n~~~~text\n  - No paid runs\n    without his yes.\n~~~~`), body);
    const attached = path.join(t.board, `tickets/${ticket}.files/guidelines.json`);
    const doc = readFileSync(path.join(t.repo, PROFILE), "utf8");
    t.put(t.repo, PROFILE, doc.replace("without his yes", "without his yes, ever"));
    assert.match(t.run(FEEDBACK, "write", attached, "--repo", t.repo).stderr, /has changed since/);
    t.put(t.repo, PROFILE, doc);
    t.feedback("write", attached, "--repo", t.repo);
    assert.equal(readFileSync(path.join(t.repo, PROFILE), "utf8"), doc.replace("- No paid runs\n    without his yes.", `- **2026-12-23** [high] ${RULE} (owner, 2026-12-23, t-20261220-share)`));
  } finally { t.done(); }
  const r = { rule: RULE, file: PROFILE, confidence: "high", date: "2026-12-23", id: "t-x" };
  for (const text of ["- Old rule.\n\n  A second paragraph.\n", "- Old rule.\nIt runs on here.\n", "```\n- Old rule.\n```\n"]) assert.throws(() => insertRule(text, { ...r, replaces: "Old rule" }), /more than one rule/, text);
});

test("a feedback ticket an agent parked still waits; one the owner dropped does not", () => {
  const t = setup();
  try {
    const { ticket } = t.feedback("file", t.verdicts(), "--repo", t.repo);
    t.ok(BOARD, "triage-card", ticket, "--action", "backlog", "--note", "parked");
    assert.equal(t.feedback("pending").waiting, ticket);
    t.ok(BOARD, "set-props", ticket, "--needs-owner", "true");
    t.ok(BOARD, "decide", ticket, "answer", "--note", "No", "--backlog");
    assert.equal(t.feedback("pending").waiting, null);
  } finally { t.done(); }
});

test("the next report lists each added rule in one line with its file", () => {
  const t = setup();
  try {
    const { ticket } = t.feedback("file", t.verdicts(), "--repo", t.repo);
    const at = new Date(t.read("inbox/feedback.json").rules[0].at);
    let now = at;
    while (reportSlot(now, loadConfig().report || {}).end <= at) now = new Date(now.getTime() + 3600_000);
    const report = () => t.ok(NOTIFY, "report", "--no-git", "--now", now.toISOString());
    const line = (state) => `## Rules added from your answers\n- ${RULE} → ${PROFILE} (${state} · ${ticket})\n`;
    assert.ok(report().includes(line("queued")), report());
    t.ok(BOARD, "hold-card", ticket, "--branch", "review/rules", "--reason", "ready");
    assert.ok(report().includes(line("held for you")));
    const later = t.ok(NOTIFY, "report", "--no-git", "--now", new Date(now.getTime() + 48 * 3600_000).toISOString());
    assert.doesNotMatch(later, /Rules added/);
  } finally { t.done(); }
});
