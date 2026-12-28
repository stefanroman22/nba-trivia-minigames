#!/usr/bin/env node
// Auto-promote gate (docs/team/PIPELINE.md §17): may what dev holds go to main without Stefan?
// Yes only when .claude/team/config.json ownerGate.autoPromote is "approved" and every commit main lacks was cleared:
// it carries an `Owner-Review:` trailer whose patch id is the commit's own (or it touches only docs). A cleared commit
// on an owner-only surface must also prove its clearing class again, here, from its own diff (lib/clear-classes.mjs)
// and from the private advisory its `Security-Advisory:` trailer names. A commit that adds or removes a rule from the
// owner's answers (a line ending in `(owner, <date>, <id>)`) waits for his promote on any path. One commit
// without that (a PR merged in a session with the owner, a change to an owner-only surface, a merge that changed
// something itself) keeps everything on dev until Stefan promotes by hand, which is the kill switch too.
// Prints { eligible, why, mode, head, commits, blocking[] }; with --github-output also writes eligible=<bool>,
// head=<sha> for a workflow.
// Usage: node scripts/team/promote-gate.mjs [--base origin/main] [--head origin/dev] [--github-output]
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, loadConfig } from "../lib/team-config.mjs";
import { ownerOnlyHits, promotable, TRAILER_KEY } from "./lib/owner-rules.mjs";
import { EMPTY_TREE, fileChanges } from "./lib/diff-read.mjs";
import { ADVISORY_KEY, advisoryLine, findingScope } from "./lib/finding-scope.mjs";
import { commitPatchId } from "./lib/patch-id.mjs";

// File names exactly as they are in the tree: no quoting of non-ASCII names, no rename folding (a rename lists the
// old and the new path), NUL-separated so no character in a name or a message can shift a field.
const NAME_FLAGS = ["--name-only", "--no-renames", "-z"];
const names = (out) => out.split("\0").map((s) => s.trim()).filter(Boolean);

/**
 * The commits of from..to as [{ sha, subject, parents, trailers, patchId, files, changes, scope }]. Each field
 * comes from its own git call. A merge commit's files are the ones it changed itself (git's remerge diff: a conflict resolution, an edit made
 * inside the merge), not what it brought in, and it has no patch id: nothing can clear such a merge but Stefan.
 * changes: the diff lines of every other commit; scope: the advisories a commit on an owner-only surface names.
 * @param {string} repo  @param {{ readScope?: typeof findingScope }} [o] readScope: injected by tests
 */
export async function commitsBetween(repo, from, to, { readScope = findingScope } = {}) {
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "core.quotePath=false", ...a], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const shas = git("rev-list", `${from}..${to}`).split(/\r?\n/).filter(Boolean);
  const out = [];
  for (const sha of shas) {
    const parents = git("show", "-s", "--format=%P", sha).trim().split(" ").filter(Boolean).length;
    const subject = git("show", "-s", "--format=%s", sha).trim();
    const trailer = (key) => git("show", "-s", `--format=%(trailers:key=${key},valueonly,unfold)`, sha).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const trailers = trailer(TRAILER_KEY);
    const merge = parents >= 2;
    const files = merge
      ? names(git("show", "--remerge-diff", "--format=", ...NAME_FLAGS, sha))
      : names(git("diff-tree", "-r", "--root", "--no-commit-id", ...NAME_FLAGS, sha));
    if (merge) { out.push({ sha, subject, parents, trailers, patchId: null, files }); continue; }
    const owned = ownerOnlyHits(files).flatMap((h) => h.files);
    const changes = fileChanges(repo, parents ? `${sha}^` : EMPTY_TREE, sha, { blobs: owned });
    const scope = owned.length ? await readScope(trailer(ADVISORY_KEY).map(advisoryLine).join("\n")) : null;
    out.push({ sha, subject, parents, trailers, patchId: commitPatchId(repo, sha), files, changes, scope });
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const base = arg("--base", "origin/main"), head = arg("--head", "origin/dev");
  const mode = loadConfig().ownerGate?.autoPromote || "off";
  let result, commits = [], headSha = "";
  try {
    headSha = execFileSync("git", ["-C", ROOT, "rev-parse", "--verify", `${head}^{commit}`], { encoding: "utf8" }).trim();
    commits = await commitsBetween(ROOT, base, headSha);
    result = promotable(commits, { mode });
  } catch (e) {
    result = { eligible: false, why: `could not read ${base}..${head}: ${String(e.message).split("\n")[0]}`, blocking: [] };
  }
  const out = { eligible: result.eligible, why: result.why, mode, head: headSha, commits: commits.length, blocking: result.blocking.map((b) => ({ sha: b.sha.slice(0, 7), subject: b.subject, why: b.why })) };
  console.log(JSON.stringify(out, null, 2));
  if (argv.includes("--github-output") && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `eligible=${out.eligible}\nhead=${headSha}\nwhy=${String(out.why).replace(/[\r\n]+/g, " ")}\n`);
}
