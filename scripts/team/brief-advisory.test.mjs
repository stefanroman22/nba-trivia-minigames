// brief.mjs and private security advisories (scripts/security/lib/advisory.mjs): the read-only token, exit 4, the
// earlier copy, and the gate comment read from the ticket's comments. Runs the real script on throwaway run dirs under
// .team/run/, a throwaway board (BOARD_DIR) and a fake `gh` first on PATH: no network, no real advisory.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { delimiter, join, resolve } from "node:path";
import { ROOT } from "../lib/team-config.mjs";
import { RUN_ROOT } from "./lib/state.mjs";

const ID = "GHSA-2345-6789-cfgh", ID2 = "GHSA-wxvq-rpmj-hgfc";
const made = [];
const scratch = mkdtempSync(join(os.tmpdir(), "brief-advisory-test-"));
after(() => { for (const d of [...made, scratch]) rmSync(d, { recursive: true, force: true }); });

// a fake gh: answers a draft for any id, or fails like a refused token (FAKE_GH_FAIL=1); logs every call
const bin = join(scratch, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
require("fs").appendFileSync(${JSON.stringify(join(scratch, "gh.log"))}, process.argv.slice(2).join(" ") + " token=" + (process.env.GH_TOKEN || "") + "\\n");
if (process.env.FAKE_GH_FAIL) { console.error("gh: Bad credentials (HTTP 401)"); process.exit(1); }
const id = process.argv.at(-1).split("/").pop();
console.log(JSON.stringify({ ghsa_id: id, state: "draft", summary: "fake " + id, description: "## 1. [HIGH] Fake group\\n### Fix steps\\n1. Scope the query in \`backend/users/views.py\`\\n2. Check membership in \`backend/users/rooms.py\`\\n3. Add a test in \`backend/users/tests/test_rooms.py\`\\n" }));
`);
chmodSync(join(bin, "gh"), 0o755);

function brief(name, card, env = {}) {
  const slug = `zz-brief-adv-test-${process.pid}-${name}`;
  const dir = resolve(RUN_ROOT, slug);
  if (!made.includes(dir)) made.push(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "card.json"), JSON.stringify({ id: `test-${name}`, title: "Test card", priority: "P2", target: "dev", ...card }));
  writeFileSync(resolve(dir, "classify.json"), JSON.stringify({ difficulty: "standard", docs: [] }));
  const r = spawnSync(process.execPath, [resolve(ROOT, "scripts/team/brief.mjs"), slug], { encoding: "utf8",
    env: { ...process.env, SECURITY_ADVISORY_TOKEN: "", SECURITY_ADVISORY_READ_TOKEN: "", PATH: `${bin}${delimiter}${process.env.PATH}`, ...env } });
  const out = r.stdout.trim() ? JSON.parse(r.stdout) : null;
  return { status: r.status, out, stderr: r.stderr, dir, brief: existsSync(resolve(dir, "brief.md")) ? readFileSync(resolve(dir, "brief.md"), "utf8") : "" };
}
// a fake gh needs a POSIX shebang; .env.team with a real read token would fill the "no token" case
const skip = process.platform === "win32" ? "the fake gh needs a POSIX shebang" : false;
const envTeam = resolve(ROOT, ".env.team");
const hasReadToken = existsSync(envTeam) && /^SECURITY_ADVISORY_READ_TOKEN=./m.test(readFileSync(envTeam, "utf8"));
const spec = `## Security scan\nSecurity advisory (private): ${ID}\nWork order: read the advisory first.`;

test("no read token: exit 4 with the owner question, no brief, gh never called", { skip: skip || (hasReadToken && ".env.team holds a read token") }, () => {
  const r = brief("notoken", { spec });
  assert.equal(r.status, 4);
  assert.equal(r.out.error, "advisory-unreadable");
  assert.deepEqual(r.out.advisories, [ID]);
  assert.match(r.out.ownerQuestion, /SECURITY_ADVISORY_READ_TOKEN/);
  assert.equal(r.brief, "");
  assert.equal(existsSync(join(scratch, "gh.log")), false);
});

test("read token: advisory.md written, the section added, the plan taken from the advisory; a refusal later reuses the copy", { skip }, () => {
  const ok = brief("read", { spec }, { SECURITY_ADVISORY_READ_TOKEN: "read-tok", SECURITY_ADVISORY_TOKEN: "write-tok" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(ok.out.advisories, [ID]);
  assert.deepEqual(ok.out.planFiles, ["backend/users/views.py", "backend/users/rooms.py", "backend/users/tests/test_rooms.py"]);
  assert.match(ok.brief, /## Private security advisory/);
  assert.match(readFileSync(resolve(ok.dir, "advisory.md"), "utf8"), new RegExp(`<advisory id="${ID}">`));
  assert.match(readFileSync(join(scratch, "gh.log"), "utf8"), /token=read-tok/, "the read-only token, never the write one");
  const stale = brief("read", { spec }, { SECURITY_ADVISORY_READ_TOKEN: "read-tok", FAKE_GH_FAIL: "1" });
  assert.equal(stale.status, 0);
  assert.match(stale.stderr, /using the copy fetched by an earlier run/);
  // a copy without a block for every id the card names now does not count
  const more = brief("read", { spec: `${spec}\nSecurity advisory (private): ${ID2}` }, { SECURITY_ADVISORY_READ_TOKEN: "read-tok", FAKE_GH_FAIL: "1" });
  assert.equal(more.status, 4);
  assert.match(more.out.ownerQuestion, /refused/);
});

test("a card with its own plan keeps it; a card without an advisory line is untouched", { skip }, () => {
  const own = brief("own", { spec: `${spec}\n1. Edit \`src/views/Admin.tsx\`.\n2. Edit \`src/views/Home.tsx\`.\n3. Edit \`src/views/Play.tsx\`.` }, { SECURITY_ADVISORY_READ_TOKEN: "read-tok" });
  assert.equal(own.status, 0, own.stderr);
  assert.ok(own.out.planFiles.includes("src/views/Admin.tsx"));
  const plain = brief("plain", { spec: `Rewrite the share text. ${ID} is mentioned but not as an advisory line.` });
  assert.equal(plain.status, 0);
  assert.equal(plain.out.advisories, undefined);
  assert.doesNotMatch(plain.brief, /Private security advisory/);
});

test("Target = main: the newest gate comment is read from the board; one with no advisory holds the card", { skip }, () => {
  const board = join(scratch, "board");
  mkdirSync(board, { recursive: true });
  const body = join(scratch, "body.md");
  writeFileSync(body, "Change the room view.");
  const run = (...a) => spawnSync(process.execPath, [resolve(ROOT, "scripts/board.mjs"), ...a], { encoding: "utf8", env: { ...process.env, BOARD_DIR: board } });
  const id = JSON.parse(run("create-card", "Gate test card", "--category", "backend", "--priority", "P2", "--target", "main", "--body-file", body).stdout).id;
  run("comment", id, `Security gate blocked the push to main (1 high/critical finding(s): 1 high). The details are in the private draft advisory below.\nSecurity advisory (private): ${ID2}`);
  const env = { BOARD_DIR: board, SECURITY_ADVISORY_READ_TOKEN: "read-tok" };
  const got = brief("gate", { id, target: "main", spec: "Change the room view." }, env);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(got.out.advisories, [ID2]);
  run("comment", id, "Security gate blocked the push to main (1 high/critical finding(s): 1 high). The details could not be stored privately (no advisory was created), so they are not here. Re-run the gate once the advisory token is set.");
  const held = brief("gate", { id, target: "main", spec: "Change the room view." }, env);
  assert.equal(held.status, 4, "the earlier advisory.md does not cover a newer, unstored gate result");
  assert.match(held.out.ownerQuestion, /re-runs the gate/);
  // the owner releases the held card: a decision newer than the unstored gate comment lets the next build run
  const note = join(scratch, "note.md");
  writeFileSync(note, "Token set, ship it again.");
  const dec = spawnSync(process.execPath, [resolve(ROOT, "scripts/board.mjs"), "decide", id, "answer", "--note-file", note], { encoding: "utf8", env: { ...process.env, BOARD_DIR: board, TEAM_PIPELINE_RUN: "" } });
  assert.equal(dec.status, 0, dec.stderr);
  const released = brief("gate", { id, target: "main", spec: "Change the room view." }, env);
  assert.equal(released.status, 0, released.stderr);
  assert.equal(released.out.advisories, undefined);
  const unread = brief("gate-unread", { id: "t-20261209-no-such-card", target: "main", spec: "Change the room view." }, env);
  assert.equal(unread.status, 0);
  assert.ok(unread.out.commentsUnread, "a failed comment read is in the output");
});
