#!/usr/bin/env node
// Owner gate (docs/team/PIPELINE.md §17): turns the owner agent's verdict into what happens next. The agent judges;
// this script decides, so the round cap and the owner-only surfaces never depend on a prompt.
// Reads .team/run/<slug>/owner-review.json (written by the `stefan` agent), card.json, state.json and the diff's files.
// Prints { action: "ship"|"fix"|"hold", round, maxRounds, clearedBy, promotable, why, fixes, hits, classes, needsYou? }
//   ship → after the commit and the rebase, `owner-gate.mjs stamp` adds the trailer; nobody types it
//   fix  → relay `fixes` to the engine (a fix round), run the gates again, then a new owner review
//   hold → `needsYou` is the path of the JSON for `scripts/team/hold.mjs`
// The approval is recorded against the diff's patch id (lib/patch-id.mjs). `stamp` refuses a commit whose own id is
// not that one, so an edit made after the review cannot ride on it, and the trailer it writes carries the id, which
// scripts/team/promote-gate.mjs checks again before anything reaches main.
// The ticket with rules from the owner's answers (source "owner feedback …", scripts/team/owner-feedback.mjs) ships only
// when its diff is exactly the rules filed on the board (class owner-rules, lib/clear-classes.mjs), to dev only.
// Usage: node scripts/team/owner-gate.mjs <slug> --base <sha> [--repo <dir>]
//        node scripts/team/owner-gate.mjs stamp <slug> [--repo <dir>] [--onto origin/dev]
import { execFileSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadConfig } from "../lib/team-config.mjs";
import { openStore } from "../lib/board-store.mjs";
import { filesDir, readTicket, str } from "../lib/board-model.mjs";
import { touchedFiles } from "./lib/touched.mjs";
import { runDir, readJson, writeJson, readState, writeState } from "./lib/state.mjs";
import { decide, ownerOnlyHits, trailerLine, TRAILER_KEY } from "./lib/owner-rules.mjs";
import { ruleLineHits } from "./lib/clear-classes.mjs";
import { SOURCE, allAnswers, readFeedback } from "./lib/guidelines.mjs";
import { fileChanges } from "./lib/diff-read.mjs";
import { findingScope, ADVISORY_KEY } from "./lib/finding-scope.mjs";
import { worktreePatchId, commitPatchId, branchPatchId } from "./lib/patch-id.mjs";

const argv = process.argv.slice(2);
const stamping = argv[0] === "stamp";
const slug = stamping ? argv[1] : argv[0];
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!slug || slug.startsWith("--")) { console.error("usage: owner-gate.mjs <slug> --base <sha> [--repo <dir>] | owner-gate.mjs stamp <slug> [--repo <dir>] [--onto origin/dev]"); process.exit(2); }
const repo = resolve(arg("--repo", ROOT));
const dir = runDir(slug);
const card = readJson(resolve(dir, "card.json"), {});
const state = readState(slug);

if (stamping) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  const refuse = (why) => { console.log(JSON.stringify({ ok: false, why }, null, 2)); process.exit(1); };
  const g = state.ownerGate || {};
  if (g.action !== "ship" || !["agent", "owner"].includes(g.trailer) || !g.patchId) refuse("no owner review cleared this card for shipping");
  const onto = arg("--onto", "origin/dev");
  if (git("rev-list", "--count", `${onto}..HEAD`) !== "1") refuse(`HEAD must be exactly one commit on top of ${onto}`);
  if (git("show", "-s", `--format=%(trailers:key=${TRAILER_KEY},valueonly)%(trailers:key=${ADVISORY_KEY},valueonly)`, "HEAD")) refuse(`the commit already has an ${TRAILER_KEY} or ${ADVISORY_KEY} trailer: commit again without it (this script adds it)`);
  const id = commitPatchId(repo, "HEAD");
  if (id !== g.patchId) refuse("the commit is not the diff the owner review cleared (it was edited after the review): run the gates and the owner review again");
  const trailer = trailerLine(g.trailer, id);
  git("commit", "--amend", "--no-edit", "--no-verify", "--trailer", trailer, ...(g.advisories || []).flatMap((a) => ["--trailer", `${ADVISORY_KEY}: ${a}`]));
  writeState(slug, { ownerGate: { ...g, stamped: true } });
  console.log(JSON.stringify({ ok: true, trailer, sha: git("rev-parse", "HEAD") }, null, 2));
  process.exit(0);
}

const base = arg("--base", state.baseSha || "origin/dev");
const maxRounds = Number(loadConfig().ownerGate?.maxRounds ?? 3);
const patchId = worktreePatchId(repo);
// Stefan's ✅ clears the diff he was shown on review/<slug>, nothing else: when the diff here is not that one any more
// (a gate failed after his approval and an engine fixed it), the card goes through the agent's review like any other.
let ownerDecision = null, changedSinceApproval = false;
if (card.held?.decision === "approved") {
  let heldId = null;
  try { heldId = branchPatchId(repo, "origin/dev", `origin/${card.held.branch}`); } catch { heldId = null; }
  if (heldId && heldId === patchId) ownerDecision = "approved"; else changedSinceApproval = true;
}

const verdictPath = resolve(dir, "owner-review.json");
let verdict = null;
if (!ownerDecision) {
  if (!existsSync(verdictPath)) {
    console.error(`${changedSinceApproval ? "the diff is no longer the one Stefan approved, so it needs the owner review. " : ""}no ${verdictPath}: spawn the owner review first (it writes this file)`);
    process.exit(2);
  }
  try { verdict = readJson(verdictPath); } catch { verdict = null; } // unreadable JSON is a hold, never a ship
}
const round = ownerDecision ? state.ownerRounds || 0 : (state.ownerRounds || 0) + 1;
// what the clearing classes prove from (lib/clear-classes.mjs): the diff with the text of its owner-only files, the
// private advisory the card names, and, when the diff is not the one Stefan approved, the one he was shown
const forkOf = (a, b) => execFileSync("git", ["-C", repo, "merge-base", a, b], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const diffOf = (from, to, more = []) => fileChanges(repo, from, to, { blobs: [...ownerOnlyHits(fileChanges(repo, from, to).map((c) => c.path)).flatMap((h) => h.files), ...more] });

/**
 * What the board holds for the ticket with rules from the owner's answers (class owner-rules): its filed rules, his
 * recorded answers and the rules he dropped. `rules` null: this card is not that ticket. Read from the board itself,
 * never from the run directory, which the agents write. `known`: the board has this card's ticket, so its word that
 * this is another card counts. What cannot be read is UNREAD, which holds.
 */
const UNREAD = { filed: null, answers: [], drops: [] };
function boardRules() {
  const isRules = (source) => String(source || "").startsWith(SOURCE);
  let files = {};
  try { files = openStore().read(); } catch { /* the board cannot be reached: the same as one without this ticket */ }
  const ticket = readTicket(files, card.id);
  if (!isRules(card.source) && !isRules(ticket?.meta.source)) return { known: Boolean(ticket), rules: null };
  try {
    return { known: Boolean(ticket), rules: { filed: JSON.parse(str(files[`${filesDir(card.id)}guidelines.json`])), answers: allAnswers(files), drops: readFeedback(files).drops } };
  } catch { return { known: Boolean(ticket), rules: UNREAD }; }
}
const holds = (why) => ({ action: "hold", trailer: null, promotable: false, why, fixes: [], hits: [] });
let d;
if (!patchId) d = holds("the card changed no file, so there is nothing to ship");
else try {
  const files = touchedFiles(repo, base);
  const board = boardRules();
  const filed = Array.isArray(board.rules?.filed) ? board.rules.filed.map((r) => r?.file) : [];
  const changes = diffOf(forkOf(base, "HEAD"), null, filed);
  // when the board does not say whose ticket this is, a diff with a rule line is held like the rules ticket
  const rules = board.rules ?? (!board.known && ruleLineHits(changes).length ? UNREAD : null);
  const scope = await findingScope(card.spec);
  let approved = null;
  if (changedSinceApproval) try { approved = diffOf(forkOf("origin/dev", `origin/${card.held.branch}`), `origin/${card.held.branch}`); } catch { approved = null; }
  d = decide({ files, verdict, round, maxRounds, ownerDecision, changes, scope, approved, offered: card.held?.offered || "", checkCard: card.target === "main", rules });
} catch (e) { d = holds(`the diff could not be read, so nothing about it is proved (${String(e.message).split("\n")[0]})`); }

// keep each round's verdict (the next review reads the earlier ones) and never count one file twice
if (!ownerDecision && existsSync(verdictPath)) renameSync(verdictPath, resolve(dir, `owner-review-${round}.json`));
writeState(slug, { ownerRounds: round, ownerGate: { action: d.action, trailer: d.trailer, why: d.why, patchId: d.action === "ship" ? patchId : null, classes: d.classes || [], advisories: d.advisories || [] }, stage: d.action === "ship" ? "ship" : d.action === "fix" ? "build" : "hold" });

const out = { action: d.action, round, maxRounds, clearedBy: d.trailer, promotable: d.promotable, why: d.why, fixes: d.fixes, hits: d.hits.map((h) => `${h.id}: ${h.files.join(", ")}`), classes: (d.classes || []).map((c) => `${c.class}: ${c.file}`) };
if (d.action === "hold") {
  const report = readJson(resolve(dir, "build-report.json"), {});
  const needsYou = resolve(ROOT, ".team", `needs-you-${slug}.json`);
  writeJson(needsYou, {
    ticket: card.id, title: card.title, category: card.category, priority: card.priority,
    why: d.why, open: d.fixes, did: report.did || null, rounds: round, branch: `review/${slug}`,
  });
  out.needsYou = `.team/needs-you-${slug}.json`;
}
console.log(JSON.stringify(out, null, 2));
