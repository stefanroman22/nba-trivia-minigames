#!/usr/bin/env node
// Hold a card for the owner (docs/team/PIPELINE.md §17). Called by the orchestrator when owner-gate.mjs prints
// action "hold", and when the owner agent cannot answer a direction question before the build (--kind direction).
// The work is not thrown away and not shipped: it is committed, pushed to `review/<slug>`, the ticket goes to QA with
// needsOwner and that branch, and ONE inbox item tells him (docs/team/BOARD.md). He answers in a chat; the chat records
// it with `board.mjs decide`, and the next intake picks the ticket up with his decision.
//   node scripts/team/hold.mjs <slug> --repo <worktree> [--why-file <file> | --why "<one line>"]
//                                    [--kind direction] [--notes-file <agent-notes.md>]
//                                    [--images <manifest> | --no-image <reason file>] [--base <ref>]
// A hold about something he can see needs its pictures (--images: the images.json scripts/team/owner-shot.mjs writes) or
// the reason none could be made (--no-image); docs/team/BOARD.md "Pictures for the owner". A review hold is about
// something visible when the diff since --base (default state.baseSha, else origin/dev) touches src/, text included; a
// direction hold when the card is a frontend one. Without either: exit 3, nothing committed, pushed or written.
// Text that came from a card or an agent goes in through --why-file, never on the command line.
// Prints { held, branch, sha, inbox }. Exit 3 when a picture or a reason is missing or not usable (supply one and
// run it again). Exit 1 when the branch could not be pushed (nothing is changed on the board then) or the ticket could
// not be marked (the orchestrator then runs the fail procedure, stage `hold`).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadEnvTeam } from "../lib/team-config.mjs";
import { readImageManifest } from "../lib/board-store.mjs";
import { readJson, readState, runDir, writeJson, writeState } from "./lib/state.mjs";
import { touchedFiles, visibleFiles } from "./lib/touched.mjs";

loadEnvTeam();
const argv = process.argv.slice(2);
const slug = argv[0];
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!slug || slug.startsWith("--")) { console.error("usage: hold.mjs <slug> --repo <worktree> [--why-file <file> | --why <text>] [--kind direction] [--notes-file <file>] [--images <manifest> | --no-image <reason file>] [--base <ref>]"); process.exit(2); }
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
const needs = (found.ticket || found.pageId) === card.id ? found : {};
const whyFile = arg("--why-file");
const oneLine = (t) => String(t || "").replace(/\s+/g, " ").trim().slice(0, 600);
const why = oneLine(whyFile && existsSync(whyFile) ? readFileSync(whyFile, "utf8") : arg("--why")) || needs.why || state.ownerGate?.why || "needs the owner";
const kind = arg("--kind") === "direction" ? "direction" : "review";
const branch = `review/${slug}`;

// 0. the pictures he judges it by, before anything is committed, pushed or written on the board
const pictures = picturesFor();
function picturesFor() {
  const stop = (msg) => { console.error(`not held yet: ${msg}. This is not a failure and nothing was changed: ${again}`); process.exit(3); };
  const again = "run the same command again with --images <manifest> (scripts/team/owner-shot.mjs makes the pictures and the manifest) or --no-image <reason file> (one line: why none could be made)";
  if (argv.includes("--images")) {
    const manifest = resolve(arg("--images") || "");
    try { readImageManifest(manifest); } catch (e) { stop(`--images ${manifest} is not usable (${e.message})`); }
    return ["--images", manifest];
  }
  if (argv.includes("--no-image")) {
    const reason = resolve(arg("--no-image") || "");
    let text = "";
    try { text = readFileSync(reason, "utf8").trim(); } catch { /* the same as an empty one */ }
    if (!text) stop(`--no-image ${reason} holds no reason`);
    return ["--no-image-file", reason];
  }
  if (kind === "direction") {
    const areas = readJson(resolve(dir, "classify.json"), {})?.areas || [];
    if (["frontend", "fullstack"].includes(card.category) || areas.some((a) => ["frontend", "ui", "games"].includes(a))) stop(`the question is about something visible on the site and has no picture of the current screen`);
    return [];
  }
  const base = arg("--base") || state.baseSha || "origin/dev";
  try { git("merge-base", base, "HEAD"); } catch { stop(`the base ${base} does not resolve in ${repo}, so what the diff shows on the site is unknown (--base <ref> names another one)`); }
  const seen = visibleFiles(touchedFiles(repo, base));
  if (seen.length) stop(`the diff changes what is visible on the site (${seen.slice(0, 8).join(", ")}${seen.length > 8 ? ` and ${seen.length - 8} more` : ""}) and has no picture`);
  return [];
}

// 1. commit whatever the engines left in the worktree (they never commit themselves)
const notesFile = arg("--notes-file");
const notes = notesFile && existsSync(notesFile) ? readFileSync(notesFile, "utf8").trim() : "";
if (git("status", "--porcelain")) {
  git("add", "-A");
  const msgFile = resolve(dir, "hold-commit.txt");
  writeFileSync(msgFile, [
    `wip: ${card.title} (held for the owner)`,
    "",
    `Ticket: ${card.id}`,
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

// 3. the board: QA + needsOwner + the branch, no commit (so the promote job's "mark Done" skips it), and the inbox item,
//    in one commit. The reason came from an agent: it goes through a file.
const model = [state.engineModel, state.engineEffort].filter(Boolean).join(" · ");
const whyPath = resolve(dir, "hold-why.txt");
writeFileSync(whyPath, why);
try { node("scripts/board.mjs", "hold-card", card.id, "--branch", branch, "--note-file", whyPath, ...(kind === "direction" ? ["--kind", "direction"] : []), ...pictures, ...(model ? ["--model", model] : [])); }
catch (e) { console.error(`the work is on ${branch}, but the card could not be marked held: ${String(e.stderr || e.message).trim().split("\n")[0]}`); process.exit(1); }

// 4. the inbox item gets the details (compare link, what was done, what is open); notify.mjs never fails
let repoUrl = "";
try { repoUrl = git("remote", "get-url", "origin").replace(/^.*[/:]([^/:]+\/[^/]+?)(\.git)?$/, "https://github.com/$1"); } catch { /* no remote name: the card still has the branch */ }
writeJson(needsPath, {
  ...needs,
  ticket: card.id, division: "team", title: card.title, category: card.category, priority: card.priority, cardUrl: card.url, why, branch, kind,
  look: kind === "direction" ? "" : needs.look || `branch ${branch}${repoUrl ? ` · ${repoUrl}/compare/dev...${branch}` : ""}`,
});
let inbox = "open";
try { node("scripts/notify.mjs", "needs-you", needsPath); rmSync(needsPath, { force: true }); }
catch (e) { inbox = `details not added: ${String(e.stderr || e.message).split("\n")[0]}`; console.error(`[hold] ${inbox} (the ticket is held and its inbox item is open)`); }

writeState(slug, { stage: "held", heldSha: sha });
console.log(JSON.stringify({ held: true, branch, sha, inbox }, null, 2));
