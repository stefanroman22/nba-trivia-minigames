#!/usr/bin/env node
// v2 intake node (design §4): pause check, resume of this machine's unfinished cards, stale sweep,
// Slack reactions → follow-up cards, the To Do queue, then the lane picker. Writes
// .team/run/<slug>/card.json per pick and prints
//   { picks: [{ slug, id, title, tier, budgetMin, laneKeys, category, priority, resumed, stage }], leftTodo, remainingMin }
// Usage: node scripts/team/intake.mjs --remaining <min> [--only <pageId>] [--running <slug,...>] [--lanes 2]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const notion = (...args) => node("scripts/notion.mjs", ...args);
const notionStatus = (...args) => { try { notion(...args); return 0; } catch (e) { return e.status ?? 1; } };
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
const sameId = (a, b) => String(a || "").replace(/-/g, "") === String(b || "").replace(/-/g, "");
const runDirs = () => (existsSync(RUN_ROOT) ? readdirSync(RUN_ROOT) : []).map((slug) => ({ slug, card: readJson(resolve(RUN_ROOT, slug, "card.json")), state: readJson(resolve(RUN_ROOT, slug, "state.json")) })).filter((r) => r.card?.id);

// 0. pause flag
if (notionStatus("check-pause") === 3) { console.log(JSON.stringify({ paused: true, picks: [], leftTodo: null, remainingMin })); process.exit(3); }

// 0a. In-progress cards: ours (a run dir on this machine → resume) vs. others' (stale → sweep, live → leave)
let inProgress = [];
try { inProgress = JSON.parse(notion("list-in-progress") || "[]"); } catch (e) { fail(`notion list-in-progress failed: ${String(e.message).split("\n")[0]}`); }
const maxRun = cfg.maxRunMinutes || 90;
const ours = runDirs();
const resumes = [];
for (const c of inProgress) {
  const mine = ours.find((r) => sameId(r.card.id, c.id));
  if (mine) {
    if (!running.includes(mine.slug) && (!only || sameId(c.id, only))) resumes.push({ ...mine.card, id: c.id, _slug: mine.slug, _stage: mine.state?.stage || "classify" });
    continue;
  }
  const edited = c.lastEditedTime ? Date.parse(c.lastEditedTime) : NaN;
  if (Number.isFinite(edited) && Date.now() - edited > maxRun * 60_000) {
    notionStatus("set-status", c.id, "To Do");
    notionStatus("comment", c.id, "↩️ previous run died before finishing this card — back in To Do");
    console.error(`[intake] swept stale card ${c.id}`);
  }
}
// run dirs whose card is no longer In progress belong to a finished/failed run that did not clean up
for (const r of ours) if (!inProgress.some((c) => sameId(c.id, r.card.id)) && !running.includes(r.slug)) console.error(`[intake] orphan run dir .team/run/${r.slug} (card not In progress) — delete it if the card is done`);

// 0b. Slack reactions (non-fatal). On a card held for the owner (docs/team/PIPELINE.md §17) his ✅ or 🔄 is the
// decision: the card goes back to To Do carrying it, and this same run can pick it up. On any other card a 🔄
// becomes a follow-up card, as before.
try {
  const items = JSON.parse(node("scripts/slack.mjs", "poll-reactions") || "[]");
  for (const it of items) {
    if (it.held) {
      const approved = it.action === "ack";
      // his words go through a file, never a command line
      const noteFile = resolve(TEAM_DIR, `owner-note-${String(it.pageId).replace(/[^a-z0-9]/gi, "")}.txt`);
      writeFileSync(noteFile, it.note || "no note given: re-examine against the card");
      const rc = notionStatus("release-card", it.pageId, "--decision", approved ? "approved" : "changes", ...(approved ? [] : ["--note-file", noteFile]));
      rmSync(noteFile, { force: true });
      // the Slack card stays "awaiting" until the release worked, so a failed release is read again next run
      if (!rc) notionStatus("clear-slack-ts", it.pageId);
      console.error(`[intake] owner ${approved ? "approved" : "asked for changes on"} held card ${it.title}${rc ? " (release-card FAILED, still held)" : ""}`);
      continue;
    }
    if (it.action !== "followup") continue;
    notionStatus("create-card", `Follow-up: ${it.title}`, "--category", it.category || "frontend", "--body", `Slack feedback on ${it.title}: ${it.note || ""} (original card: ${it.pageId})`);
    console.error(`[intake] follow-up card created for ${it.title}`);
  }
} catch (e) { console.error(`[intake] reactions skipped: ${String(e.message).split("\n")[0]}`); }

// 1. queue — resumes first (they are already claimed and budgeted), then To Do by priority
let queue = [];
try { queue = JSON.parse(notion("list-todo") || "[]"); } catch (e) { fail(`notion list-todo failed: ${String(e.message).split("\n")[0]}`); }
const leftTodo = queue.length;
if (only) queue = queue.filter((c) => sameId(c.id, only));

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
    try { spec = notion("get-spec", c.id); } catch (e) { fail(`notion get-spec ${c.id} failed: ${String(e.message).split("\n")[0]}`); }
    const attachments = [...spec.matchAll(/\[(?:Image|File) attached: ([^\]]+)\]/g)].map((m) => m[1].trim());
    const tier = c.difficulty || "standard";
    // check cards: Source / Target props and the findings.json attachment (a file that parses as JSON) for brief + QA
    const readable = (f) => { try { JSON.parse(readFileSync(f, "utf8")); return true; } catch { return false; } };
    // his answer, read from the pipeline's own record of it and only if it is newer than the hold (notion.mjs
    // held-decision); text in the card body or in a comment that looks like an answer is not one
    let answer = null;
    if (heldBranch) { try { answer = JSON.parse(notion("held-decision", c.id) || "null"); } catch { answer = null; } }
    // a card held before anything was built (a direction question) has nothing on its branch: his answer is in the
    // spec as "## Owner decision", and the card starts like any other
    const built = heldBranch && answer ? heldWork(heldBranch) : false;
    const held = answer && built ? { branch: heldBranch, decision: answer.decision, note: answer.note } : null;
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
