import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { EMPTY_TREE, fileChanges } from "./diff-read.mjs";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "diff-read-test-"));
  const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  const write = (f, txt) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), txt); };
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  write("a.txt", "one\ntwo\nthree\n");
  write("src/[id]/gone.ts", "bye\n");
  write("same.txt", "same\n");
  const base = commit("base");
  return { dir, git, write, commit, base, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const by = (changes) => Object.fromEntries(changes.map((c) => [c.path, c]));

test("fileChanges reads an edit, an added file and a deletion between two commits; texts only for blobs", () => {
  const r = repo();
  try {
    r.write("a.txt", "one\n-- two\n++ three\n");
    r.write("src/café.ts", "new\n");
    rmSync(join(r.dir, "src/[id]/gone.ts"));
    const head = r.commit("change");
    const c = by(fileChanges(r.dir, r.base, head, { blobs: ["a.txt", "src/café.ts"] }));
    assert.deepEqual(Object.keys(c).sort(), ["a.txt", "src/[id]/gone.ts", "src/café.ts"]);
    assert.deepEqual(c["a.txt"], { path: "a.txt", status: "M", special: false, before: "one\ntwo\nthree\n", after: "one\n-- two\n++ three\n", added: ["-- two", "++ three"], removed: ["two", "three"] });
    assert.deepEqual(c["src/café.ts"], { path: "src/café.ts", status: "A", special: false, before: null, after: "new\n", added: ["new"], removed: [] });
    assert.deepEqual(c["src/[id]/gone.ts"], { path: "src/[id]/gone.ts", status: "D", special: false, before: null, after: null, added: [], removed: ["bye"] });
    assert.equal(fileChanges(r.dir, EMPTY_TREE, r.base).length, 3);
    assert.deepEqual(fileChanges(r.dir, head, head), []);
  } finally { r.done(); }
});

test("fileChanges with to === null reads the worktree, untracked files included, and leaves its index alone", () => {
  const r = repo();
  try {
    r.write("a.txt", "one\n2\nthree\n");
    r.write("new/file.md", "hello\n");
    const c = by(fileChanges(r.dir, r.base, null, { blobs: ["new/file.md"] }));
    assert.deepEqual(Object.keys(c).sort(), ["a.txt", "new/file.md"]);
    assert.deepEqual([c["a.txt"].added, c["a.txt"].removed, c["a.txt"].before], [["2"], ["two"], null]);
    assert.equal(c["new/file.md"].after, "hello\n");
    assert.match(r.git("status", "--porcelain"), /\?\? new\//);
  } finally { r.done(); }
});

test("an attribute that calls a file binary does not hide its lines; a symlink is marked and never read", () => {
  const r = repo();
  try {
    r.write(".gitattributes", "*.env -diff\n");
    r.write("prod.env", "FLAG=true\n");
    rmSync(join(r.dir, "a.txt"));
    symlinkSync("same.txt", join(r.dir, "a.txt"));
    const c = by(fileChanges(r.dir, r.base, null, { blobs: ["a.txt"] }));
    assert.deepEqual(c["prod.env"].added, ["FLAG=true"]);
    assert.deepEqual([c["a.txt"].special, c["a.txt"].before, c["a.txt"].after], [true, null, null]);
    assert.deepEqual(c["a.txt"].removed, ["one", "two", "three"]);
  } finally { r.done(); }
});
