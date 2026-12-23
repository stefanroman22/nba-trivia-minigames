// node --test scripts/team/owner-gate.test.mjs — owner-gate.mjs from the review to the stamp, on throwaway
// repositories. The scripts are copied into a temporary root (its run dirs, not this checkout's) next to a stand-in for
// scripts/security/lib/advisory.mjs, so no test reaches GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commitsBetween } from "./promote-gate.mjs";
import { promotable } from "./lib/owner-rules.mjs";
import { namedFiles } from "./lib/clear-classes.mjs";
import { commitPatchId } from "./lib/patch-id.mjs";

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixture = (n) => JSON.parse(readFileSync(path.join(HERE, `scripts/team/lib/fixtures/clears/${n}.json`), "utf8"));
const ADVISORY = "GHSA-2345-6789-cfgh";
const DESCRIPTION = "## 1. [MEDIUM] Vulnerable dependencies\n### Affected files\n- `package-lock.json` — semver@7.7.2: an advisory [medium, confidence 8, fp 0123456789abcdef]\n";
const APPROVE = { verdict: "approve", reasons: [], checked: ["tests"] };

function setup(card = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "owner-gate-"));
  const [root, repo] = [path.join(dir, "root"), path.join(dir, "repo")];
  for (const p of ["scripts/lib", "scripts/team", "scripts/seo/lib/seo-paths.mjs", ".claude/team/config.json"]) {
    mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    cpSync(path.join(HERE, p), path.join(root, p), { recursive: true });
  }
  const put = (base) => (f, text) => { mkdirSync(path.dirname(path.join(base, f)), { recursive: true }); writeFileSync(path.join(base, f), text); };
  put(root)("scripts/security/lib/advisory.mjs", `export const readAdvisory = (id, { token }) => { if (token !== "read-only") throw new Error("refused"); return { id, state: "draft", created_at: new Date(Date.now() - 86400000).toISOString(), description: ${JSON.stringify(DESCRIPTION)} }; };\n`);
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "commit.gpgsign=false", ...a], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  execFileSync("git", ["init", "-q", "-b", "dev", repo]);
  git("config", "user.name", "t"); git("config", "user.email", "t@t"); git("config", "commit.gpgsign", "false");
  const write = put(repo);
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  const run = put(path.join(root, ".team/run/card"));
  const review = (v) => run("owner-review.json", JSON.stringify(v));
  const setCard = (more) => run("card.json", JSON.stringify({ id: "t-1", title: "A card", spec: "", target: "dev", ...more }));
  setCard(card);
  const gate = (args, env = {}) => {
    const r = spawnSync(process.execPath, [path.join(root, "scripts/team/owner-gate.mjs"), ...args, "--repo", repo], { encoding: "utf8", env: { ...process.env, SECURITY_ADVISORY_READ_TOKEN: "read-only", ...env } });
    assert.ok(r.stdout.trim(), r.stderr);
    return JSON.parse(r.stdout);
  };
  const state = () => JSON.parse(readFileSync(path.join(root, ".team/run/card/state.json"), "utf8"));
  return { repo, git, write, commit, review, gate, state, card: setCard, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const lockOf = (n) => fixture(n).changes.find((c) => c.path === "package-lock.json");

test("a security fix its advisory names ships as class 1, is stamped with both trailers and may be promoted", async () => {
  const t = setup({ spec: `## Security scan\nSecurity advisory (private): ${ADVISORY}\n` });
  try {
    const { before, after } = lockOf("37");
    t.write("package-lock.json", before);
    const base = t.commit("base");
    t.write("package-lock.json", after);
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base]);
    assert.deepEqual([out.action, out.clearedBy, out.promotable, out.classes], ["ship", "agent", true, ["security-fix: package-lock.json"]]);
    t.commit("fix: pins");
    const stamped = t.gate(["stamp", "card", "--onto", base]);
    assert.equal(stamped.ok, true, stamped.why);
    assert.match(t.git("show", "-s", "--format=%B", "HEAD"), new RegExp(`Owner-Review: agent [0-9a-f]{40}\\nSecurity-Advisory: ${ADVISORY}$`));
    // the promote gate proves it again from the commit and the advisory the trailer names
    const asked = [];
    const readScope = async (text) => { asked.push(text); return { ids: [ADVISORY], text: DESCRIPTION, ...namedFiles(DESCRIPTION) }; };
    assert.equal(promotable(await commitsBetween(t.repo, base, "HEAD", { readScope }), { mode: "approved" }).eligible, true);
    assert.deepEqual(asked, [`Security advisory (private): ${ADVISORY}`]);
    assert.equal(promotable(await commitsBetween(t.repo, base, "HEAD", { readScope: async () => null }), { mode: "approved" }).eligible, false);
  } finally { t.done(); }
});

test("the same fix is held without a token, without the advisory line, and with an advisory trailer typed by hand", () => {
  const t = setup({ spec: `Security advisory (private): ${ADVISORY}` });
  try {
    const { before, after } = lockOf("37");
    t.write("package-lock.json", before);
    const base = t.commit("base");
    t.write("package-lock.json", after);
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base], { SECURITY_ADVISORY_READ_TOKEN: "" });
    assert.equal(out.action, "hold");
    assert.match(out.why, /no readable security advisory names this file/);
    assert.equal(out.needsYou, ".team/needs-you-card.json");
    t.review(APPROVE);
    assert.equal(t.gate(["card", "--base", base]).action, "ship");
    t.commit(`fix: pins\n\nSecurity-Advisory: ${ADVISORY}`);
    const stamped = t.gate(["stamp", "card", "--onto", base]);
    assert.equal(stamped.ok, false);
    assert.match(stamped.why, /already has an Owner-Review or Security-Advisory trailer/);
  } finally { t.done(); }
});

test("a card he approved that came back with a new migration number ships as his; a changed one is held", () => {
  const { approved, now } = JSON.parse(readFileSync(path.join(HERE, "scripts/team/lib/fixtures/clears/class6.json"), "utf8")).renumber;
  const t = setup({ held: { branch: "review/card", decision: "approved", note: "Ship it", offered: "Can it ship?" } });
  try {
    t.write("a.txt", "a\n");
    t.commit("base");
    t.git("checkout", "-q", "-b", "review");
    t.write(approved[0].path, approved[0].after);
    t.git("update-ref", "refs/remotes/origin/review/card", t.commit("wip"));
    t.git("checkout", "-q", "dev");
    t.write("backend/trivia/migrations/0021_correctanswerstats.py", "x\n");
    const base = t.commit("dev moved");
    t.git("update-ref", "refs/remotes/origin/dev", base);
    t.write(now[0].path, now[0].after);
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base]);
    assert.deepEqual([out.action, out.clearedBy, out.promotable], ["ship", "owner", false], out.why);
    t.write(now[0].path, `${now[0].after}# one more line\n`);
    t.review(APPROVE);
    assert.equal(t.gate(["card", "--base", base]).action, "hold");
  } finally { t.done(); }
});

test("the daily reload case: approved with the privacy row he was offered ships as his; one more sentence is held", () => {
  const { now: [page], offered } = JSON.parse(readFileSync(path.join(HERE, "scripts/team/lib/fixtures/clears/class6.json"), "utf8")).row;
  const held = { branch: "review/card", decision: "approved", note: "With the offered text: A, ship it", offered };
  const t = setup({ held });
  const work = () => t.write("src/utils/dailyBoard.ts", "export const keep = true;\n");
  try {
    t.write(page.path, page.before);
    const base = t.commit("base");
    t.git("update-ref", "refs/remotes/origin/dev", base);
    t.git("checkout", "-q", "-b", "review");
    work();
    t.git("update-ref", "refs/remotes/origin/review/card", t.commit("wip"));
    t.git("checkout", "-q", "dev");
    work();
    t.write(page.path, page.after);
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base]);
    assert.deepEqual([out.action, out.clearedBy, out.promotable, out.classes], ["ship", "owner", false, [`same-as-approved (offered-row): ${page.path}`]], out.why);
    t.write(page.path, page.after.replace(page.added[0], `${page.added[0]}\n          <p>We also share it with partners.</p>`));
    t.review(APPROVE);
    const more = t.gate(["card", "--base", base]);
    assert.deepEqual([more.action, more.clearedBy], ["hold", null]);
    assert.match(more.why, /legal/);
    // "B: ship without the row": intake passes no offered text, so the same row is not his and what he saw still is
    t.card({ held: { ...held, note: "B: ship without the row", offered: "" } });
    t.write(page.path, page.after);
    t.review(APPROVE);
    const anyway = t.gate(["card", "--base", base]);
    assert.deepEqual([anyway.action, anyway.clearedBy], ["hold", null]);
    assert.match(anyway.why, /legal/);
    t.write(page.path, page.before);
    assert.deepEqual([t.gate(["card", "--base", base])].map((o) => [o.action, o.clearedBy]), [["ship", "owner"]]);
  } finally { t.done(); }
});

test("his 'change this' is not an approval: the same migration coming back is held", () => {
  const t = setup({ held: { branch: "review/card", decision: "changes", note: "Rename it", offered: "" } });
  const file = "backend/trivia/migrations/0022_x.py";
  try {
    t.write("a.txt", "a\n");
    const base = t.commit("base");
    t.git("update-ref", "refs/remotes/origin/dev", base);
    t.git("checkout", "-q", "-b", "review");
    t.write(file, "x\n");
    t.git("update-ref", "refs/remotes/origin/review/card", t.commit("wip"));
    t.git("checkout", "-q", "dev");
    t.write(file, "x\n");
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base]);
    assert.deepEqual([out.action, out.clearedBy], ["hold", null]);
    assert.match(out.why, /migration/);
  } finally { t.done(); }
});

test("a diff that cannot be read is a hold with JSON, not a crash", () => {
  const t = setup();
  try {
    t.write("a.txt", "a\n");
    t.commit("base");
    t.write("src/x.ts", "export const x = 1;\n");
    t.review(APPROVE);
    const out = t.gate(["card", "--base", "0123456789abcdef0123456789abcdef01234567"]);
    assert.equal(out.action, "hold");
    assert.match(out.why, /could not be read/);
    assert.equal(out.needsYou, ".team/needs-you-card.json");
  } finally { t.done(); }
});

test("a card without an owner-only file ships as before", () => {
  const t = setup();
  try {
    t.write("a.txt", "a\n");
    const base = t.commit("base");
    t.write("src/x.ts", "export const x = 1;\n");
    t.review(APPROVE);
    const out = t.gate(["card", "--base", base]);
    assert.deepEqual([out.action, out.clearedBy, out.promotable, out.classes], ["ship", "agent", true, []]);
  } finally { t.done(); }
});

test("a recovery ticket (target main): the committed reapply is judged too, and the approval is for the fix alone", () => {
  const t = setup({ target: "main", source: "logic-check fp:0123456789ab run:em-202612231000-lc-auth-01" });
  try {
    t.write("a.txt", "good\n");
    const base = t.commit("restored main");
    t.write("a.txt", "released\n"); t.commit("reapply");
    t.write("a.txt", "fixed\n");
    t.review(APPROVE);
    assert.equal(t.gate(["card", "--base", base]).action, "ship");
    const { ownerGate } = t.state();
    t.commit("fix");
    assert.equal(ownerGate.patchId, commitPatchId(t.repo, "HEAD"), "the id the recovery guard compares");
    // the release itself touched sign-in: a hold, although the fix does not
    t.write("backend/users/views.py", "x = 1\n"); t.commit("reapply with login");
    t.write("a.txt", "fixed again\n");
    t.review(APPROVE);
    assert.equal(t.gate(["card", "--base", base]).action, "hold");
  } finally { t.done(); }
});
