// The owner gate's rules, as data and pure functions (docs/team/PIPELINE.md §17).
//
// A finished card is reviewed by the owner agent (`stefan`, .claude/skills/owner-review). Its verdict decides:
//   approve      → ship to dev with the trailer `Owner-Review: agent`; such commits may be promoted to main without Stefan
//   reject       → back to the engine with the fixes, at most `maxRounds` reviews in all
//   needs-owner  → held for Stefan (the agent met a decision that is his: money, direction, feel)
// A card rejected in its last round, or approved while its diff touches an owner-only surface that no clearing class
// covers (lib/clear-classes.mjs), is held too: its work stays on the branch `review/<slug>` and one inbox item tells
// him (scripts/notify.mjs, docs/team/BOARD.md). A class is proved from the diff, never from what an agent says about it.
import { CLEAR_CLASSES, classClears, isTestPath, ownerRules, ruleLineHits, sameAsApproved } from "./clear-classes.mjs";
import { isTarget } from "./guidelines.mjs";

/** Surfaces the agent clears only when a class proves the change (NEVER_CLEARED: not even then). `re` sees
 *  repo-relative paths with forward slashes. The list errs on the side of a hold: a path here costs Stefan one inbox
 *  item, a path missing here can reach production unseen. */
export const OWNER_ONLY = [
  { id: "legal", why: "legal text or consent", re: /^(src\/app\/(\([^/]+\)\/)*(privacy|terms|credits)\/|src\/configurations\/legal\.ts$|src\/data\/photo-credits\.json$|docs\/legal\/|src\/components\/(Legal|PrivacySettings(?!Button\.tsx$))|backend\/users\/(consent|retention|account_data)\.py$|LICENSE)/ },
  { id: "ads", why: "ads loading or placement", re: /^(src\/app\/ads\.txt|src\/app\/layout\.tsx$|src\/configurations\/ads\.ts$|src\/components\/(Ads|ads\/|PrivacySettingsButton\.tsx$))/ },
  { id: "auth", why: "sign-in, sessions, bans or permissions", re: /^(backend\/users\/(?!tests?[/_])(views|urls|models|identity|strikes|admin_users_api|admin)\.py$|backend\/users\/(?!tests?[/_]).*(auth|token|session|permission|password|oauth|throttl|ban)|backend\/[^/]+\/(settings|urls|throttles|wsgi|asgi)\.py$|backend\/trivia\/admin_(api|urls)\.py$|src\/utils\/Api\.tsx$|src\/app\/providers\.tsx$|src\/components\/LogInSignUp\.tsx$)/i },
  { id: "migration", why: "a database migration", re: /^backend\/[^/]+\/migrations\/\d/ },
  { id: "relay", why: "the multiplayer relay (billed host, live rooms)", re: /^multiplayer_server\/(?!test\/|scripts\/|README)/ },
  { id: "gate", why: "the pipeline's own rules", re: /^(scripts\/security\/|scripts\/(release-gate|check-parallel|test-site)\/|\.security\/|\.gitleaks\.toml$|\.claude\/settings\.json$|\.claude\/team\/config\.json$|\.claude\/agents\/(stefan|code-reviewer)\.md$|\.claude\/skills\/(owner-review|owner-direction|owner-feedback|ship|team-run|team-report)\/|docs\/team\/OWNER_PROFILE\.md$|scripts\/team\/(lib\/(owner-rules|clear-classes|diff-read|finding-scope|patch-id|touched|state|guidelines)|promote-gate|owner-gate|owner-feedback|hold|intake)\.mjs$|scripts\/lib\/(team-config|board-store|board-model)\.mjs$|scripts\/(board|notify)\.mjs$|scripts\/check-core\/lib\/state-store\.mjs$|CLAUDE\.md$)/ },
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

/** The agent's verdict file, tolerant of a sloppy writer. → { verdict, reasons[], fixes[], question, checked[], untested[] }
 *  untested: screens or games the environment could not load, judged on the evidence of the others. */
export function readVerdict(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const verdict = ["approve", "reject", "needs-owner"].includes(v.verdict) ? v.verdict : null;
  const list = (x) => (Array.isArray(x) ? x.map((s) => String(s).trim()).filter(Boolean) : x ? [String(x).trim()] : []);
  return { verdict, reasons: list(v.reasons), fixes: list(v.fixes), question: String(v.question || "").trim(), checked: list(v.checked), untested: list(v.untested) };
}

const UNTESTED_MIN_CHECKED = 3; // screens or games proven before the rest may be judged from them

/**
 * What happens to a card after an owner review.
 * @param {{ files: string[], verdict: object|null, round: number, maxRounds?: number, ownerDecision?: string|null,
 *   changes?: object[]|null, scope?: object|null, approved?: object[]|null, offered?: string, checkCard?: boolean,
 *   rules?: { filed: object[]|null, answers: object[], drops: object[] }|null }} o
 *   round: this review's number, starting at 1. ownerDecision: "approved" when Stefan himself cleared a held card.
 *   changes: the diff (lib/diff-read.mjs, with the text of the owner-only files); without it no class clears anything.
 *   scope: the private advisories the card names (lib/finding-scope.mjs). approved, offered: the diff he was shown on
 *   review/<slug> and the inbox text he answered. checkCard: a check card with Target = main. rules: not null when this
 *   card is the ticket with rules from the owner's answers: what the board holds for it (ownerRules()).
 * @returns {{ action: "ship"|"fix"|"hold", trailer: "agent"|"owner"|null, promotable: boolean, why: string, fixes: string[], hits: object[], classes: Array<{ file: string, class: string }>, advisories: string[] }}
 *   trailer: who clears the commit; scripts/team/owner-gate.mjs turns it into the trailer line with the diff's patch id
 */
export function decide({ files, verdict, round, maxRounds = 3, ownerDecision = null, changes = null, scope = null, approved = null, offered = "", checkCard = false, rules = null }) {
  // both readings of the diff count: a path only one of them saw is still judged
  const hits = ownerOnlyHits([...new Set([...norm(files), ...norm((changes || []).map((c) => c.path))])]);
  const result = (action, trailer, promotable, why, more = {}) => ({ action, trailer, promotable, why, fixes: [], hits, classes: [], advisories: [], ...more });
  const hold = (why, more) => result("hold", null, false, why, more);
  // his approval ships to dev; a change to a surface only he clears then waits there for his own promote (promotable())
  const on = contentHits(changes);
  const ruled = ruleLineHits(changes);
  const his = hits.length + on.length + ruled.length > 0;
  if (ownerDecision === "approved") return result("ship", "owner", !his, his ? "approved by Stefan; it reaches production when he promotes" : "approved by Stefan");
  const v = readVerdict(verdict);
  // no verdict means the review did not happen: never ship on that
  if (!v.verdict) return hold("the owner review left no readable verdict");
  if (v.verdict === "needs-owner") return hold(v.question || v.reasons[0] || "the owner review asked for Stefan", { fixes: v.fixes });
  if (v.verdict === "reject") {
    const fixes = v.fixes.length ? v.fixes : v.reasons;
    if (round < maxRounds) return result("fix", null, false, v.reasons[0] || "rejected by the owner review", { fixes });
    return hold(`rejected ${round} times by the owner review: ${v.reasons[0] || "see the card"}`, { fixes });
  }
  if (on.length) return hold(`ready, but it ${on[0].why} (${on[0].files.join(", ")})`, { hits: [...hits, ...on] });
  if (v.untested.length) {
    const not = `ready, but ${v.untested.join(", ")} could not be tested here`;
    if (hits.length) return hold(`${not} and it touches ${hits.map((h) => h.why).join(" and ")}`);
    if (checkCard) return hold(`${not} and it is a check card for production`);
    if (v.checked.length < UNTESTED_MIN_CHECKED) return hold(`${not} and fewer than ${UNTESTED_MIN_CHECKED} other screens were proven`);
  }
  // the rules ticket is proved as a whole or held as a whole, whatever its paths are
  if (rules) {
    const unproved = (why) => hold(`ready, but the rules change is not proved: ${why}`);
    if (!changes) return unproved("the diff could not be read");
    if (checkCard) return unproved("it would go to production");
    const unread = norm(files).find((f) => !changes.some((c) => c.path === f));
    if (unread) return unproved(`${unread} is touched but not in the diff that was read`);
    const proof = ownerRules({ ...rules, changes });
    if (!proof.ok) return unproved(proof.why);
    // a file whose rule line the promote gate would not recognise does not ship: nothing would keep it off production
    const unmarked = proof.files.find((f) => !ruled.some((h) => h.files.includes(f)));
    if (unmarked) return unproved(`${unmarked} has no line the promote gate knows as a rule`);
    return result("ship", "agent", false, "approved by the owner review; cleared as owner-rules", { classes: proof.files.map((file) => ({ file, class: "owner-rules" })) });
  }
  if (!hits.length) return result("ship", "agent", !ruled.length, "approved by the owner review");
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
  return result("ship", "agent", promotes(classes) && !ruled.length, `approved by the owner review; cleared as ${[...new Set(classes.map((x) => x.class))].join(", ")}`, { classes, advisories: scope?.ids ?? [] });
}

/** Do all the classes that cleared a change let it reach production (CLEAR_CLASSES `promote`)? */
const promotes = (classes) => classes.every((x) => CLEAR_CLASSES.find((k) => k.id === x.class)?.promote === true);

/**
 * May dev be promoted to main without Stefan? Every commit that main lacks must be cleared (clearedBy), or touch only
 * docs. One that touches an owner-only surface passes only when the agent cleared it and a class proves it again here,
 * from the commit's own diff: the trailer never carries the proof. Everything else there waits for his own promote, and
 * so does a commit that adds or removes a rule from his answers (ruleLineHits()), whoever cleared it.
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
    // a rule from his answers waits for him on any path; a guideline file whose lines were not read (a merge that changed
    // it itself) may hold one
    const ruled = ruleLineHits(c.changes);
    if (!c.changes && files.some(isTarget)) ruled.push({ why: "changes a guideline file inside a merge" });
    if (ruled.length) { blocking.push({ sha: c.sha, subject: c.subject, why: `${ruled[0].why}: Stefan promotes it by hand` }); continue; }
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
