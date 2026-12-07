#!/usr/bin/env node
// Hold a card for the owner (docs/team/PIPELINE.md §17). Called by the orchestrator when owner-gate.mjs prints
// action "hold", and when the owner agent cannot answer a direction question before the build (--kind direction).
// The work is not thrown away and not shipped: it is committed, pushed to `review/<slug>`, the card goes to QA with
// Needs human ✔ and that branch, and ONE Slack card tells him. His ✅ or 🔄 on that card is read at the next intake.
//   node scripts/team/hold.mjs <slug> --repo <worktree> [--why-file <file> | --why "<one line>"]
//                                    [--kind direction] [--notes-file <agent-notes.md>]
// Text that came from a card or an agent goes in through --why-file, never on the command line.
// Prints { held, branch, sha, slack }. Exit 1 when the branch could not be pushed (nothing is changed in Notion then)
// or the card could not be marked (the orchestrator then runs the fail procedure, stage `hold`).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadEnvTeam } from "../lib/team-config.mjs";
import { readJson, readState, runDir, writeJson, writeState } from "./lib/state.mjs";

loadEnvTeam();
const argv = process.argv.slice(2);
const slug = argv[0];
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!slug || slug.startsWith("--")) { console.error("usage: hold.mjs <slug> --repo <worktree> [--why-file <file> | --why <text>] [--kind direction] [--notes-file <file>]"); process.exit(2); }
const repo = resolve(arg("--repo", ROOT));
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const node = (script, ...a) => execFileSync(process.execPath, [resolve(ROOT, script), ...a], { encoding: "utf8", cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }).trim();

const dir = runDir(slug);
const card = readJson(resolve(dir, "card.json"));
if (!card?.id) { console.error(`no card.json for ${slug}`); process.exit(2); }
const state = readState(slug);
const needsPath = resolve(ROOT, `.team/needs-you-${slug}.json`);
// a needs-you file left by another card that had this slug says nothing about this one
const found = readJson(needsPath, {}) || {};
const needs = found.pageId === card.id ? found : {};
const whyFile = arg("--why-file");
const oneLine = (t) => String(t || "").replace(/\s+/g, " ").trim().slice(0, 600);
const why = oneLine(whyFile && existsSync(whyFile) ? readFileSync(whyFile, "utf8") : arg("--why")) || needs.why || state.ownerGate?.why || "needs the owner";
const kind = arg("--kind") === "direction" ? "direction" : "review";
const branch = `review/${slug}`;

// 1. commit whatever the engines left in the worktree (they never commit themselves)
const notesFile = arg("--notes-file");
const notes = notesFile && existsSync(notesFile) ? readFileSync(notesFile, "utf8").trim() : "";
if (git("status", "--porcelain")) {
  git("add", "-A");
  const msgFile = resolve(dir, "hold-commit.txt");
  writeFileSync(msgFile, [
    `wip: ${card.title} (held for the owner)`,
    "",
    `Notion: ${card.url || ""}`,
    `Category: ${card.category || ""}`,
    `Held: ${why}`,
    ...(notes ? ["", notes.startsWith("## Agent notes") ? notes : `## Agent notes\n${notes}`] : []),
    "",
  ].join("\n"));
  git("commit", "-q", "-F", msgFile);
}
const sha = git("rev-parse", "HEAD");

// 2. push it where he can look at it. A card he sent back with 🔄 was rebuilt on top of today's dev, so its new commit
//    does not sit on the old one: the push replaces the branch, but only the tip this run started from (the lease).
//    A first hold has an empty lease: the branch must not exist yet. Anything else on the remote makes the push fail.
let startedFrom = "";
try { startedFrom = git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`); } catch { startedFrom = ""; }
try { git("push", `--force-with-lease=refs/heads/${branch}:${startedFrom}`, "origin", `HEAD:refs/heads/${branch}`); }
catch (e) { console.error(`push to ${branch} failed: ${String(e.stderr || e.message).split("\n")[0]}`); process.exit(1); }

// 3. Notion: QA + Needs human + the branch; no Commit, so the promote job's "mark Done" skips it
const model = [state.engineModel, state.engineEffort].filter(Boolean).join(" · ");
try { node("scripts/notion.mjs", "hold-card", card.id, "--branch", branch, "--reason", why, ...(model ? ["--model", model] : [])); }
catch (e) { console.error(`the work is on ${branch}, but the card could not be marked held: ${String(e.stderr || e.message).trim().split("\n")[0]}`); process.exit(1); }

// 4. the one Slack card
let repoUrl = "";
try { repoUrl = git("remote", "get-url", "origin").replace(/^.*[/:]([^/:]+\/[^/]+?)(\.git)?$/, "https://github.com/$1"); } catch { /* no remote name: the card still has the branch */ }
writeJson(needsPath, {
  ...needs,
  pageId: card.id, title: card.title, category: card.category, priority: card.priority, cardUrl: card.url, why, branch, kind,
  look: kind === "direction" ? "" : needs.look || `branch ${branch}${repoUrl ? ` · ${repoUrl}/compare/dev...${branch}` : ""}`,
});
let slack = "posted";
try { node("scripts/slack.mjs", "post-needs-you", needsPath); rmSync(needsPath, { force: true }); }
catch (e) { slack = `failed: ${String(e.stderr || e.message).split("\n")[0]}`; console.error(`[hold] slack card ${slack} (the card is held in Notion and shows in the daily report)`); }

writeState(slug, { stage: "held", heldSha: sha });
console.log(JSON.stringify({ held: true, branch, sha, slack }, null, 2));
