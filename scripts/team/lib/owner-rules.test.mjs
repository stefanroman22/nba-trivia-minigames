import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OWNER_ONLY, changesScreen, contentHits, ownerOnlyHits, readVerdict, decide, promotable, clearedBy, trailerLine } from "./owner-rules.mjs";
import { offeredTexts, sameAsApproved } from "./clear-classes.mjs";

const ui = ["src/Game Renderers/Wordle.tsx", "src/components/ScorePanel.tsx"];
const design = { verdict: "pass", weakest: "the score line is close to the button", line: "Good enough: the board reads first and nothing else moved" };
const approve = { verdict: "approve", reasons: [], checked: ["390x844 screenshot"], design };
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
    ".claude/agents/stefan.md", ".claude/skills/ship/SKILL.md", ".claude/skills/team-run/SKILL.md", "docs/team/OWNER_PROFILE.md", "docs/team/DESIGN_SENSE.md", "docs/team/design-verdicts.json", "docs/team/design-sense/spacing-stage.jpg", "scripts/team/lib/touched.mjs", "scripts/team/hold.mjs", "scripts/team/intake.mjs",
    "scripts/team/lib/owner-rules.mjs", "scripts/team/lib/clear-classes.mjs", "scripts/team/lib/diff-read.mjs", "scripts/team/lib/finding-scope.mjs", "scripts/team/lib/patch-id.mjs", "scripts/team/owner-gate.mjs", "scripts/team/promote-gate.mjs",
    "scripts/lib/team-config.mjs", "scripts/lib/board-store.mjs", "scripts/lib/board-model.mjs", "scripts/board.mjs",
    "scripts/notify.mjs", "scripts/check-core/lib/state-store.mjs", ".claude/skills/team-report/SKILL.md", "CLAUDE.md"]) assert.deepEqual(ids([f]), ["gate"], f);
  for (const f of ["backend/trivia/data/wordle.json", "backend/trivia/data_static/x.json", "backend/trivia/questions/specs/who-are-ya.json", "backend/trivia/data_pipeline/publish_v3.py"]) assert.deepEqual(ids([f]), ["game-data"], f);
  assert.deepEqual(ids(["src\\motion\\tokens.ts"]), ["timing"]);
  assert.deepEqual(ids(["src/motion/variants.ts"]), ["timing"]);
  // tests of a protected area, the engines' own files, package.json and the rest of users/ are not owner-only
  assert.deepEqual(ids(["backend/users/tests/test_auth.py", "backend/users/test_session_cookie.py", "backend/users/leaderboard.py", "backend/users/friends.py", "package.json", ".claude/agents/frontend-engine.md", "scripts/team/brief.mjs"]), []);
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

test("what a player sees is read from the paths: src/ and public/, text included, tests and types aside", () => {
  for (const f of [...ui, "src\\views\\Landpage.tsx", "src/app/globals.css", "src/configurations/copy.ts", "public/icon-192.png"]) assert.equal(changesScreen([f]), true, f);
  for (const f of ["src/types/x.d.ts", "src/utils/x.test.ts", "src/__tests__/x.tsx", "backend/trivia/views.py", "docs/src/x.md", "scripts/board.mjs"]) assert.equal(changesScreen([f]), false, f);
  assert.equal(changesScreen(null), false);
});

test("text and styling a player sees outside src/ and public/ counts too", () => {
  assert.equal(changesScreen(["postcss.config.js"]), true);
  const py = (line, path = "backend/users/views.py", side = "added") => changesScreen([path], [{ path, added: [], removed: [], [side]: [line] }]);
  for (const l of ['return JsonResponse({"error": "Email is required."}, status=400)', "    'detail': f'Try again in {n} s',", 'BAN_MESSAGE = "You are banned."', 'raise Refused(detail="Not today")', 'self.message = ("Too long"', '{"label": """Easy"""}']) {
    assert.equal(py(l), true, l);
    assert.equal(py(l, undefined, "removed"), true, l);
    assert.equal(py(l, "backend/users/tests/test_auth.py"), false, l);
    assert.equal(py(l, "backend/backend/test_noindex.py"), false, l);
  }
  for (const l of ['return JsonResponse({"error": LOGIN_FAILED}, status=401)', 'qs = qs.exclude(message="")', 'if message == "x":', '"message": f.message, "page": f.page', '# "error": "old"', 'score = "x"']) assert.equal(py(l), false, l);
  const path = "backend/trivia/views.py", text = { files: [path], changes: [{ path, added: ['x = {"error": "No photo."}'], removed: [] }], round: 1 };
  const { design: _, ...bare } = approve;
  assert.equal(decide({ ...text, verdict: bare }).action, "hold");
  assert.equal(decide({ ...text, verdict: approve }).action, "ship");
});

test("a design verdict missing any part, or with an unknown one, is none", () => {
  assert.deepEqual(readVerdict({ verdict: "approve", design }).design, design);
  for (const d of [undefined, "pass", { ...design, verdict: "ok" }, { ...design, weakest: " " }, { ...design, line: undefined }, { ...design, line: {} }]) assert.equal(readVerdict({ verdict: "approve", design: d }).design, null, JSON.stringify(d));
});

test("a screen change approved without a design verdict is held; a pass ships", () => {
  const { design: _, ...bare } = approve;
  const d = decide({ files: ui, verdict: bare, round: 1 });
  assert.deepEqual([d.action, d.trailer, d.promotable], ["hold", null, false]);
  assert.match(d.why, /without a readable design verdict/);
  assert.equal(decide({ files: ui, verdict: { ...bare, design: { verdict: "pass" } }, round: 1 }).action, "hold");
  // a path only the second reading of the diff saw counts too
  assert.equal(decide({ files: [], changes: [{ path: ui[0], added: [], removed: [] }], verdict: bare, round: 1 }).action, "hold");
  assert.equal(decide({ files: ui, verdict: approve, round: 1 }).action, "ship");
  // nothing on the screen changed, or Stefan himself approved it: no design verdict is asked for
  assert.equal(decide({ files: ["backend/trivia/views.py"], verdict: bare, round: 1 }).action, "ship");
  assert.equal(decide({ files: ui, verdict: null, round: 1, ownerDecision: "approved" }).action, "ship");
});

test("a failed design verdict goes back with the weakest thing as the fix, and is held in round 3", () => {
  const bad = { ...approve, reasons: ["every check passes"], design: { ...design, verdict: "fail", line: "Not good enough: the score is cramped" } };
  const first = decide({ files: ui, verdict: bad, round: 1 });
  assert.deepEqual([first.action, first.why, first.fixes], ["fix", design.weakest, [design.weakest]]);
  assert.deepEqual(decide({ files: ui, verdict: { ...bad, fixes: ["ScorePanel: 16 px above the button"] }, round: 2 }).fixes, ["ScorePanel: 16 px above the button"]);
  // before any other reason to hold: he is not shown a screen the agent would send back
  assert.equal(decide({ files: ["src/app/privacy/page.tsx"], verdict: bad, round: 1 }).action, "fix");
  const third = decide({ files: ui, verdict: bad, round: 3 });
  assert.equal(third.action, "hold");
  assert.equal(third.why, `rejected 3 times by the owner review: ${design.weakest}. Design: Not good enough: the score is cramped.`);
});

test("the design line follows the reason of a hold, and never costs any of it", () => {
  const ask = (question, line) => decide({ files: ui, verdict: { ...approve, verdict: "needs-owner", question, design: { ...design, line } }, round: 1 }).why;
  assert.equal(ask("Pay for Pro?", "Good enough: calmer.\n"), "Pay for Pro? Design: Good enough: calmer.");
  assert.equal(decide({ files: ["src/app/privacy/page.tsx"], verdict: approve, round: 1 }).why, `ready, but it changes legal text or consent. Design: ${design.line}.`);
  assert.equal(ask("Pay?", `Good enough: "Play today's game" and 'Close' read “well”`), "Pay? Design: Good enough: Play today’s game and Close read well.");
  const long = "q".repeat(600);
  assert.equal(ask(long, "Good enough"), long);
  const [fits, over] = [ask("q".repeat(239 - 21), "Good enough"), ask("q".repeat(240 - 21), "Good enough")];
  assert.ok(fits.length === 240 && fits.endsWith(". Design: Good enough."), fits);
  assert.equal(over, "q".repeat(219));
});

test("a design line never changes which text he was offered: the approved row still ships as his", () => {
  const { approved, now, offered } = JSON.parse(readFileSync(new URL("./fixtures/clears/class6.json", import.meta.url), "utf8")).row;
  const why = (question) => decide({ files: ui, verdict: { ...approve, verdict: "needs-owner", question, design: { ...design, line: 'Good enough: "Your unfinished board" reads well' } }, round: 1 }).why;
  assert.equal(why(offered), offered);
  assert.equal(sameAsApproved({ approved, now, offered: why(offered) }).ok, true);
  const short = 'Add this row? "Until the game ends"';
  assert.equal(why(short), short);
  assert.equal(why("With the offered text: A"), "With the offered text: A");
  assert.deepEqual(offeredTexts(why("Ship it?")), []);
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
