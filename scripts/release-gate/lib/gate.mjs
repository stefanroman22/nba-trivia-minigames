// What a release gate verdict means in words (scripts/release-gate/run.mjs writes it to the board; tests: ../gate.test.mjs).
// The verdict comes from the checks side by side (scripts/check-parallel/run.mjs report):
//   { result: pass | fail, sha, passed, failing: [{ id, where, words }], flaky: [same], unchecked: [{ title, why }],
//     leftOut: [part], scope }
// It fails closed: no verdict, or one of another commit, is a blocked release.
export const STATUS_CONTEXT = 'release-gate/functional';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The verdict of `sha`, or a blocked one saying why there is none. `testSite`: GitHub's result of the test-site job. */
export function verdictOf(v, sha, testSite) {
  const ok = v?.sha === sha && ['pass', 'fail'].includes(v.result);
  const out = ok ? { ...v, unchecked: [...v.unchecked] } : { result: 'fail', sha, passed: 0, failing: [], flaky: [], leftOut: [], unchecked: [{ title: 'The checks', why: 'they stopped before there was a result' }] };
  if (testSite !== 'success') {
    out.result = 'fail';
    out.unchecked.push({ title: 'The test players on the test site', why: testSite === 'failure' ? 'they could not log in, play alone or play online, or the check could not start (see its log)' : `the job ended "${testSite || 'unknown'}"` });
  }
  return out;
}

/** The commit status' text. */
export const description = (v) => cut(v.result === 'pass' ? `${plural(v.passed, 'test')} passed${v.flaky.length ? `, ${v.flaky.length} only on the second try` : ''}` : `blocked: ${[...new Set(v.failing.map((c) => c.id)), ...v.unchecked.map((u) => `"${u.title}" not passed`)].join(', ')}`, 140);

/** The owner's inbox item for a blocked release, or null. The board keeps one open item per title, so the title holds the commit only. */
export function inboxItem(v, runUrl = null) {
  if (v.result === 'pass') return null;
  const what = [...v.failing.map((c) => `${cut(oneLine(c.words), 110)} (${c.id})`), ...v.unchecked.map((u) => `${u.title}: ${cut(oneLine(u.why), 110)}`)];
  return {
    kind: 'failed', division: 'testers', key: `release-gate:${v.sha}`,
    title: `Release blocked: checks failed on ${v.sha.slice(0, 7)}`,
    why: cut(`Nothing went live. ${what.slice(0, 4).join('; ')}${what.length > 4 ? `; and ${what.length - 4} more` : ''}.`, 600),
    look: runUrl,
  };
}

/** The run record (division testers, name release-gate). `skip`: the owner releases without the gate, { sha, reason, actor }. */
export function recordOf(v, skip = null) {
  if (skip) return { status: 'skipped', summary: cut(`${oneLine(skip.actor)} released ${skip.sha.slice(0, 7)} without the release gate. Reason: ${oneLine(skip.reason)}`, 300), counts: {}, items: [] };
  const s7 = v.sha.slice(0, 7);
  const bad = [...v.failing.map((c) => `${c.id}: ${cut(oneLine(c.words), 150)}`), ...v.unchecked.map((u) => `${u.title}: ${cut(oneLine(u.why), 150)}`)];
  return {
    status: v.result === 'pass' ? 'ok' : 'failed',
    counts: { passed: v.passed, failing: v.failing.length, flaky: v.flaky.length, notChecked: v.unchecked.length },
    items: [...bad.map((title) => ({ title, result: 'failed', ref: '' })), ...v.flaky.map((c) => ({ title: `${c.id}: passed only on the second try`, result: 'passed', ref: '' }))],
    summary: v.result === 'pass'
      ? cut(`The release gate passed ${s7}: ${description(v)}, and the test players could play on the test site.${v.leftOut?.length ? ` Not needed for these changes: ${v.leftOut.join('; ')}.` : ''}`, 300)
      : `The release gate blocked ${s7}: ${plural(bad.length, 'thing')} failed or could not be checked. Nothing went live.`,
  };
}

/** Only a real promotion writes to the board: a ci-test branch prints. */
export const mayWrite = ({ ref = '', dryRun = false }) => !dryRun && !/^refs\/heads\/ci-test\//.test(ref);
