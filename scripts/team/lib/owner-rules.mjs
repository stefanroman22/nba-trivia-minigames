// The owner gate's rules, as data and pure functions (docs/team/PIPELINE.md §17).
//
// A finished card is reviewed by the owner agent (`stefan`, .claude/skills/owner-review). Its verdict decides:
//   approve      → ship to dev with the trailer `Owner-Review: agent`; such commits may be promoted to main without Stefan
//   reject       → back to the engine with the fixes, at most `maxRounds` reviews in all
//   needs-owner  → held for Stefan (the agent met a decision that is his: money, direction, feel)
// A card rejected in its last round, or approved while its diff touches an owner-only surface that no clearing class
// covers (lib/clear-classes.mjs), is held too: its work stays on the branch `review/<slug>` and one inbox item tells
// him (scripts/notify.mjs, docs/team/BOARD.md). A class is proved from the diff, never from what an agent says about it.
// A change to what a player sees (changesScreen) also needs the agent's design verdict: an approval without one is held,
// and one whose design verdict is "fail" goes back like a rejection.
import { CLEAR_CLASSES, classClears, isTestPath, offeredTexts, sameAsApproved } from "./clear-classes.mjs";

/** Surfaces the agent clears only when a class proves the change (NEVER_CLEARED: not even then). `re` sees
 *  repo-relative paths with forward slashes. The list errs on the side of a hold: a path here costs Stefan one inbox
 *  item, a path missing here can reach production unseen. */
export const OWNER_ONLY = [
  { id: "legal", why: "legal text or consent", re: /^(src\/app\/(\([^/]+\)\/)*(privacy|terms|credits)\/|src\/configurations\/legal\.ts$|src\/data\/photo-credits\.json$|docs\/legal\/|src\/components\/(Legal|PrivacySettings(?!Button\.tsx$))|backend\/users\/(consent|retention|account_data)\.py$|LICENSE)/ },
  { id: "ads", why: "ads loading or placement", re: /^(src\/app\/ads\.txt|src\/app\/layout\.tsx$|src\/configurations\/ads\.ts$|src\/components\/(Ads|ads\/|PrivacySettingsButton\.tsx$))/ },
  { id: "auth", why: "sign-in, sessions, bans or permissions", re: /^(backend\/users\/(?!tests?[/_])(views|urls|models|identity|strikes|admin_users_api|admin)\.py$|backend\/users\/(?!tests?[/_]).*(auth|token|session|permission|password|oauth|throttl|ban)|backend\/[^/]+\/(settings|urls|throttles|wsgi|asgi)\.py$|backend\/trivia\/admin_(api|urls)\.py$|src\/utils\/Api\.tsx$|src\/app\/providers\.tsx$|src\/components\/LogInSignUp\.tsx$)/i },
  { id: "migration", why: "a database migration", re: /^backend\/[^/]+\/migrations\/\d/ },
  { id: "relay", why: "the multiplayer relay (billed host, live rooms)", re: /^multiplayer_server\/(?!test\/|scripts\/|README)/ },
  { id: "gate", why: "the pipeline's own rules", re: /^(scripts\/security\/|\.security\/|\.gitleaks\.toml$|\.claude\/settings\.json$|\.claude\/team\/config\.json$|\.claude\/agents\/(stefan|code-reviewer)\.md$|\.claude\/skills\/(owner-review|owner-direction|owner-feedback|ship|team-run|team-report)\/|docs\/team\/((OWNER_PROFILE|DESIGN_SENSE)\.md$|design-verdicts\.json$|design-sense\/)|scripts\/team\/(lib\/(owner-rules|clear-classes|diff-read|finding-scope|patch-id|touched|state)|promote-gate|owner-gate|hold|intake)\.mjs$|scripts\/lib\/(team-config|board-store|board-model)\.mjs$|scripts\/(board|notify)\.mjs$|scripts\/check-core\/lib\/state-store\.mjs$|CLAUDE\.md$)/ },
  { id: "deps", why: "dependency pins", re: /^(package-lock\.json$|backend\/requirements[^/]*\.txt$)/ },
  { id: "ci", why: "CI or deploys", re: /^(\.github\/|infra\/|moderation_service\/|(backend\/)?vercel\.json$|next\.config\.)/ },
  { id: "game-data", why: "question or game data (the question writer's rule)", re: /^(backend\/trivia\/(data|data_static|dynamic_data|data_pipeline)\/|backend\/trivia\/questions\/specs\/|public\/data\/)/ },
  { id: "timing", why: "motion timings (an owner feel decision)", re: /^src\/motion\/(tokens|variants)\.ts$/ },
];

/** Surfaces no class ever clears. Question data (every file of `game-data` that is not Python) is the same: see
 *  classClears(). The one exception is a proven mute of a made-up test value in .security/ignore.json. */
export const NEVER_CLEARED = ["legal", "auth", "migration", "relay", "timing", "gate"];

// What never reaches production without Stefan, on any path: switching ads on or writing a publisher id.
const ADS_ON_RE = /NEXT_PUBLIC_(ADS_ENABLED|ADSENSE_PUB_ID)["'`\])\s]*(?:\+=|[=:,])|ca-pub-\d{6,}/;

/**
 * Held whatever the paths are and whatever class applies: an added line that sets the ads flag or a publisher id.
 * @param {import("./diff-read.mjs").FileChange[]|null} changes
 * @returns {Array<{ id: string, why: string, files: string[] }>}
 */
export function contentHits(changes) {
  const files = (changes || []).filter((c) => !isTestPath(c.path) && c.added.some((l) => ADS_ON_RE.test(l))).map((c) => c.path);
  return files.length ? [{ id: "ads-on", why: "switches ads on or sets a publisher id", files }] : [];
}

// A trailer is `Owner-Review: agent <patch-id>` or `Owner-Review: owner <patch-id>`: who cleared the commit, and the
// `git patch-id --stable` of the diff they cleared. The id ties the approval to the content, so a line copied into
// another commit (a squash, a cherry-pick with a different resolution, a pasted message) clears nothing.
export const TRAILER_KEY = "Owner-Review";
const TRAILER_VALUE_RE = /^(agent|owner)\s+([0-9a-f]{40})$/;
const SAFE_UNREVIEWED_RE = /^(docs\/|[^/]+\.md$|\.team\/)/;

/** @param {string} who "agent" | "owner"  @param {string} patchId 40 hex  @returns {string} the commit trailer line */
export const trailerLine = (who, patchId) => `${TRAILER_KEY}: ${who} ${patchId}`;

/**
 * Who cleared a commit, read from its trailer block only (`git ... %(trailers:key=Owner-Review,valueonly)`), never
 * from the message text. One well-formed trailer whose patch id is the commit's own; anything else clears nothing.
 * @param {{ trailers?: string[], patchId?: string }} c
 * @returns {"agent"|"owner"|null}
 */
export function clearedBy(c) {
  const values = (c.trailers || []).map((v) => String(v).trim()).filter(Boolean);
  if (values.length !== 1) return null;
  const m = values[0].match(TRAILER_VALUE_RE);
  if (!m || !c.patchId || m[2] !== c.patchId) return null;
  return m[1];
}

const norm = (files) => (files || []).map((f) => String(f).replace(/\\/g, "/"));

/** @returns {Array<{ id: string, why: string, files: string[] }>} the owner-only surfaces a diff touches */
export function ownerOnlyHits(files) {
  const list = norm(files);
  return OWNER_ONLY.map((r) => ({ id: r.id, why: r.why, files: list.filter((f) => r.re.test(f)) })).filter((h) => h.files.length);
}

// Everything under src/ and public/ counts, text included, except tests and type declarations; so does the CSS build
// (postcss.config.*, which holds Tailwind). Backend text reaches the player through a few response keys.
const SCREEN_RE = /^((src|public)\/|postcss\.config\.)/;
const NOT_SCREEN_RE = /\.d\.ts$|\.(test|spec)\.[cm]?[jt]sx?$|\/__tests__\//;
const BACKEND_RE = /^backend\/.*\.py$/;
const BACKEND_TEST_RE = /\/(tests?\/|tests?\.py$|test_[^/]*\.py$|conftest\.py$)/;
// a text next to error, detail, message or label: `"error": "…"`, `detail="…"`, `BAN_MESSAGE = (f"…"`
const TEXT_RE = [
  /(["'])(?:error|detail|message|label)\1\s*:[^,}"']*["']+[^"',})\s]/,
  /\b\w*(?:error|detail|message|label)\w*\s*(?::\s*\w+\s*)?=(?!=)[^,"']*["']+[^"',)}\s]/i,
];
const changesText = (c) => [...(c.added || []), ...(c.removed || [])].some((l) => !/^\s*#/.test(l) && TEXT_RE.some((re) => re.test(l)));

/**
 * Does the diff change what a player can see? Read from the diff, never from the verdict.
 * @param {string[]} files
 * @param {import("./diff-read.mjs").FileChange[]|null} [changes] needed for the backend's texts; PIPELINE.md §17 names what is not seen
 */
export const changesScreen = (files, changes = null) => norm(files).some((f) => SCREEN_RE.test(f) && !NOT_SCREEN_RE.test(f))
  || (changes || []).some((c) => BACKEND_RE.test(c.path) && !BACKEND_TEST_RE.test(c.path) && changesText(c));

/** The design part of a verdict: { verdict: "pass"|"fail", weakest, line }, or null when any part is missing or unknown. */
function readDesign(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const text = (x) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "");
  const [weakest, line] = [text(d.weakest), text(d.line)];
  return ["pass", "fail"].includes(d.verdict) && weakest && line ? { verdict: d.verdict, weakest, line } : null;
}

// Where the design line goes in what he receives. The reason always wins: the line comes after it, and only when all of
// it fits in what the report shows of an item (report-format.mjs itemText). A reason that quotes an exact text is what
// class 6 compares a row with later (offeredTexts), so nothing is added to it and the line itself holds no quotes.
const WHY_SHOWN = 240;
const withDesign = (why, design) => {
  if (!design || /with the offered text:/i.test(why) || offeredTexts(why).length) return why;
  const line = design.line.replace(/(\w)'(?=\w)/g, "$1’").replace(/["'“”]/g, "").replace(/[.\s]+$/, "");
  const all = `${why}${/[.?!…]$/.test(why) ? "" : "."} Design: ${line}.`;
  return all.length <= WHY_SHOWN ? all : why;
};

/** The agent's verdict file, tolerant of a sloppy writer. → { verdict, reasons[], fixes[], question, checked[], untested[], design }
 *  untested: screens or games the environment could not load, judged on the evidence of the others. design: readDesign(). */
export function readVerdict(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const verdict = ["approve", "reject", "needs-owner"].includes(v.verdict) ? v.verdict : null;
  const list = (x) => (Array.isArray(x) ? x.map((s) => String(s).trim()).filter(Boolean) : x ? [String(x).trim()] : []);
  return { verdict, reasons: list(v.reasons), fixes: list(v.fixes), question: String(v.question || "").trim(), checked: list(v.checked), untested: list(v.untested), design: readDesign(v.design) };
}

const UNTESTED_MIN_CHECKED = 3; // screens or games proven before the rest may be judged from them

/**
 * What happens to a card after an owner review.
 * @param {{ files: string[], verdict: object|null, round: number, maxRounds?: number, ownerDecision?: string|null,
 *   changes?: object[]|null, scope?: object|null, approved?: object[]|null, offered?: string, checkCard?: boolean }} o
 *   round: this review's number, starting at 1. ownerDecision: "approved" when Stefan himself cleared a held card.
 *   changes: the diff (lib/diff-read.mjs, with the text of the owner-only files); without it no class clears anything.
 *   scope: the private advisories the card names (lib/finding-scope.mjs). approved, offered: the diff he was shown on
 *   review/<slug> and the inbox text he answered. checkCard: a check card with Target = main.
 * @returns {{ action: "ship"|"fix"|"hold", trailer: "agent"|"owner"|null, promotable: boolean, why: string, fixes: string[], hits: object[], classes: Array<{ file: string, class: string }>, advisories: string[] }}
 *   trailer: who clears the commit; scripts/team/owner-gate.mjs turns it into the trailer line with the diff's patch id
 */
export function decide({ files, verdict, round, maxRounds = 3, ownerDecision = null, changes = null, scope = null, approved = null, offered = "", checkCard = false }) {
  // both readings of the diff count: a path only one of them saw is still judged
  const paths = [...new Set([...norm(files), ...norm((changes || []).map((c) => c.path))])];
  const hits = ownerOnlyHits(paths);
  const result = (action, trailer, promotable, why, more = {}) => ({ action, trailer, promotable, why, fixes: [], hits, classes: [], advisories: [], ...more });
  const v = readVerdict(verdict);
  // what he receives ends with the agent's own design verdict, in one line
  const hold = (why, more) => result("hold", null, false, withDesign(why, v.design), more);
  // his approval ships to dev; a change to a surface only he clears then waits there for his own promote (promotable())
  const on = contentHits(changes);
  const his = hits.length + on.length > 0;
  if (ownerDecision === "approved") return result("ship", "owner", !his, his ? "approved by Stefan; it reaches production when he promotes" : "approved by Stefan");
  // no verdict means the review did not happen: never ship on that
  if (!v.verdict) return hold("the owner review left no readable verdict");
  if (v.verdict === "needs-owner") return hold(v.question || v.reasons[0] || "the owner review asked for Stefan", { fixes: v.fixes });
  // the design verdict comes before every other reason to hold: he is not shown a screen the agent would send back
  const screen = v.verdict === "approve" && changesScreen(paths, changes);
  if (screen && !v.design) return hold("the owner review approved a change to the screen without a readable design verdict");
  const failed = screen && v.design.verdict === "fail";
  if (v.verdict === "reject" || failed) {
    const reasons = failed ? [v.design.weakest] : v.reasons; // the reasons of an approval are not what is wrong
    const fixes = v.fixes.length ? v.fixes : reasons;
    if (round < maxRounds) return result("fix", null, false, reasons[0] || "rejected by the owner review", { fixes });
    return hold(`rejected ${round} times by the owner review: ${reasons[0] || "see the card"}`, { fixes });
  }
  if (on.length) return hold(`ready, but it ${on[0].why} (${on[0].files.join(", ")})`, { hits: [...hits, ...on] });
  if (v.untested.length) {
    const not = `ready, but ${v.untested.join(", ")} could not be tested here`;
    if (hits.length) return hold(`${not} and it touches ${hits.map((h) => h.why).join(" and ")}`);
    if (checkCard) return hold(`${not} and it is a check card for production`);
    if (v.checked.length < UNTESTED_MIN_CHECKED) return hold(`${not} and fewer than ${UNTESTED_MIN_CHECKED} other screens were proven`);
  }
  if (!hits.length) return result("ship", "agent", true, "approved by the owner review");
  const touches = (list) => `ready, but it changes ${list.map((h) => h.why).join(" and ")}`;
  if (!changes) return hold(touches(hits));
  // one rule clears the whole card or none does: either all of it is what Stefan approved, or classes cover all of it
  if (approved && hits.every((h) => h.files.every((f) => changes.some((c) => c.path === f)))) {
    const same = sameAsApproved({ approved, now: changes, offered });
    if (same.ok) return result("ship", "owner", false, "the change Stefan approved, rebased", { classes: same.files.map((f) => ({ file: f.file, class: `same-as-approved (${f.how})` })) });
  }
  const c = classClears({ hits, changes, scope });
  if (c.held.length) {
    const ids = new Set(c.held.map((h) => h.surface));
    const proof = c.held.find((h) => h.why);
    return hold(touches(hits.filter((h) => ids.has(h.id))) + (proof ? `: ${proof.file}: ${proof.why}` : ""));
  }
  const classes = c.cleared.map(({ file, class: id }) => ({ file, class: id }));
  return result("ship", "agent", promotes(classes), `approved by the owner review; cleared as ${[...new Set(classes.map((x) => x.class))].join(", ")}`, { classes, advisories: scope?.ids ?? [] });
}

/** Do all the classes that cleared a change let it reach production (CLEAR_CLASSES `promote`)? */
const promotes = (classes) => classes.every((x) => CLEAR_CLASSES.find((k) => k.id === x.class)?.promote === true);

/**
 * May dev be promoted to main without Stefan? Every commit that main lacks must be cleared (clearedBy), or touch only
 * docs. One that touches an owner-only surface passes only when the agent cleared it and a class proves it again here,
 * from the commit's own diff: the trailer never carries the proof. Everything else there waits for his own promote.
 * A merge commit that changes nothing of its own (`files` empty: git's remerge diff) is skipped, since what it brings
 * in is judged commit by commit; a merge with changes of its own (a conflict resolution, an edit made inside the
 * merge) is an ordinary commit here and needs clearing like any other.
 * @param {Array<{ sha: string, subject: string, trailers: string[], patchId: string, files: string[], parents?: number, changes?: object[], scope?: object|null }>} commits main..dev
 * @param {{ mode?: string }} [o] mode: config ownerGate.autoPromote, "approved" or "off"
 * @returns {{ eligible: boolean, why: string, blocking: Array<{ sha: string, subject: string, why: string }> }}
 */
export function promotable(commits, { mode = "off" } = {}) {
  if (mode !== "approved") return { eligible: false, why: `auto-promote is "${mode}"`, blocking: [] };
  const real = (commits || []).filter((c) => (c.parents ?? 1) < 2 || norm(c.files).length);
  if (!real.length) return { eligible: false, why: "nothing new on dev", blocking: [] };
  const blocking = [];
  for (const c of real) {
    const files = norm(c.files);
    const who = clearedBy(c);
    const hits = ownerOnlyHits(files);
    const on = contentHits(c.changes);
    if (on.length) { blocking.push({ sha: c.sha, subject: c.subject, why: `${on[0].why}: Stefan promotes it by hand` }); continue; }
    // Stefan's own trailer never promotes such a surface: his approval is a line on a board anyone with push access
    // can write, so it is good for dev and not for production. He promotes these by hand ("promote" in a chat, or the
    // workflow), which no pipeline session can do for him.
    if (hits.length) {
      const p = who === "agent" && c.changes ? classClears({ hits, changes: c.changes, scope: c.scope ?? null }) : null;
      if (p && !p.held.length && promotes(p.cleared)) continue;
      const ids = p?.held.length ? [...new Set(p.held.map((h) => h.surface))] : hits.map((h) => h.id);
      blocking.push({ sha: c.sha, subject: c.subject, why: `touches ${ids.join(", ")}: Stefan promotes it by hand` });
      continue;
    }
    if (who) continue;
    if (files.length && files.every((f) => SAFE_UNREVIEWED_RE.test(f))) continue;
    blocking.push({ sha: c.sha, subject: c.subject, why: (c.trailers || []).length ? "its Owner-Review trailer does not match its content" : "no Owner-Review trailer" });
  }
  if (blocking.length) return { eligible: false, why: `${blocking.length} commit(s) on dev were not cleared for production`, blocking };
  return { eligible: true, why: `${real.length} commit(s), all cleared by the owner review`, blocking: [] };
}
