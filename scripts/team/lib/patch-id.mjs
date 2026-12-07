// The content id of a diff, for the owner gate (docs/team/PIPELINE.md §17): `git patch-id --stable` of the diff with
// no context lines. An approval is recorded against this id, and the commit that ships carries it in its trailer, so
// the approval holds for that change and nothing else. No context lines (-U0): a rebase onto a dev that moved nearby
// lines leaves the id alone, an edit to the change itself does not.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIFF_FLAGS = ["-U0", "--binary", "--no-renames", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv"];
const big = { encoding: "buffer", maxBuffer: 512 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] };

function idOf(repo, diff) {
  if (!diff || !diff.length) return null; // an empty diff has no id: nothing was approved
  const out = execFileSync("git", ["-C", repo, "patch-id", "--stable"], { ...big, input: diff }).toString("utf8").trim();
  return /^[0-9a-f]{40}/.test(out) ? out.slice(0, 40) : null;
}

/** The id of a commit's own diff against its first parent (a root commit: against the empty tree). */
export function commitPatchId(repo, sha) {
  return idOf(repo, execFileSync("git", ["-C", repo, "diff-tree", "-p", "--root", "--no-commit-id", ...DIFF_FLAGS, sha], big));
}

/** The id of everything a commit of this worktree would hold: tracked edits, deletions and untracked files against
 *  HEAD. Uses a throwaway index, so the worktree's own index and files are not touched. */
export function worktreePatchId(repo) {
  const dir = mkdtempSync(join(tmpdir(), "patch-id-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
  try {
    execFileSync("git", ["-C", repo, "read-tree", "HEAD"], { env, stdio: "ignore" });
    execFileSync("git", ["-C", repo, "add", "-A"], { env, stdio: "ignore" });
    return idOf(repo, execFileSync("git", ["-C", repo, "diff", "--cached", ...DIFF_FLAGS, "HEAD"], { ...big, env }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The id of what a branch holds on top of where it left `base` (the held commit of a `review/<slug>` branch). */
export function branchPatchId(repo, base, branch) {
  const fork = execFileSync("git", ["-C", repo, "merge-base", base, branch], { encoding: "utf8" }).trim();
  return idOf(repo, execFileSync("git", ["-C", repo, "diff", ...DIFF_FLAGS, fork, branch], big));
}
