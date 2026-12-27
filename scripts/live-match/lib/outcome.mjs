// What the live match check's attempts mean and what the owner reads about them (scripts/live-match/run.mjs). Pure.
// One failure is retried in a fresh process; two failures open one inbox item (key `live-match`); the next pass closes it.

export const KEY = 'live-match';
const TITLE = 'Two test players could not play a match on the live site';

/** Every secret, email address and JWT in `text` → ***. The log, the result file and the board are public. */
export function sanitize(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of [...secrets].filter(Boolean).sort((a, b) => b.length - a.length)) out = out.split(s).join('***');
  return out
    .replace(/eyJ[\w-]+(\.[\w-]*){0,2}/g, '***')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***');
}

/** The inbox item for a check that failed twice at `step`. `release`: "abc1234 (subject)" or null for a run no release started. */
export function inboxItem({ step, release = null, runUrl = null, trigger = 'manual' }) {
  const after = release ? `after the release ${release}` : trigger === 'daily' ? 'in the daily run' : 'in a run started by hand';
  const back = trigger === 'relay'
    ? 'To go back: run "Relay deploy" on the previous commit.'
    : 'To go back: "roll back first (`vercel rollback` pins the domain until `vercel promote`; see docs/DEPLOYMENT.md)", from the promote-to-prod steps; if the game server was released too, also run "Relay deploy" on the previous commit.';
  return {
    division: 'testers', kind: 'failed', key: KEY, title: TITLE,
    why: `It failed twice at the step "${step}", ${after}. ${runUrl ? 'The run has a screenshot of both players.' : ''} ${back} This closes by itself when the check passes again.`.replace(/ {2,}/g, ' '),
    look: runUrl,
  };
}

/** The inbox item when the job could not open the two accounts: nothing was checked, and nothing would be until it is fixed. */
export function accountsItem({ runUrl = null } = {}) {
  return {
    division: 'testers', kind: 'failed', key: KEY, title: 'The live match check could not open its two test players',
    why: 'So the live site was not checked: this says nothing about the site itself. The step "Open the test accounts" of the run says why: most often the database did not answer (the next run tries again), or an account that is not a test player holds a test player\'s email address. This closes by itself when the check passes.',
    look: runUrl,
  };
}

/**
 * attempts: [{ ok, step }] in order (`step` null: the check itself could not start, so it says nothing about the site);
 * openItem: the open inbox item of this check, or null. → { status, open: item to open or null, close: boolean }
 */
export function decide({ attempts, openItem = null, ...about }) {
  const last = attempts[attempts.length - 1];
  if (last.ok) return { status: 'ok', open: null, close: !!openItem };
  const told = attempts.length > 1 && last.step && !openItem;
  return { status: 'failed', open: told ? inboxItem({ ...about, step: last.step }) : null, close: false };
}

/** The run record's one sentence. */
export function summary(attempts) {
  const last = attempts[attempts.length - 1];
  if (last.ok) return attempts.length > 1 ? `Two test players played a match on the live site; the first try failed at "${attempts[0].step || 'starting the check'}".` : 'Two test players signed in and played a match on the live site.';
  return last.step ? `Two test players could not finish a match on the live site: it failed twice at "${last.step}".` : 'The live match check could not start; the next run tries again.';
}

/** One attempt, and exactly one more when it fails; then the inbox is told. `inbox`: { find(), open(item), close() } or null. */
export async function check({ attempt, inbox = null, about = {} }) {
  const attempts = [await attempt(1)];
  if (!attempts[0].ok) attempts.push(await attempt(2));
  const outcome = decide({ ...about, attempts, openItem: inbox ? await inbox.find() : null });
  if (inbox && outcome.open) await inbox.open(outcome.open);
  if (inbox && outcome.close) await inbox.close();
  return { attempts, ...outcome };
}
