// node --test scripts/lib/board-store.test.mjs — the board's store (lib/board-store.mjs): a plain directory, and the
// branch store against a throwaway bare repository (no network): two writers, one rejected push, both writes kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claimTicket, editor, readLog, readTicket, sweepTicket, touchTicket } from "./board-model.mjs";
import { dirStore, gitStore, README } from "./board-store.mjs";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "board-store-test-"));
const git = (cwd, ...a) => {
  const r = spawnSync("git", a, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};

test("dir store: writes, overwrites and deletes files; a null mutation writes nothing", () => {
  const dir = tmp();
  try {
    const s = dirStore(path.join(dir, "board"));
    assert.deepEqual(s.read(), {});
    assert.equal(s.update(() => ({ files: { "a/b.json": "1\n", "c.md": "x" }, result: "ok" })), "ok");
    assert.equal(readFileSync(path.join(dir, "board/a/b.json"), "utf8"), "1\n");
    assert.equal(readFileSync(path.join(dir, "board/README.md"), "utf8"), README);
    s.update((f) => { const n = { ...f, "a/b.json": "2\n" }; delete n["c.md"]; return { files: n }; });
    assert.equal(existsSync(path.join(dir, "board/c.md")), false);
    assert.equal(String(s.read()["a/b.json"]), "2\n");
    assert.equal(s.update(() => null), undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("git store: two writers on one branch, the second push is rejected and retried, both writes survive", () => {
  const dir = tmp();
  try {
    const remote = path.join(dir, "remote.git");
    git(dir, "init", "-q", "--bare", remote);
    const clone = (name) => {
      const c = path.join(dir, name);
      git(dir, "init", "-q", c);
      git(c, "remote", "add", "origin", remote);
      return c;
    };
    const a = gitStore({ cwd: clone("a"), branch: "team-state-test" });
    const b = gitStore({ cwd: clone("b"), branch: "team-state-test" });

    // the first write creates the branch (a root commit)
    a.update((f) => ({ files: { ...f, "tickets/one.md": "one\n" }, message: "one" }));
    assert.equal(String(b.read()["tickets/one.md"]), "one\n");

    // writer A reads, then B commits and pushes before A pushes: A's push is rejected, A re-reads and re-applies
    let calls = 0;
    a.update((f) => {
      calls += 1;
      if (calls === 1) b.update((g) => ({ files: { ...g, "tickets/two.md": "two\n" }, message: "two" }));
      return { files: { ...f, "tickets/three.md": `three after ${Object.keys(f).filter((k) => k.startsWith("tickets/")).length}\n` }, message: "three" };
    });
    assert.equal(calls, 2, "A's mutation ran again after its push was rejected");

    const files = b.read();
    assert.equal(String(files["tickets/one.md"]), "one\n");
    assert.equal(String(files["tickets/two.md"]), "two\n");
    assert.equal(String(files["tickets/three.md"]), "three after 2\n", "A re-applied its change on top of B's");
    assert.equal(String(files["README.md"]), README);
    // fast-forward history only: three commits, one parent each
    const log = git(remote, "log", "--format=%s|%P", "team-state-test").split("\n");
    assert.deepEqual(log.map((l) => l.split("|")[0]), ["three", "two", "one"]);
    assert.ok(log.every((l) => l.split("|")[1].split(" ").filter(Boolean).length <= 1));
    // binary content and an unchanged write
    a.update((f) => ({ files: { ...f, "tickets/x.files/img.png": Buffer.from([0, 255, 10, 13, 0]) } }));
    assert.deepEqual([...b.read()["tickets/x.files/img.png"]], [0, 255, 10, 13, 0]);
    const head = git(remote, "rev-parse", "team-state-test");
    a.update((f) => ({ files: f }));
    assert.equal(git(remote, "rev-parse", "team-state-test"), head, "a write that changes nothing makes no commit");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("git store: two claims at the same moment give one winner; a heartbeat that lands first beats the sweep", () => {
  const dir = tmp();
  try {
    const remote = path.join(dir, "remote.git");
    git(dir, "init", "-q", "--bare", remote);
    const store = (name) => {
      const c = path.join(dir, name);
      git(dir, "init", "-q", c);
      git(c, "remote", "add", "origin", remote);
      return gitStore({ cwd: c, branch: "team-state-test" });
    };
    const a = store("a"), b = store("b");
    const id = "t-20261224-race";
    const put = (s, now, fn) => s.update((files) => { const ed = editor(files, now); fn(ed); return { files: ed.done(), message: "w" }; });
    put(a, "2026-12-24T08:00:00.000Z", (ed) => ed.put(id, { title: "Race", status: "To Do", createdAt: ed.now }, "## Goal\nx\n"));

    // both read To Do; B's claim is pushed first, so A's push is rejected and its check runs again on B's board
    let calls = 0;
    assert.throws(() => put(a, "2026-12-24T09:00:00.000Z", (ed) => {
      calls += 1;
      claimTicket(ed, id, { token: "token-a" });
      if (calls === 1) put(b, "2026-12-24T09:00:00.000Z", (e) => claimTicket(e, id, { token: "token-b" }));
    }), { code: "REFUSED" });
    assert.equal(calls, 2);
    let files = b.read();
    assert.equal(readTicket(files, id).meta.holder, "token-b");
    assert.equal(readLog(files, id).filter((l) => l.kind === "claim").length, 1);

    // the sweep saw a dead run; its heartbeat is pushed before the sweep is
    calls = 0;
    assert.throws(() => put(a, "2026-12-24T11:00:00.000Z", (ed) => {
      calls += 1;
      sweepTicket(ed, id, { maxAgeMin: 90 });
      if (calls === 1) put(b, "2026-12-24T10:59:59.000Z", (e) => touchTicket(e, id, { token: "token-b" }));
    }), { code: "REFUSED" });
    assert.equal(calls, 2);
    files = b.read();
    assert.deepEqual([readTicket(files, id).meta.status, readTicket(files, id).meta.holder], ["In progress", "token-b"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("git store: 10 board.mjs writes at once from one checkout and its worktree (one .git) all land, each once", async () => {
  const dir = tmp();
  try {
    const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
    const remote = path.join(dir, "remote.git");
    git(dir, "init", "-q", "--bare", remote);
    // a checkout holding board.mjs and what it imports, committed so a worktree of it has them too (the two lanes)
    const root = path.join(dir, "root");
    for (const p of ["scripts/lib", "scripts/team/lib", "scripts/check-core/lib", "scripts/board.mjs", ".claude/team/config.json"]) {
      mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      cpSync(path.join(REPO, p), path.join(root, p), { recursive: true });
    }
    git(dir, "init", "-q", root);
    for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"], ["gc.auto", "0"], ["core.autocrlf", "false"]]) git(root, "config", k, v);
    git(root, "remote", "add", "origin", remote);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "scripts");
    const lane = path.join(dir, "lane");
    git(root, "worktree", "add", "-q", "--detach", lane);
    const env = { ...process.env, TEAM_STATE_BRANCH: "team-state-test", TEAM_STATE_REMOTE: "origin" };
    for (const k of ["BOARD_DIR", "TEAM_STATE_TOKEN", "TEAM_PIPELINE_RUN"]) delete env[k];
    const runIn = (cwd, args) => new Promise((res) => {
      const p = spawn(process.execPath, [path.join(cwd, "scripts/board.mjs"), ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", err = "";
      p.stdout.on("data", (d) => { out += d; });
      p.stderr.on("data", (d) => { err += d; });
      p.on("exit", (code) => res({ code, out: out.trim(), err: err.trim() }));
    });
    const body = path.join(dir, "body.md");
    writeFileSync(body, "## Goal\nparallel\n");
    const created = await runIn(root, ["create-card", "Parallel writes", "--body-file", body]);
    assert.equal(created.code, 0, created.err);
    const id = JSON.parse(created.out).id;

    const N = 10;
    const results = await Promise.all(Array.from({ length: N }, (_, i) => runIn(i % 2 ? lane : root, ["comment", id, `write ${i}`, "--by", "owner-agent"])));
    results.forEach((r, i) => assert.equal(r.code, 0, `write ${i}: ${r.err}`));

    const files = gitStore({ cwd: root, branch: "team-state-test" }).read();
    const lines = String(files[`tickets/${id}.log.jsonl`]).trim().split("\n").map((l) => JSON.parse(l).text);
    for (let i = 0; i < N; i++) assert.equal(lines.filter((t) => t === `write ${i}`).length, 1, `write ${i} is there once`);
    assert.equal(lines.length, N);
    // one commit per write, fast-forward only
    assert.equal(git(remote, "rev-list", "--count", "team-state-test"), String(N + 1));
    assert.equal(git(remote, "rev-list", "--merges", "--count", "team-state-test"), "0");

    // four runs claim it at once: one wins, the others exit 4
    const claims = await Promise.all(Array.from({ length: 4 }, (_, i) => runIn(i % 2 ? lane : root, ["claim", id])));
    assert.deepEqual(claims.map((r) => r.code).sort(), [0, 4, 4, 4], claims.map((r) => r.err).join(" | "));
    const now = readTicket(gitStore({ cwd: root, branch: "team-state-test" }).read(), id).meta;
    assert.equal(`claimed ${now.holder}`, claims.find((r) => r.code === 0).out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
