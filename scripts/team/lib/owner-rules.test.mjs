import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { insertRule } from "./guidelines.mjs";
import { OWNER_ONLY, contentHits, ownerOnlyHits, readVerdict, decide, promotable, clearedBy, trailerLine } from "./owner-rules.mjs";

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
  assert.deepEqual(ids(["src/components/PrivacySettingsButton.tsx"]), ["ads"]);
  for (const f of [".github/workflows/dev-ci.yml", "backend/vercel.json", "vercel.json", "moderation_service/classifier.py", "infra/x.sh", "next.config.ts"]) assert.deepEqual(ids([f]), ["ci"], f);
  for (const f of ["backend/requirements.txt", "backend/requirements-dev.txt", "package-lock.json"]) assert.deepEqual(ids([f]), ["deps"], f);
  for (const f of ["scripts/security/run.mjs", ".gitleaks.toml", ".security/ignore.json", ".security/scan-instructions.md",
    ".claude/agents/stefan.md", ".claude/skills/ship/SKILL.md", ".claude/skills/team-run/SKILL.md", "docs/team/OWNER_PROFILE.md", "scripts/team/lib/touched.mjs", "scripts/team/hold.mjs", "scripts/team/intake.mjs",
    "scripts/team/lib/owner-rules.mjs", "scripts/team/lib/clear-classes.mjs", "scripts/team/lib/diff-read.mjs", "scripts/team/lib/finding-scope.mjs", "scripts/team/lib/patch-id.mjs", "scripts/team/owner-gate.mjs", "scripts/team/promote-gate.mjs",
    "scripts/lib/team-config.mjs", "scripts/lib/board-store.mjs", "scripts/lib/board-model.mjs", "scripts/board.mjs",
    "scripts/notify.mjs", "scripts/check-core/lib/state-store.mjs", ".claude/skills/team-report/SKILL.md", "CLAUDE.md",
    // what decides whether a release passes: its list of checks, its rules, its tests
    "scripts/check-parallel/lanes.mjs", "scripts/test-site/run.mjs", "scripts/release-gate/lib/gate.mjs", "scripts/release-gate/run.mjs", "scripts/release-gate/workflow.test.mjs"]) assert.deepEqual(ids([f]), ["gate"], f);
  for (const f of ["backend/trivia/data/wordle.json", "backend/trivia/data_static/x.json", "backend/trivia/questions/specs/who-are-ya.json", "backend/trivia/data_pipeline/publish_v3.py"]) assert.deepEqual(ids([f]), ["game-data"], f);
  assert.deepEqual(ids(["src\\motion\\tokens.ts"]), ["timing"]);
  assert.deepEqual(ids(["src/motion/variants.ts"]), ["timing"]);
  // tests of a protected area, the engines' own files, package.json and the rest of users/ are not owner-only
  assert.deepEqual(ids(["backend/users/tests/test_auth.py", "backend/users/test_session_cookie.py", "backend/users/leaderboard.py", "backend/users/friends.py", "package.json", ".claude/agents/frontend-engine.md", "scripts/team/brief.mjs", "scripts/smoke/run.mjs"]), []);
});

// The list as it was before the classes (2026-12-22): whatever it held is still held by path.
const BEFORE = [
  /^(src\/app\/(\([^/]+\)\/)*(privacy|terms|credits)\/|src\/configurations\/legal\.ts$|src\/data\/photo-credits\.json$|docs\/legal\/|src\/components\/(Legal|PrivacySettings)|backend\/users\/(consent|retention|account_data)\.py$|LICENSE)/,
  /^(src\/app\/ads\.txt|src\/app\/layout\.tsx$|src\/configurations\/ads\.ts$|src\/components\/(Ads|ads\/))/,
  /^(backend\/users\/(?!tests?[/_])(views|urls|models|identity|strikes|admin_users_api|admin)\.py$|backend\/users\/(?!tests?[/_]).*(auth|token|session|permission|password|oauth|throttl|ban)|backend\/[^/]+\/(settings|urls|throttles|wsgi|asgi)\.py$|backend\/trivia\/admin_(api|urls)\.py$|src\/utils\/Api\.tsx$|src\/app\/providers\.tsx$|src\/components\/LogInSignUp\.tsx$)/i,
  /^backend\/[^/]+\/migrations\/\d/,
  /^multiplayer_server\/(?!test\/|scripts\/|README)/,
  /^(\.github\/|infra\/|moderation_service\/|scripts\/security\/|\.gitleaks\.toml$|(backend\/)?vercel\.json$|backend\/requirements[^/]*\.txt$|package-lock\.json$|next\.config\.|\.claude\/settings\.json$|\.claude\/team\/config\.json$|\.claude\/agents\/(stefan|code-reviewer)\.md$|\.claude\/skills\/(owner-review|owner-direction|owner-feedback|ship|team-run|team-report)\/|docs\/team\/OWNER_PROFILE\.md$|scripts\/team\/(lib\/(owner-rules|touched|state)|promote-gate|owner-gate|hold|intake)\.mjs$|scripts\/lib\/(team-config|board-store|board-model)\.mjs$|scripts\/(board|notify)\.mjs$|scripts\/check-core\/lib\/state-store\.mjs$|CLAUDE\.md$)/,
  /^(backend\/trivia\/(data|data_static|dynamic_data|data_pipeline)\/|backend\/trivia\/questions\/specs\/|public\/data\/)/,
  /^src\/motion\/(tokens|variants)\.ts$/,
];

test("every path the list held before the classes is still on it", () => {
  const repo = execFileSync("git", ["-C", fileURLToPath(new URL("../../..", import.meta.url)), "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
  const more = ["src/app/(legal)/terms/page.tsx", "src/components/PrivacySettingsPanel.tsx", "src/components/PrivacySettingsButton.tsx", "src/components/PrivacySettings/x.ts", "LICENSE", "infra/a", "next.config.mjs", "vercel.json", "backend/requirements-x.txt", ".claude/settings.json", "backend/users/ban_list.py", "public/data/x.json", "multiplayer_server/Dockerfile"];
  const held = [...repo, ...more].filter((f) => BEFORE.some((re) => re.test(f)));
  assert.ok(held.length > 60, `only ${held.length} paths to compare`);
  assert.deepEqual(held.filter((f) => !OWNER_ONLY.some((r) => r.re.test(f))), []);
});

test("an added line that switches ads on or writes a publisher id is found on any path, tests and docs aside", () => {
  const hit = (path, line) => contentHits([{ path, added: [line], removed: [] }]).length === 1;
  for (const [path, line] of [
    ["package.json", '"build": "NEXT_PUBLIC_ADS_ENABLED=true next build",'],
    ["scripts/dev-env.mjs", 'env["NEXT_PUBLIC_ADS_ENABLED"] = "true";'],
    ["scripts/dev-env.mjs", 'const env = { "NEXT_PUBLIC_ADS_ENABLED": "true" };'],
    ["scripts/dev-env.mjs", 'set("NEXT_PUBLIC_ADS_ENABLED", "true");'],
    [".env.production", "NEXT_PUBLIC_ADSENSE_PUB_ID=x"],
    ["src/views/Landpage.tsx", 'const id = "ca-pub-1234567890123456";'],
  ]) assert.equal(hit(path, line), true, `${path}: ${line}`);
  for (const path of ["docs/ads.md", "README.md", "scripts/test-privacy-settings.mjs", "scripts/team/lib/x.test.mjs", "scripts/ui-check/specs/a.mjs"]) assert.equal(hit(path, "NEXT_PUBLIC_ADS_ENABLED=true"), false, path);
  assert.equal(hit("src/views/Landpage.tsx", "{ADS_ENABLED ? <AdSlot /> : null}"), false);
  assert.deepEqual(contentHits(null), []);
});

test("a verdict file is read defensively", () => {
  assert.equal(readVerdict(null).verdict, null);
  assert.equal(readVerdict({ verdict: "APPROVED" }).verdict, null);
  assert.deepEqual(readVerdict({ verdict: "reject", reasons: "one" }).reasons, ["one"]);
  assert.deepEqual(readVerdict({ verdict: "approve" }).untested, []);
  assert.deepEqual(readVerdict({ verdict: "approve", untested: ["Contexto", " "] }).untested, ["Contexto"]);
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

// ---------- the ticket with rules from his answers ----------

const STANDARD = "docs/team/PROMPT_STANDARD.md", OWN = "docs/team/OWNER_PROFILE.md";
const TEXT = "# A guideline file\n\n- State the goal first.\n";
const filed = (file) => ({ rule: "Every screenshot shows the phone layout.", file, confidence: "high", date: "2026-12-23", id: "t-a", ref: "t-a@2026-12-23T10:00:00.000Z" });
const LINE = `- **2026-12-23** [high] ${filed(STANDARD).rule} (owner, 2026-12-23, t-a)`;
const ruleChange = (file, more = "") => {
  const after = insertRule(TEXT, filed(file)) + more;
  return { path: file, status: "M", special: false, before: TEXT, after, added: after.slice(TEXT.length).split("\n").slice(0, -1), removed: [] };
};
const board = (file) => ({ filed: [filed(file)], answers: [{ ref: filed(file).ref, at: "2026-12-23T10:00:00.000Z", note: "his words" }], drops: [] });
const ruled = (file, o = {}) => decide({ files: [file], verdict: approve, round: 1, changes: [ruleChange(file)], rules: board(file), ...o });

test("the rules ticket ships to dev only, when its change is proved", () => {
  for (const file of [OWN, STANDARD]) {
    const d = ruled(file);
    assert.deepEqual([d.action, d.trailer, d.promotable, d.why, d.classes], ["ship", "agent", false, "approved by the owner review; cleared as owner-rules", [{ file, class: "owner-rules" }]]);
  }
});

test("the rules ticket is held when a point is not proved, also on a file that is not owner-only", () => {
  const why = (d, rx) => { assert.deepEqual([d.action, d.trailer, d.promotable], ["hold", null, false]); assert.match(d.why, rx); };
  for (const file of [OWN, STANDARD]) {
    why(ruled(file, { changes: [ruleChange(file, "- One more.\n")] }), /^ready, but the rules change is not proved: .*other text/);
    why(ruled(file, { rules: { ...board(file), filed: null } }), /could not be read from the board/);
    why(ruled(file, { rules: { ...board(file), answers: [] } }), /no recorded answer/);
    why(ruled(file, { changes: null }), /diff could not be read/);
    why(ruled(file, { files: [file, "src/x.ts"] }), /src\/x\.ts is touched but not in the diff/);
    why(ruled(file, { checkCard: true }), /production/);
  }
});

test("a rules change whose lines the promote gate would not recognise never ships", () => {
  // the diff that was read shows no marker line, whatever its texts say
  const d = ruled(STANDARD, { changes: [{ ...ruleChange(STANDARD), added: ["- a line without a marker"] }] });
  assert.deepEqual([d.action, d.promotable], ["hold", false]);
  assert.match(d.why, /no line the promote gate knows as a rule/);
});

test("the owner agent can only add a hold to a proved rules change", () => {
  assert.deepEqual([ruled(STANDARD, { verdict: { verdict: "needs-owner", question: "Is this what he meant?" } })].map((d) => [d.action, d.why]), [["hold", "Is this what he meant?"]]);
  assert.equal(ruled(STANDARD, { verdict: null }).action, "hold");
  assert.equal(ruled(STANDARD, { verdict: reject }).action, "fix");
  // his own yes ships what the script cannot prove, to dev
  const his = ruled(STANDARD, { verdict: null, ownerDecision: "approved", rules: { ...board(STANDARD), filed: null } });
  assert.deepEqual([his.action, his.trailer, his.promotable], ["ship", "owner", false]);
});

test("without the rules ticket the profile is still held, and another card's rule line ships to dev only", () => {
  assert.equal(ruled(OWN, { rules: null }).action, "hold");
  const d = ruled(STANDARD, { rules: null });
  assert.deepEqual([d.action, d.trailer, d.promotable, d.classes], ["ship", "agent", false, []]);
});

test("a commit that adds or removes a rule from his answers never promotes by itself, whoever cleared it", () => {
  const why = "adds or removes a rule from the owner's answers: Stefan promotes it by hand";
  for (const file of [STANDARD, OWN]) for (const who of ["agent", "owner", null]) for (const lines of [{ added: [LINE], removed: [] }, { added: [], removed: [LINE] }]) {
    const r = promotable([c("r1", who, [file], { changes: [{ path: file, ...lines }] })], { mode: "approved" });
    assert.equal(r.eligible, false);
    assert.deepEqual(r.blocking.map((b) => b.why), [why]);
  }
  // an ordinary edit of the same file is judged as before; a merge that changed it itself was not read
  assert.equal(promotable([c("r2", "agent", [STANDARD], { changes: [{ path: STANDARD, added: ["- A line."], removed: [] }] })], { mode: "approved" }).eligible, true);
  assert.equal(promotable([c("r3", null, [STANDARD], { parents: 2, patchId: null })], { mode: "approved" }).eligible, false);
});

test("the scripts that write and prove the rules are owner-only", () => {
  for (const f of ["scripts/team/lib/guidelines.mjs", "scripts/team/owner-feedback.mjs"]) assert.deepEqual(ownerOnlyHits([f]).map((h) => h.id), ["gate"], f);
});
