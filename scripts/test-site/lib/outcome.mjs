// What the test-site checks' results mean in words (scripts/test-site/run.mjs). Pure.
export const KEY = 'test-site';
const WHAT = { 'TS-SOLO-01': 'log in and play alone', 'TS-ONLINE-01': 'play each other online', 'TS-SIGNUP-01': 'sign up' };

/** The password, every email address and every JWT in `text` → ***. The log, the result file and the board are public. */
export function sanitize(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets.filter(Boolean)) out = out.split(s).join('***');
  return out.replace(/eyJ[\w-]+(\.[\w-]*){0,2}/g, '***').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***');
}

const at = (r) => `${WHAT[r.check]} (stopped at "${r.step || 'starting the check'}")`;

/** results: [{ check, ok, tries, step }] → the run record's one sentence. */
export function summary(results) {
  const failed = results.filter((r) => !r.ok);
  if (failed.length) return `On the test site a test player could not ${failed.map(at).join(', nor ')}.`;
  const retried = results.filter((r) => r.tries > 1).length;
  return `On the test site the test players could ${results.map((r) => WHAT[r.check]).join(', ')}${retried ? ` (${retried} needed a second try)` : ''}.`;
}

/** The inbox item for checks that failed twice. */
export const inboxItem = (failed, runUrl = null) => ({
  division: 'testers', kind: 'failed', key: KEY, title: 'The test site: a test player could not play',
  why: `A test player could not ${failed.map(at).join(', nor ')}, twice in a row. Players on the live site are not affected, but do not release dev until this is fixed. It closes by itself when the checks pass again.`,
  look: runUrl,
});
