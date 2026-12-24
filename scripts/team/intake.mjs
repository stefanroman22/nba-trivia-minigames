#!/usr/bin/env node
// v2 intake node (design §4): pause check, resume of this machine's unfinished cards, stale sweep, the owner's
// decisions since the last intake (logged; `board.mjs decide` already put his tickets back), the To Do queue, then the
// lane picker. Board I/O through scripts/board.mjs (docs/team/BOARD.md). Writes
// .team/run/<slug>/card.json per pick and prints
//   { picks: [{ slug, id, title, tier, budgetMin, laneKeys, category, priority, resumed, stage }], leftTodo, remainingMin }
// Usage: node scripts/team/intake.mjs --remaining <min> [--only <ticketId>] [--running <slug,...>] [--lanes 2]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadConfig, loadEnvTeam } from "../lib/team-config.mjs";
import { tierBudget, areasOf, laneKeys, pickNext } from "./lib/budget.mjs";
import { runDir, writeJson, readJson, readState, writeState, slugFor, RUN_ROOT } from "./lib/state.mjs";
import { checkFields } from "./lib/check-card.mjs";

loadEnvTeam();
const argv = process.argv.slice(2);
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const remainingMin = Number(arg("--remaining", "90"));
const only = arg("--only") || process.env.TEAM_ONLY || null;
const lanes = Number(arg("--lanes", "2"));
const running = (arg("--running", "") || "").split(",").map((s) => s.trim()).filter(Boolean);

const node = (script, ...args) => execFileSync(process.execPath, [resolve(ROOT, script), ...args], { encoding: "utf8", cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }).trim();
const board = (...args) => node("scripts/board.mjs", ...args);
const boardStatus = (...args) => { try { board(...args); return 0; } catch (e) { return e.status ?? 1; } };
const TEAM_DIR = resolve(ROOT, ".team");
mkdirSync(TEAM_DIR, { recursive: true });
/** Does review/<slug> hold work (a commit dev lacks)? A fetch that fails counts as work: the held path then stops at
 *  the worktree step with a clear error instead of rebuilding from nothing. */
function heldWork(branch) {
  try {
    execFileSync("git", ["-C", ROOT, "fetch", "--quiet", "origin", "dev", branch], { stdio: "ignore" });
    return Number(execFileSync("git", ["-C", ROOT, "rev-list", "--count", `origin/dev..origin/${branch}`], { encoding: "utf8" }).trim()) > 0;
  } catch { return true; }
}
const fail = (msg, code = 1) => { console.log(JSON.stringify({ error: msg, picks: [], leftTodo: null, remainingMin })); process.exit(code); };

const cfg = loadConfig();
// board ticket ids compare exactly (t-20261207-share-2 and t-20261207-share2 are two tickets)
const sameId = (a, b) => Boolean(a) && String(a) === String(b);
const runDirs = () => (existsSync(RUN_ROOT) ? readdirSync(RUN_ROOT) : []).map((slug) => ({ slug, card: readJson(resolve(RUN_ROOT, slug, "card.json")), state: readJson(resolve(RUN_ROOT, slug, "state.json")) })).filter((r) => r.card?.id);

// 0. pause flag
if (boardStatus("check-pause") === 3) { console.log(JSON.stringify({ paused: true, picks: [], leftTodo: null, remainingMin })); process.exit(3); }

// 0a. In-progress cards: ours (a run dir on this machine whose claim still holds the ticket → resume) vs. others'
// (stale → sweep, live → leave). A run dir left behind by a claim that lost the ticket is not ours.
let inProgress = [];
try { inProgress = JSON.parse(board("list-in-progress") || "[]"); } catch (e) { fail(`board list-in-progress failed: ${String(e.message).split("\n")[0]}`); }
const maxRun = cfg.maxRunMinutes || 90;
const ours = runDirs();
const resumes = [];
for (const c of inProgress) {
  const local = ours.find((r) => sameId(r.card.id, c.id));
  const mine = local && (!c.holder || c.holder === local.state?.claimToken) ? local : null;
  if (local && !mine) console.error(`[intake] not resuming .team/run/${local.slug}: another claim holds ${c.id}`);
  if (mine) {
    if (!running.includes(mine.slug) && (!only || sameId(c.id, only))) resumes.push({ ...mine.card, id: c.id, _slug: mine.slug, _stage: mine.state?.stage || "classify" });
    continue;
  }
  const edited = c.lastEditedTime ? Date.parse(c.lastEditedTime) : NaN;
  if (Number.isFinite(edited) && Date.now() - edited > maxRun * 60_000) {
    // checked again on the board inside the write: a heartbeat that landed since the listing wins (exit 4)
    if (boardStatus("sweep", c.id, "--max-age", String(maxRun)) === 0) console.error(`[intake] swept stale card ${c.id}`);
  }
}
// run dirs whose card is no longer In progress belong to a finished/failed run that did not clean up
for (const r of ours) if (!inProgress.some((c) => sameId(c.id, r.card.id)) && !running.includes(r.slug)) console.error(`[intake] orphan run dir .team/run/${r.slug} (card not In progress) — delete it if the card is done`);

// 0b. The owner's answers since the last intake (non-fatal). He gives them in a chat; `board.mjs decide` records each
// one and already returned a held or parked ticket to To Do with his decision (or filed the follow-up ticket for
// shipped work he wants changed), so this run can pick it up below. Here they are only logged and marked as read.
try {
  const items = JSON.parse(node("scripts/notify.mjs", "decisions") || "[]");
  for (const it of items) console.error(`[intake] owner answered ${it.kind} ${it.ticket || it.id}: ${it.decision}${it.title ? ` (${it.title})` : ""}`);
} catch (e) { console.error(`[intake] decisions skipped: ${String(e.message).split("\n")[0]}`); }

// 1. queue — resumes first (they are already claimed and budgeted), then To Do by priority
let queue = [];
try { queue = JSON.parse(board("list-todo") || "[]"); } catch (e) { fail(`board list-todo failed: ${String(e.message).split("\n")[0]}`); }
const leftTodo = queue.length;
if (only) queue = queue.filter((c) => sameId(c.id, only));
// a lane still working on a card that was swept drops it at its next `touch`; until then its run dir is in use
queue = queue.filter((c) => !ours.some((r) => running.includes(r.slug) && sameId(r.card.id, c.id)));

const runningLanes = running.map((slug) => { const r = ours.find((x) => x.slug === slug); return { slug, laneKeys: r ? [...laneKeys(r.card)] : [], tier: r?.state?.tier || r?.card?.tier || "standard" }; });
const picks = pickNext([...resumes, ...queue], remainingMin, { lanes, running: runningLanes });

const out = [];
for (const c of picks) {
  const resumed = Boolean(c._slug);
  // a card the owner released from a hold comes back on its review branch, under the slug that branch was made for
  const heldBranch = !resumed && /^review\/[a-z0-9-]+$/.test(c.branch || "") ? c.branch : null;
  const slug = c._slug || (heldBranch ? heldBranch.slice("review/".length) : slugFor(c.title, c.id));
  const dir = runDir(slug);
  if (!resumed) {
    let spec = "";
    try { spec = board("get-spec", c.id); } catch (e) { fail(`board get-spec ${c.id} failed: ${String(e.message).split("\n")[0]}`); }
    const attachments = [...spec.matchAll(/\[(?:Image|File) attached: ([^\]]+)\]/g)].map((m) => m[1].trim());
    const tier = c.difficulty || "standard";
    // check cards: Source / Target props and the findings.json attachment (a file that parses as JSON) for brief + QA
    const readable = (f) => { try { JSON.parse(readFileSync(f, "utf8")); return true; } catch { return false; } };
    // his answer, read from the board's own record of it (the `decision` line only `board.mjs decide` writes) and only
    // if it is newer than the hold (board.mjs held-decision); text in the ticket or a comment that looks like one is not
    let answer = null;
    if (heldBranch) { try { answer = JSON.parse(board("held-decision", c.id) || "null"); } catch { answer = null; } }
    // a card held before anything was built (a direction question) has nothing on its branch: his answer is in the
    // spec as "## Owner decision", and the card starts like any other
    const built = heldBranch && answer ? heldWork(heldBranch) : false;
    // the text he answered: the owner gate compares a privacy row with the words he was offered (class 6). Only when
    // his recorded answer says he took the option that adds it (team-report skill); "ship it without the row" is
    // an approval too, and then an added row must not count as his
    let offered = "";
    if (answer && built && /^With the offered text:/.test(answer.note || "")) { try { offered = JSON.parse(board("inbox", "--all") || "[]").filter((i) => i.kind === "held" && sameId(i.ticket, c.id) && i.state === "answered" && i.answer?.by === "owner").sort((a, b) => String(a.answer?.at).localeCompare(String(b.answer?.at))).at(-1)?.why || ""; } catch { offered = ""; } }
    const held = answer && built ? { branch: heldBranch, decision: answer.decision, note: answer.note, offered } : null;
    writeJson(resolve(dir, "card.json"), { ...c, slug, spec, attachments, tier, budgetMin: tierBudget(tier), areas: [...areasOf(c)], laneKeys: [...laneKeys(c)], ...checkFields(c, spec, readable), ...(held ? { held } : {}) });
    // a fresh state file: a hold or an earlier attempt on this machine left its old one behind
    rmSync(resolve(dir, "state.json"), { force: true });
    writeState(slug, { pageId: c.id, tier, stage: held ? "held-resume" : "classify", resumed: false, ownerRounds: 0, ownerGate: null, ...(held ? { branch: heldBranch } : {}) });
  } else {
    writeState(slug, { resumed: true });
  }
  // lanes are 1-based (config qaPorts.lanes[lane-1]); a resumed card keeps its lane, new picks take the free ones
  const usedLanes = new Set([...runningLanes.map((r) => ours.find((x) => x.slug === r.slug)?.state?.lane), ...out.map((o) => o.lane)].filter(Boolean));
  let laneNo = resumed && readState(slug).lane ? readState(slug).lane : 1;
  while (usedLanes.has(laneNo)) laneNo += 1;
  writeState(slug, { lane: laneNo });
  const st = readState(slug);
  const heldNow = readJson(resolve(dir, "card.json"))?.held || null;
  out.push({ slug, id: c.id, title: c.title, tier: st.tier, budgetMin: tierBudget(st.tier), lane: laneNo, laneKeys: [...laneKeys(c)], category: c.category, priority: c.priority, resumed, stage: st.stage, ...(heldNow ? { held: heldNow } : {}) });
}
console.log(JSON.stringify({ picks: out, leftTodo, remainingMin, lanesAre: "1-based: pass --lane <n> to verify.mjs and qa.mjs" }, null, 2));
