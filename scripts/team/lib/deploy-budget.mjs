// Can a release still deploy on Vercel? The pure part of scripts/team/deploy-budget.mjs, from GitHub commit statuses.
// Each deployment has its own target_url there, cancelled ones included. GitHub's /deployments is no use for this, it
// only records builds that finished: on 2026-12-23 it held 47 when Vercel had reached its limit, the statuses 110.

// "Deployments Created per Day": 100 on the Hobby plan, per account (https://vercel.com/docs/limits). Counting them over
// a rolling 24 h is our estimate: how Vercel measures its day is not checked. Projects that do not post a status on this
// repository's commits (and vercel CLI deploys) use up the same 100 and are not seen here.
export const DAILY_LIMIT = 100;
export const RESERVE = 10; // our choice: a release takes 2, the rest is for a retry and for what is not seen
const DAY = 24 * 60 * 60_000;
const VERCEL = /^Vercel\s+[–-]\s+/;
const RATE_LIMITED = /rate.?limit/i;

const at = (s) => Date.parse(s.created_at);
const isRefusal = (s) => VERCEL.test(s.context || '') && RATE_LIMITED.test(s.description || '');

/** The deployments Vercel accepted, one per target_url: [{ context, start }]. A refused push created none. */
export function deployments(statuses) {
  const byUrl = new Map();
  for (const s of statuses) {
    if (!VERCEL.test(s.context || '') || RATE_LIMITED.test(s.description || '')) continue;
    const d = byUrl.get(s.target_url);
    if (!d || at(s) < d.start) byUrl.set(s.target_url, { context: s.context, start: at(s) });
  }
  return [...byUrl.values()];
}

/**
 * @param {object[]} pushed   statuses of every commit pushed in the last 24 h
 * @param {Record<string, object[]>} release  the statuses of each commit or branch the release needs
 * @param {number} [unreadable] pushed commits whose statuses could not be read: two deployments each, one per project
 */
export function verdict({ pushed, release, unreadable = 0, now = Date.now() }) {
  const all = [...pushed, ...Object.values(release).flat()];
  const accepted = deployments(all);
  const count = accepted.filter((d) => now - d.start < DAY).length + 2 * unreadable;
  const newest = (times) => Math.max(-Infinity, ...times);
  // Vercel's last answer for a project, on any commit, was a refusal (a tie counts as one)
  const refusing = (context) => newest(all.filter((s) => s.context === context && isRefusal(s)).map(at))
    >= newest(accepted.filter((d) => d.context === context).map((d) => d.start));
  const used = `about ${count} of ${DAILY_LIMIT} Vercel deployments used in the last 24 hours`;
  const stop = (why) => ({ ok: false, count, message: `Release stopped: ${why}. Nothing was pushed to main; try again later.` });
  for (const [ref, statuses] of Object.entries(release)) {
    // A refusal is over only when Vercel's last answer for that project is an accepted deployment. One accepted since is
    // not enough: at the limit Vercel frees single slots and refuses again.
    const hit = statuses.find((s) => isRefusal(s) && now - at(s) < DAY && refusing(s.context));
    if (hit) return stop(`Vercel refused to deploy ${ref} (${hit.context}: "${hit.description}", ${hit.created_at}); ${used}`);
  }
  if (count >= DAILY_LIMIT - RESERVE) return stop(`${used}. With ${RESERVE} or fewer left no release is started, because it could go half live`);
  return { ok: true, count, message: `${used}: enough left for a release` };
}
