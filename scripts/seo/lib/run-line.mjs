// What an SEO run says about itself: the technical line (the run log and the Actions step summary) and the run record
// on the board (docs/team/BOARD.md, division seo: one plain sentence for the owner's admin page). Both are public:
// counts only, never a Search Analytics number (click, impression, CTR, position), a query or a secret. `ideas` is the
// number of research ideas the run proposed: RS findings decided card or owner in a valid findings.json (run.mjs
// ideasProposed), counted whatever the agent's exit, like owner actions, so it matches the tickets filed from them;
// 0 when the agent did not run or wrote no findings.

/** "42 s" under a minute, else whole minutes ("7 min"). */
export const duration = (ms) => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/**
 * The run's state → one technical line:
 * `seo: run <id> · <n> urls · indexed <i> · not indexed <k> · audit fails <f> · cards <c> new/<s> seen · owner actions <o>
 *  · ideas <r> · <duration>`, then ` · judgement needed` when the agent did not run and ` · failed: <why>` per
 * infra failure. ` · onpage fails <n>` follows `audit fails` only when the on-page step ran (`onpageFails` a number);
 * ` · ideas <r>` follows `owner actions` when `ideas` is a number (runWeekly always sets it, 0 when the agent did not
 * run: no idea was proposed).
 * @param {{ runId: string, urls: number, indexed: number, notIndexed: number, auditFails: number, onpageFails?: number|null,
 *   cards: { new: number, seen: number }, ownerActions: number, ideas?: number|null, durationMs: number,
 *   judgementNeeded?: boolean, failures?: string[] }} s
 */
export function seoLine(s) {
  const parts = [
    `seo: run ${s.runId}`, `${s.urls} urls`, `indexed ${s.indexed}`, `not indexed ${s.notIndexed}`, `audit fails ${s.auditFails}`,
    ...(typeof s.onpageFails === 'number' ? [`onpage fails ${s.onpageFails}`] : []),
    `cards ${s.cards.new} new/${s.cards.seen} seen`, `owner actions ${s.ownerActions}`,
    ...(typeof s.ideas === 'number' ? [`ideas ${s.ideas}`] : []), duration(s.durationMs),
  ];
  if (s.judgementNeeded) parts.push('judgement needed');
  for (const f of s.failures ?? []) parts.push(`failed: ${f}`);
  return parts.join(' · ');
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A failed step (`<step>: <why>`) → plain words for the owner. */
const STEP_WORDS = {
  'state store': 'reading the saved results', 'store pull': 'reading the saved results', audit: 'the site check',
  gsc: 'the Search Console check', onpage: 'the on-page check', ledger: 'the results merge', agent: 'the judgement',
  findings: 'the judgement', board: 'filing the tickets', indexnow: 'the search-engine ping', history: 'saving the results',
  'store push': 'saving the results', record: 'the run record',
};
const stepOf = (f) => STEP_WORDS[String(f).split(':')[0].trim()] || 'a step';

/**
 * The weekly run's state (runWeekly's `s`) → { status, summary, counts } for its run record. Status: failed when the
 * site check itself never ran, partial when a step failed or the judgement did not run, else ok.
 */
export function seoRecord(s) {
  const failures = s.failures ?? [];
  const problems = (s.auditFails || 0) + (s.onpageFails || 0);
  const failed = failures.length > 0 && !s.urls;
  const status = failed ? 'failed' : failures.length || s.judgementNeeded ? 'partial' : 'ok';
  let summary;
  if (failed) summary = `The weekly SEO check did not finish (${[...new Set(failures.map(stepOf))].join(', ')} failed); next Monday's run tries again`;
  else {
    const google = s.indexed + s.notIndexed > 0 ? ` (${s.indexed} indexed by Google, ${s.notIndexed} not)` : '';
    const parts = [problems ? `found ${plural(problems, 'problem')}` : 'found no problem'];
    if (s.cards?.new) parts.push(`filed ${plural(s.cards.new, 'new ticket')} for the pipeline`);
    if (s.ownerActions) parts.push(`${plural(s.ownerActions, 'thing needs', 'things need')} you (docs/seo/owner-actions.md)`);
    if (s.ideas) parts.push(`proposed ${plural(s.ideas, 'research idea')}`);
    summary = `The weekly SEO check looked at ${plural(s.urls, 'page')}${google} and ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`;
    if (s.judgementNeeded) summary += '; the judgement step did not run, so nothing new was filed';
    if (failures.length) summary += `; ${[...new Set(failures.map(stepOf))].join(', ')} failed`;
  }
  return {
    status, summary: `${summary}.`,
    counts: { pages: s.urls || 0, indexed: s.indexed || 0, notIndexed: s.notIndexed || 0, problems, filed: s.cards?.new || 0, ownerActions: s.ownerActions || 0, ideas: s.ideas || 0 },
  };
}

/**
 * The post-deploy audit (seo-audit.yml) → { status, summary }: `regressions` the check ids that broke on production
 * (empty: none), `filed` the tickets filed for them, `error` an infra failure (the audit did not finish).
 */
export function auditRecord({ regressions = [], filed = 0, error = null } = {}) {
  if (error) return { status: 'failed', summary: 'The SEO check after the production deploy did not finish; the next deploy runs it again.' };
  if (!regressions.length) return { status: 'ok', summary: 'The SEO check after the production deploy found nothing that broke.' };
  return {
    status: 'ok',
    summary: `The SEO check after the production deploy found ${plural(regressions.length, 'check')} that broke (${regressions.join(', ')})${filed ? ` and filed ${plural(filed, 'ticket')} for the pipeline` : ''}.`,
  };
}
