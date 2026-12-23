// Selftest: a known bug marked test.fail() never satisfies an acceptance (lib/verify-core.mjs). No app server: the
// verdict is read from given results (`reuse`), nothing runs.
import { test, expect } from '../../lib/fixtures.mjs';
import { verifyFindings } from '../../lib/verify-core.mjs';

test('[ST-XFAIL] a check that failed as marked (expectedFailure) is acceptance outcome fail with its reason, never pass', async () => {
  const entry = (checkId, extra) => ({ checkId, project: 'mp@pairA', title: `[${checkId}] x`, status: 'passed', violations: [], shots: [], ...extra });
  const reuse = { dir: '.', results: [entry('MP-X-1', { expectedFailure: 'known bug: Start does nothing' }), entry('MP-X-2')] };
  const finding = (id, check) => ({ id, acceptance: { criteria: ['x'], checks: [{ id: check, projects: ['mp@pairA'] }] } });
  const run = (expectFail) => verifyFindings([finding('F-KNOWN', 'MP-X-1'), finding('F-OK', 'MP-X-2')], { runId: 'adhoc/st-xfail', log: 'unused', reuse, expectFail, say: () => {} });

  const [known, ok] = await run(false);
  expect(known.outcome).toBe('fail');
  expect(known.asExpected).toBe(false);
  expect(known.criteria.map((c) => [c.outcome, c.lines[0].text])).toEqual([['fail', 'known bug: Start does nothing']]);
  expect(ok.outcome).toBe('pass');
  // A finding filed on the bug reproduces while the bug is there.
  expect((await run(true)).map((r) => r.asExpected)).toEqual([true, false]);
});
