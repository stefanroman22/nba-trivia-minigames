// The owner gate against real git repositories (throwaway, in the temp dir): what a commit's patch id survives, and
// what commitsBetween reads from history that a careless reader would miss.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { commitsBetween } from "./promote-gate.mjs";
import { promotable, trailerLine } from "./lib/owner-rules.mjs";
import { commitPatchId, worktreePatchId, branchPatchId } from "./lib/patch-id.mjs";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  const write = (f, txt) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), txt); };
  const commit = (msg, ...extra) => { git("add", "-A"); git("commit", "-q", "--allow-empty", "-m", msg, ...extra); return git("rev-parse", "HEAD"); };
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  write("src/a.ts", Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n") + "\n");
  write("backend/users/tokens.py", "x = 1\n");
  commit("base");
  return { dir, git, write, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a worktree's id is the id of the commit made from it, and survives a rebase onto moved context", () => {
  const r = repo();
  try {
    r.git("checkout", "-q", "-b", "card");
    r.write("src/a.ts", Array.from({ length: 30 }, (_, i) => (i === 15 ? "line 15 changed" : `line ${i}`)).join("\n") + "\n");
    r.write("src/new.ts", "export const n = 1;\n");
    rmSync(join(r.dir, "backend/users/tokens.py"));
    const reviewed = worktreePatchId(r.dir);
    assert.match(reviewed, /^[0-9a-f]{40}$/);
    assert.equal(r.git("status", "--porcelain").includes("?? src/new.ts"), true, "the worktree's own index is untouched");
    const sha = r.commit("feat: card");
    assert.equal(commitPatchId(r.dir, sha), reviewed);
    // dev moves a line right next to the change (inside the 3 lines of context a normal diff would carry)
    r.git("checkout", "-q", "main");
    r.write("src/a.ts", Array.from({ length: 30 }, (_, i) => (i === 13 ? "line 13 moved on dev" : `line ${i}`)).join("\n") + "\n");
    r.commit("dev moved");
    r.git("checkout", "-q", "card");
    r.git("rebase", "-q", "main");
    assert.equal(commitPatchId(r.dir, "HEAD"), reviewed, "a rebase does not change the id");
    assert.equal(branchPatchId(r.dir, "main", "card"), reviewed);
    // an edit after the review does
    r.write("src/new.ts", "export const n = 2;\n");
    assert.notEqual(worktreePatchId(r.dir), null);
    r.git("commit", "-q", "-a", "--amend", "--no-edit");
    assert.notEqual(commitPatchId(r.dir, "HEAD"), reviewed);
  } finally { r.done(); }
});

test("a clean worktree has no id", () => {
  const r = repo();
  try { assert.equal(worktreePatchId(r.dir), null); } finally { r.done(); }
});

test("commitsBetween reads trailers from the trailer block only, and file names as they are", async () => {
  const r = repo();
  try {
    r.git("checkout", "-q", "-b", "dev");
    // 1. a cleared commit
    r.write("src/b.ts", "b\n");
    r.commit("feat: b");
    r.git("commit", "-q", "--amend", "--no-edit", "--trailer", trailerLine("agent", commitPatchId(r.dir, "HEAD")));
    // 2. the trailer text in prose, plus a field separator and a fake file name in the message
    r.write("src/c.ts", "c\n");
    r.write("backend/users/session_cookie.py", "y = 1\n");
    r.commit("feat: c\n\nOwner-Review: agent\n\x1fdocs/readme.md\n\nNotes that end the message.");
    // 3. a pure rename of an auth file, and a non-ASCII migration name
    renameSync(join(r.dir, "backend/users/tokens.py"), join(r.dir, "backend/users/cookies.py"));
    r.write("backend/users/migrations/0017_café.py", "m = 1\n");
    r.commit("refactor: rename");
    const [rename, prose, cleared] = await commitsBetween(r.dir, "main", "dev");
    assert.deepEqual(cleared.trailers.length, 1);
    assert.deepEqual(prose.trailers, [], "a line in the middle of a message is not a trailer");
    assert.deepEqual(prose.files.sort(), ["backend/users/session_cookie.py", "src/c.ts"]);
    assert.deepEqual(rename.files.sort(), ["backend/users/cookies.py", "backend/users/migrations/0017_café.py", "backend/users/tokens.py"]);
    const verdict = promotable([rename, prose, cleared], { mode: "approved" });
    assert.equal(verdict.eligible, false);
    assert.deepEqual(verdict.blocking.map((b) => b.subject).sort(), ["feat: c", "refactor: rename"]);
    assert.equal(promotable([cleared], { mode: "approved" }).eligible, true);
  } finally { r.done(); }
});

test("a merge that changes a file itself is seen; a clean merge is not held against dev", async () => {
  const r = repo();
  try {
    r.git("checkout", "-q", "-b", "dev");
    r.write("src/d.ts", "d\n");
    r.commit("feat: d");
    r.git("commit", "-q", "--amend", "--no-edit", "--trailer", trailerLine("agent", commitPatchId(r.dir, "HEAD")));
    r.git("checkout", "-q", "main");
    r.write("docs/note.md", "hotfix note\n");
    r.commit("docs: note");
    r.git("checkout", "-q", "dev");
    r.git("merge", "-q", "--no-ff", "main", "-m", "back-merge main into dev");
    const clean = await commitsBetween(r.dir, "main", "dev");
    assert.deepEqual(clean.find((c) => c.parents === 2).files, []);
    assert.equal(promotable(clean, { mode: "approved" }).eligible, true);
    // the same merge again, this time with an auth file edited inside it
    r.git("reset", "-q", "--hard", "HEAD~1");
    r.git("merge", "-q", "--no-ff", "--no-commit", "main");
    r.write("backend/users/tokens.py", "x = 2\n");
    r.commit("back-merge main into dev");
    const evil = await commitsBetween(r.dir, "main", "dev");
    const merge = evil.find((c) => c.parents === 2);
    assert.deepEqual(merge.files, ["backend/users/tokens.py"]);
    assert.equal(merge.patchId, null);
    const verdict = promotable(evil, { mode: "approved" });
    assert.equal(verdict.eligible, false);
    assert.match(verdict.blocking[0].why, /auth/);
  } finally { r.done(); }
});

test("every workflow step that runs the promote gate gives it the read-only advisory token", () => {
  const dir = new URL("../../.github/workflows/", import.meta.url);
  const runs = [];
  for (const f of readdirSync(dir)) for (const step of readFileSync(new URL(f, dir), "utf8").split(/^ {6}- /m)) {
    if (/^\s+node .*promote-gate\.mjs/m.test(step)) runs.push([f, step.includes("          SECURITY_ADVISORY_READ_TOKEN: ${{ secrets.SECURITY_ADVISORY_READ_TOKEN }}")]);
  }
  assert.deepEqual(runs, [["auto-promote.yml", true], ["dev-ci.yml", true]]);
});
