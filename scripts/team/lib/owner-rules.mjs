// The owner gate's rules, as data and pure functions (docs/team/PIPELINE.md §17).
//
// A finished card is reviewed by the owner agent (`stefan`, .claude/skills/owner-review). Its verdict decides:
//   approve      → ship to dev with the trailer `Owner-Review: agent`; such commits may be promoted to main without Stefan
//   reject       → back to the engine with the fixes, at most `maxRounds` reviews in all
//   needs-owner  → held for Stefan (the agent met a decision that is his: money, direction, feel)
// A card rejected in its last round, or approved while its diff touches an owner-only surface, is held too: its work
// stays on the branch `review/<slug>` and one inbox item tells him (scripts/notify.mjs, docs/team/BOARD.md).

/** Surfaces the agent never clears on its own. `test` sees repo-relative paths with forward slashes. The list errs
 *  on the side of a hold: a path here costs Stefan one inbox item, a path missing here can reach production unseen. */
export const OWNER_ONLY = [
  { id: "legal", why: "legal text or consent", re: /^(src\/app\/(\([^/]+\)\/)*(privacy|terms|credits)\/|src\/configurations\/legal\.ts$|src\/data\/photo-credits\.json$|docs\/legal\/|src\/components\/(Legal|PrivacySettings)|backend\/users\/(consent|retention|account_data)\.py$|LICENSE)/ },
  { id: "ads", why: "ads loading or placement", re: /^(src\/app\/ads\.txt|src\/app\/layout\.tsx$|src\/configurations\/ads\.ts$|src\/components\/(Ads|ads\/))/ },
  { id: "auth", why: "sign-in, sessions, bans or permissions", re: /^(backend\/users\/(?!tests?[/_])(views|urls|models|identity|strikes|admin_users_api|admin)\.py$|backend\/users\/(?!tests?[/_]).*(auth|token|session|permission|password|oauth|throttl|ban)|backend\/[^/]+\/(settings|urls|throttles|wsgi|asgi)\.py$|backend\/trivia\/admin_(api|urls)\.py$|src\/utils\/Api\.tsx$|src\/app\/providers\.tsx$|src\/components\/LogInSignUp\.tsx$)/i },
  { id: "migration", why: "a database migration", re: /^backend\/[^/]+\/migrations\/\d/ },
  { id: "relay", why: "the multiplayer relay (billed host, live rooms)", re: /^multiplayer_server\/(?!test\/|scripts\/|README)/ },
  { id: "ci", why: "CI, deploys or the pipeline's own rules", re: /^(\.github\/|infra\/|moderation_service\/|scripts\/security\/|\.gitleaks\.toml$|(backend\/)?vercel\.json$|backend\/requirements[^/]*\.txt$|package-lock\.json$|next\.config\.|\.claude\/settings\.json$|\.claude\/team\/config\.json$|\.claude\/agents\/(stefan|code-reviewer)\.md$|\.claude\/skills\/(owner-review|owner-direction|owner-feedback|ship|team-run|team-report)\/|docs\/team\/OWNER_PROFILE\.md$|scripts\/team\/(lib\/(owner-rules|touched|state)|promote-gate|owner-gate|hold|intake)\.mjs$|scripts\/lib\/(team-config|board-store|board-model)\.mjs$|scripts\/(board|notify)\.mjs$|scripts\/check-core\/lib\/state-store\.mjs$|CLAUDE\.md$)/ },
  { id: "game-data", why: "question or game data (the question writer's rule)", re: /^(backend\/trivia\/(data|data_static|dynamic_data|data_pipeline)\/|backend\/trivia\/questions\/specs\/|public\/data\/)/ },
  { id: "timing", why: "motion timings (an owner feel decision)", re: /^src\/motion\/(tokens|variants)\.ts$/ },
];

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

/** The agent's verdict file, tolerant of a sloppy writer. → { verdict, reasons[], fixes[], question, checked[] } */
export function readVerdict(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const verdict = ["approve", "reject", "needs-owner"].includes(v.verdict) ? v.verdict : null;
  const list = (x) => (Array.isArray(x) ? x.map((s) => String(s).trim()).filter(Boolean) : x ? [String(x).trim()] : []);
  return { verdict, reasons: list(v.reasons), fixes: list(v.fixes), question: String(v.question || "").trim(), checked: list(v.checked) };
}

/**
 * What happens to a card after an owner review.
 * @param {{ files: string[], verdict: object|null, round: number, maxRounds?: number, ownerDecision?: string|null }} o
 *   round: this review's number, starting at 1. ownerDecision: "approved" when Stefan himself cleared a held card.
 * @returns {{ action: "ship"|"fix"|"hold", trailer: "agent"|"owner"|null, promotable: boolean, why: string, fixes: string[], hits: object[] }}
 *   trailer: who clears the commit; scripts/team/owner-gate.mjs turns it into the trailer line with the diff's patch id
 */
export function decide({ files, verdict, round, maxRounds = 3, ownerDecision = null }) {
  const hits = ownerOnlyHits(files);
  // his approval ships to dev; a change to a surface only he clears then waits there for his own promote (promotable())
  if (ownerDecision === "approved") return { action: "ship", trailer: "owner", promotable: !hits.length, why: hits.length ? "approved by Stefan; it reaches production when he promotes" : "approved by Stefan", fixes: [], hits };
  const v = readVerdict(verdict);
  // no verdict means the review did not happen: never ship on that
  if (!v.verdict) return { action: "hold", trailer: null, promotable: false, why: "the owner review left no readable verdict", fixes: [], hits };
  if (v.verdict === "needs-owner") return { action: "hold", trailer: null, promotable: false, why: v.question || v.reasons[0] || "the owner review asked for Stefan", fixes: v.fixes, hits };
  if (v.verdict === "reject") {
    if (round < maxRounds) return { action: "fix", trailer: null, promotable: false, why: v.reasons[0] || "rejected by the owner review", fixes: v.fixes.length ? v.fixes : v.reasons, hits };
    return { action: "hold", trailer: null, promotable: false, why: `rejected ${round} times by the owner review: ${v.reasons[0] || "see the card"}`, fixes: v.fixes.length ? v.fixes : v.reasons, hits };
  }
  if (hits.length) return { action: "hold", trailer: null, promotable: false, why: `ready, but it changes ${hits.map((h) => h.why).join(" and ")}`, fixes: [], hits };
  return { action: "ship", trailer: "agent", promotable: true, why: "approved by the owner review", fixes: [], hits };
}

/**
 * May dev be promoted to main without Stefan? Every commit that main lacks must be cleared (clearedBy), or touch only
 * docs, and none may touch a surface only he clears (OWNER_ONLY): those wait for his own promote. A merge commit that changes nothing of its own (`files` empty: git's remerge diff) is skipped, since what it
 * brings in is judged commit by commit; a merge with changes of its own (a conflict resolution, an edit made inside
 * the merge) is an ordinary commit here and needs clearing like any other.
 * @param {Array<{ sha: string, subject: string, trailers: string[], patchId: string, files: string[], parents?: number }>} commits main..dev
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
    // A surface only Stefan clears never promotes by itself, whoever the trailer names: his approval is a line on a
    // board anyone with push access can write, so it is good for dev and not for production. He promotes these by
    // hand ("promote" in a chat, or the workflow), which no pipeline session can do for him.
    if (hits.length) { blocking.push({ sha: c.sha, subject: c.subject, why: `touches ${hits.map((h) => h.id).join(", ")}: Stefan promotes it by hand` }); continue; }
    if (who) continue;
    if (files.length && files.every((f) => SAFE_UNREVIEWED_RE.test(f))) continue;
    blocking.push({ sha: c.sha, subject: c.subject, why: (c.trailers || []).length ? "its Owner-Review trailer does not match its content" : "no Owner-Review trailer" });
  }
  if (blocking.length) return { eligible: false, why: `${blocking.length} commit(s) on dev were not cleared for production`, blocking };
  return { eligible: true, why: `${real.length} commit(s), all cleared by the owner review`, blocking: [] };
}
