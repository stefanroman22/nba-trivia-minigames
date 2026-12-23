// What a diff changes, file by file, for the clearing classes of the owner gate (docs/team/PIPELINE.md §17,
// lib/clear-classes.mjs). Git reads only. Every file is read as text (`--text`), so an attribute that calls a file
// binary cannot hide its lines from the gate.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_BLOB = 4 * 1024 * 1024;
const FLAGS = ["--no-renames", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", "--no-relative", "--ignore-submodules=none"];
const LINE_FLAGS = ["-U0", "--inter-hunk-context=0", "--text", "--submodule=short"];
const REGULAR = /^(000000|100644|100755)$/;

/**
 * @typedef {{ path: string, status: string, special: boolean, before: string|null, after: string|null, added: string[], removed: string[] }} FileChange
 *   status: git's letter (A, M, D, T). special: a symlink or a submodule on either side. before / after: the whole
 *   text, only for the paths in `blobs`; null when not asked for, absent on that side, or over 4 MiB.
 *   added / removed: the changed lines, without the leading + or -.
 */

/** The changed lines of one patch text, in order. Content lines always start with + - or \ (no context lines). */
function linesOf(patch) {
  const added = [], removed = [];
  let inHunk = false;
  for (const l of patch.split("\n")) {
    if (l.startsWith("diff --git ")) inHunk = false;
    else if (l.startsWith("@@")) inHunk = true;
    else if (inHunk && l[0] === "+") added.push(l.slice(1));
    else if (inHunk && l[0] === "-") removed.push(l.slice(1));
  }
  return { added, removed };
}

/**
 * @param {string} repo
 * @param {string} from a commit or tree
 * @param {string|null} to a commit or tree; null: the worktree with its untracked files (through a throwaway index)
 * @param {{ blobs?: string[] }} [o] the paths whose whole text is wanted
 * @returns {FileChange[]} one per changed file
 */
export function fileChanges(repo, from, to, { blobs = [] } = {}) {
  const dir = to === null ? mkdtempSync(join(tmpdir(), "diff-read-")) : null;
  const env = dir ? { ...process.env, GIT_INDEX_FILE: join(dir, "index") } : process.env;
  const git = (...a) => execFileSync("git", ["-C", repo, "--literal-pathspecs", "-c", "core.quotePath=false", ...a], { env, maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  try {
    if (dir) { git("read-tree", "HEAD"); git("add", "-A"); }
    const range = dir ? ["--cached", from] : [from, to];
    const raw = git("diff", "--raw", "--abbrev=40", "-z", ...FLAGS, ...range).toString("utf8").split("\0").filter(Boolean);
    const files = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [oldMode, newMode, oldId, newId, status] = raw[i].slice(1).split(" ");
      files.push({ path: raw[i + 1], status: status[0], special: !REGULAR.test(oldMode) || !REGULAR.test(newMode), oldId, newId });
    }
    // the patch lists the files in the same order, one section each; when that is not so (a file that became a
    // symlink has two sections), each file is read by itself
    const sections = files.length ? git("diff", ...LINE_FLAGS, ...FLAGS, ...range).toString("utf8").split(/^(?=diff --git )/m).filter((s) => s.startsWith("diff --git ")) : [];
    const patchOf = (f, i) => (sections.length === files.length ? sections[i] : git("diff", ...LINE_FLAGS, ...FLAGS, ...range, "--", f.path).toString("utf8"));
    const want = new Set(blobs);
    const blob = (id) => {
      if (/^0+$/.test(id)) return null;
      if (Number(git("cat-file", "-s", id).toString("utf8")) > MAX_BLOB) return null;
      return git("cat-file", "blob", id).toString("utf8");
    };
    return files.map((f, i) => ({
      path: f.path, status: f.status, special: f.special,
      before: want.has(f.path) && !f.special ? blob(f.oldId) : null,
      after: want.has(f.path) && !f.special ? blob(f.newId) : null,
      ...linesOf(patchOf(f, i)),
    }));
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}
