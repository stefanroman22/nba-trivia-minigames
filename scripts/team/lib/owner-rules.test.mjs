import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerOnlyHits, readVerdict, decide, promotable, clearedBy, trailerLine } from "./owner-rules.mjs";

const ui = ["src/Game Renderers/Wordle.tsx", "src/components/ScorePanel.tsx"];
const approve = { verdict: "approve", reasons: [], checked: ["390x844 screenshot"] };
const reject = { verdict: "reject", reasons: ["only Wordle got the fix; the rule applies to every game"], fixes: ["apply it in the shared ScorePanel"] };

test("owner-only surfaces are found by path", () => {
  assert.deepEqual(ownerOnlyHits(ui), []);
  const ids = (files) => ownerOnlyHits(files).map((h) => h.id);
  assert.deepEqual(ids(["src/app/privacy/page.tsx"]), ["legal"]);
  assert.deepEqual(ids(["src/app/(legal)/terms/page.tsx", "src/app/credits/page.tsx", "backend/users/consent.py"]), ["legal"]);
  assert.deepEqual(ids(["src/configurations/ads.ts", "src/components/AdsLoader.tsx", "src/components/ads/AdSlot.tsx", "src/app/layout.tsx"]), ["ads"]);
  assert.deepEqual(ids(["backend/users/authentication.py"]), ["auth"]);
  assert.deepEqual(ids(["backend/nba/settings.py"]), ["auth"]);
  for (const f of ["backend/users/views.py", "backend/users/strikes.py", "backend/users/models.py", "backend/backend/throttles.py", "backend/backend/urls.py", "backend/trivia/admin_api.py", "src/utils/Api.tsx", "src/components/LogInSignUp.tsx"]) assert.deepEqual(ids([f]), ["auth"], f);
  assert.deepEqual(ids(["backend/trivia/migrations/0018_gamesession_difficulty.py"]), ["migration"]);
  for (const f of ["multiplayer_server/src/index.js", "multiplayer_server/Procfile", "multiplayer_server/package-lock.json", "multiplayer_server/.railwayignore"]) assert.deepEqual(ids([f]), ["relay"], f);
  assert.deepEqual(ids(["multiplayer_server/test/rooms.integration.test.js", "multiplayer_server/scripts/sim_turngames.js"]), []);
  for (const f of [".github/workflows/dev-ci.yml", "backend/vercel.json", "vercel.json", "moderation_service/classifier.py", "backend/requirements.txt", "package-lock.json", "scripts/security/run.mjs", ".gitleaks.toml",
    ".claude/agents/stefan.md", ".claude/skills/ship/SKILL.md", ".claude/skills/team-run/SKILL.md", "docs/team/OWNER_PROFILE.md", "scripts/team/lib/touched.mjs", "scripts/team/hold.mjs", "scripts/team/intake.mjs",
    "scripts/lib/team-config.mjs", "scripts/lib/board-store.mjs", "scripts/lib/board-model.mjs", "scripts/board.mjs",
    "scripts/notify.mjs", "scripts/check-core/lib/state-store.mjs", ".claude/skills/team-report/SKILL.md", "CLAUDE.md"]) assert.deepEqual(ids([f]), ["ci"], f);
  for (const f of ["backend/trivia/data/wordle.json", "backend/trivia/data_static/x.json", "backend/trivia/questions/specs/who-are-ya.json", "backend/trivia/data_pipeline/publish_v3.py"]) assert.deepEqual(ids([f]), ["game-data"], f);
  assert.deepEqual(ids(["src\\motion\\tokens.ts"]), ["timing"]);
  assert.deepEqual(ids(["src/motion/variants.ts"]), ["timing"]);
  // tests of a protected area, the engines' own files, package.json and the rest of users/ are not owner-only
  assert.deepEqual(ids(["backend/users/tests/test_auth.py", "backend/users/test_session_cookie.py", "backend/users/leaderboard.py", "backend/users/friends.py", "package.json", ".claude/agents/frontend-engine.md", "scripts/team/brief.mjs"]), []);
});

test("a verdict file is read defensively", () => {
  assert.equal(readVerdict(null).verdict, null);
  assert.equal(readVerdict({ verdict: "APPROVED" }).verdict, null);
  assert.deepEqual(readVerdict({ verdict: "reject", reasons: "one" }).reasons, ["one"]);
});

test("approve ships with the agent trailer", () => {
  const d = decide({ files: ui, verdict: approve, round: 1 });
  assert.equal(d.action, "ship");
  assert.equal(d.trailer, "agent");
  assert.equal(d.promotable, true);
});

test("reject goes back twice, the third rejection is held for Stefan", () => {
  assert.equal(decide({ files: ui, verdict: reject, round: 1 }).action, "fix");
  assert.deepEqual(decide({ files: ui, verdict: reject, round: 2 }).fixes, ["apply it in the shared ScorePanel"]);
  const third = decide({ files: ui, verdict: reject, round: 3 });
  assert.equal(third.action, "hold");
  assert.match(third.why, /rejected 3 times/);
});

test("an approved change to an owner-only surface is held, and names the surface", () => {
  const d = decide({ files: [...ui, "src/app/privacy/page.tsx"], verdict: approve, round: 1 });
  assert.equal(d.action, "hold");
  assert.match(d.why, /legal text or consent/);
});

test("needs-owner and a missing verdict never ship", () => {
  assert.equal(decide({ files: ui, verdict: { verdict: "needs-owner", question: "Vercel Pro is needed: pay?" }, round: 1 }).why, "Vercel Pro is needed: pay?");
  assert.equal(decide({ files: ui, verdict: null, round: 1 }).action, "hold");
  assert.equal(decide({ files: ui, verdict: { verdict: "ok" }, round: 1 }).action, "hold");
});

test("Stefan's own approval ships anything to dev, with the owner trailer; an owner-only surface then waits for his promote", () => {
  const d = decide({ files: ["src/app/privacy/page.tsx"], verdict: null, round: 1, ownerDecision: "approved" });
  assert.deepEqual([d.action, d.trailer, d.promotable], ["ship", "owner", false]);
  const plain = decide({ files: ["src/views/Landpage.tsx"], verdict: null, round: 1, ownerDecision: "approved" });
  assert.deepEqual([plain.action, plain.trailer, plain.promotable], ["ship", "owner", true]);
});

const ID = (n) => String(n).repeat(40).slice(0, 40);
/** A commit as promote-gate reads it. `who`: "agent" | "owner" | null (no trailer). */
const c = (sha, who, files, extra = {}) => ({ sha, subject: `subject ${sha}`, files, parents: 1, patchId: ID(1), trailers: who ? [`${who} ${ID(1)}`] : [], ...extra });

test("a trailer clears a commit only when it is the single one and names the commit's own patch id", () => {
  assert.equal(clearedBy(c("a", "agent", ui)), "agent");
  assert.equal(clearedBy(c("a", "owner", ui)), "owner");
  assert.equal(clearedBy(c("a", null, ui)), null);
  assert.equal(clearedBy(c("a", "agent", ui, { patchId: ID(2) })), null, "the id of another diff");
  assert.equal(clearedBy(c("a", "agent", ui, { patchId: null })), null, "a merge has no id");
  assert.equal(clearedBy(c("a", null, ui, { trailers: ["agent"] })), null, "no id");
  assert.equal(clearedBy(c("a", null, ui, { trailers: [`agent ${ID(1)}`, `owner ${ID(1)}`] })), null, "two trailers");
  assert.equal(clearedBy(c("a", null, ui, { trailers: [`Agent ${ID(1)}`] })), null);
  assert.equal(trailerLine("agent", ID(1)), `Owner-Review: agent ${ID(1)}`);
});

test("auto-promote needs every commit cleared", () => {
  assert.equal(promotable([c("a1", "agent", ui)], { mode: "approved" }).eligible, true);
  assert.equal(promotable([c("a1", "agent", ui)], { mode: "off" }).eligible, false);
  assert.equal(promotable([c("a1", "agent", ui)]).eligible, false);
  assert.equal(promotable([], { mode: "approved" }).eligible, false);
  const mixed = promotable([c("a1", "agent", ui), c("b2", null, ["src/app/page.tsx"])], { mode: "approved" });
  assert.equal(mixed.eligible, false);
  assert.deepEqual(mixed.blocking.map((b) => b.sha), ["b2"]);
  const copied = promotable([c("x1", "agent", ui, { patchId: ID(7) })], { mode: "approved" });
  assert.equal(copied.eligible, false);
  assert.match(copied.blocking[0].why, /does not match its content/);
});

test("docs commits and clean merges do not block; a merge with its own changes does", () => {
  const docs = c("d1", null, ["docs/seo/owner-actions.md"]);
  const cleanMerge = c("m1", null, [], { parents: 2, patchId: null });
  assert.equal(promotable([c("a1", "agent", ui), docs, cleanMerge], { mode: "approved" }).eligible, true);
  assert.equal(promotable([docs], { mode: "approved" }).eligible, true);
  assert.equal(promotable([cleanMerge], { mode: "approved" }).eligible, false, "nothing new");
  const evil = promotable([c("a1", "agent", ui), c("m2", null, ["backend/users/tokens.py"], { parents: 2, patchId: null })], { mode: "approved" });
  assert.equal(evil.eligible, false);
  assert.deepEqual(evil.blocking.map((b) => b.sha), ["m2"]);
  assert.equal(promotable([c("m3", null, ["src/app/page.tsx"], { parents: 2, patchId: null })], { mode: "approved" }).eligible, false);
});

test("owner-only surfaces need Stefan's trailer, in docs too", () => {
  const legalByAgent = promotable([c("l1", "agent", ["src/app/terms/page.tsx"])], { mode: "approved" });
  assert.equal(legalByAgent.eligible, false);
  assert.match(legalByAgent.blocking[0].why, /legal/);
  // even with his trailer: a board approval can be written by anyone with push access, so he promotes these by hand
  assert.equal(promotable([c("l2", "owner", ["src/app/terms/page.tsx"])], { mode: "approved" }).eligible, false);
  assert.equal(promotable([c("l5", "owner", ["src/views/Landpage.tsx"])], { mode: "approved" }).eligible, true);
  assert.equal(promotable([c("l3", null, ["docs/legal/OPEN_ITEMS.md"])], { mode: "approved" }).eligible, false);
  assert.equal(promotable([c("l4", null, ["docs/team/OWNER_PROFILE.md"])], { mode: "approved" }).eligible, false);
});
