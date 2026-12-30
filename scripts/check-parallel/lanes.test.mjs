// node --test "scripts/check-parallel/*.test.mjs": every test of both checkers is in exactly one lane, and the report never
// calls something passed that did not run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIRST, LANES } from './lanes.mjs';
import { notRun } from '../ui-check/lib/runner.mjs';
import { assess, combine, holes, inLane, listTests, markdown, matches, matrixOf, narrowed, playersFor, usable, verdict } from './lib.mjs';

const ui = listTests('ui'), logic = listTests('logic');

test('every test of UI check and Logic Check is in exactly one lane', () => {
  assert.ok(ui.length > 900 && logic.length > 40, `${ui.length} UI, ${logic.length} Logic tests listed`);
  assert.deepEqual(holes(ui, 'ui'), []);
  assert.deepEqual(holes(logic, 'logic'), []);
});

test('a test no lane has, or two lanes have, is named', () => {
  assert.equal(holes([{ id: 'XX-NEW-01', project: 'guest@phone-390', title: '', perf: false }], 'ui').length, 1);
  assert.match(holes(logic.slice(0, 1), 'logic', [...LANES, FIRST, { ...LANES[0], id: 'twice' }])[0], /twice/);
});

test('every lane has tests, no two share an id, and they fit the 20 machines a free account may use at once', () => {
  for (const l of [FIRST, ...LANES]) for (const [kind, tests] of [['ui', ui], ['logic', logic]]) if (l[kind]) assert.ok(tests.some((t) => inLane(l, kind, t)), `${l.id} ${kind}`);
  for (const l of [FIRST, ...LANES]) for (const p of [...(l.logic || []), ...(l.ui?.only || [])]) assert.ok([...ui, ...logic].some((t) => inLane(l, t.id.startsWith('LC-') ? 'logic' : 'ui', t) && matches([p], t.id)), `${l.id}: nothing for ${p}`);
  assert.equal(new Set(LANES.map((l) => l.id)).size, LANES.length);
  assert.ok(LANES.length <= 19, 'one is left for whatever else runs');
  assert.deepEqual(JSON.parse(matrixOf(LANES).include[2].lane), LANES[2]);
});

const t = (id, project = 'guest@phone-390') => ({ id, project, title: `[${id}] it works` });
const r = (id, status, project) => ({ checkId: id, status, project: t(id, project).project, title: `[${id}] it works`, violations: [] });

test('a check that skips itself at this size is no error for a lane; one without a result is', () => {
  const results = [{ checkId: 'A', project: 'games@phone-390', status: 'passed' }, { checkId: 'B', project: 'games@phone-390', status: 'skipped' }];
  const ask = { only: 'A,B,C', projects: ['games@phone-390'] };
  assert.deepEqual(notRun(results, ask).never, ['B', 'C']);
  assert.deepEqual(notRun(results, { ...ask, skipsOk: true }).never, ['C']);
});

test('assess: a missing result, a crash or a nameless failure is never a pass', () => {
  assert.deepEqual(assess([t('A'), t('B')], [r('A', 'passed'), r('B', 'skipped')], 0), { failing: [], passed: 1, skipped: 1, infra: null });
  assert.equal(assess([t('A')], [r('A', 'timedOut')], 1).failing.length, 1);
  assert.match(assess([t('A'), t('B')], [r('A', 'passed')], 0).infra, /1 of 2 tests gave no result \(B at/);
  assert.match(assess([t('A')], null, 2).infra, /exit 2/);
  assert.match(assess([t('A')], [r('A', 'passed')], 1).infra, /without naming/);
});

test('report: a lane that is missing, or tested another commit, is not finished', () => {
  const lanes = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], file = (lane, more) => ({ lane, sha: 'x'.repeat(40), passed: 3, skipped: 0, failing: [], flaky: [], infra: null, minutes: 2, ...more });
  const sha = 'x'.repeat(40);
  assert.equal(combine(lanes, [file('a'), file('b')], sha).ok, true);
  assert.equal(combine(lanes, [file('a')], sha).ok, false);
  assert.equal(combine(lanes, [file('a'), file('b', { sha: 'y' })], sha).ok, false);
  assert.equal(combine([], [], sha).ok, false);
  assert.match(combine(lanes, [file('a', { infra: 'down' })], sha).rows[1].infra, /not started/);
  const bad = combine(lanes, [file('a'), file('b', { failing: [{ ...t('G-NAV-01'), rules: ['footer-reach'] }] })], sha);
  assert.equal(bad.ok, false);
  assert.match(markdown(bad, { sha, scope: '' }), /\*\*G-NAV-01\*\* at phone-390: it works \(footer-reach\)/);
});

test('a small selection keeps only its lanes', () => {
  const only = narrowed(LANES, (p) => (p.includes('AC-*') ? ['AC-LOGIN-01'] : []));
  assert.deepEqual(only.map((l) => l.id), ['account', 'speed-account', 'small']); // the small tests run every time
  assert.equal(ui.filter((x) => inLane(only[0], 'ui', x)).length, 0); // AC-LOGIN-01 is a timing test: that lane then has nothing to do, and says so
});

test('after a fix: an earlier verdict counts only for the same live version, an ancestor, and when every part had finished', () => {
  const sha = 'a'.repeat(40), live = 'b'.repeat(40), yes = { live, isAncestor: () => true };
  const lanes = [{ id: 'logic', title: 'Backend' }], file = (more) => ({ lane: 'logic', sha, passed: 3, skipped: 0, failing: [], flaky: [], infra: null, ...more });
  const of = (f) => verdict(combine(lanes, f, sha), { sha, live });
  const failed = of([file({ failing: [{ ...t('G-NAV-01'), rules: [] }, { ...t('G-NAV-01', 'guest@tablet-768'), rules: [] }] })]);
  assert.deepEqual(usable(failed, yes).failing.map((f) => [f.id, f.where]), [['G-NAV-01', 'phone-390, tablet-768']]);
  assert.ok(usable(of([file()]), yes));
  assert.equal(usable(failed, { ...yes, live: 'c'.repeat(40) }), null);
  assert.equal(usable(failed, { ...yes, isAncestor: () => false }), null);
  assert.equal(usable(of([]), yes), null); // the part did not report
  assert.equal(usable(of([file({ infra: 'down' })]), yes), null);
  for (const v of [null, {}, { ...failed, failing: [{ id: 'x; rm' }] }, { ...failed, result: 'pass' }]) assert.equal(usable(v, yes), null);
  assert.ok(failed.leftOut.includes('Log in and profile') && failed.leftOut.length === LANES.length - 1);
});

test('the test players: alone always; online and sign-up only when touched', () => {
  assert.equal(playersFor({ mode: 'full' }).length, 3);
  assert.equal(playersFor(null).length, 3);
  assert.deepEqual(playersFor({ mode: 'small', logic: ['LC-AUTH-01'], ui: ['GM-wordle-*', 'MP-LOOK-*'] }), ['TS-SOLO-01']);
  assert.deepEqual(playersFor({ mode: 'small', logic: ['LC-ROOMS-*'], ui: ['MP-*'] }), ['TS-SOLO-01', 'TS-ONLINE-01']);
  assert.deepEqual(playersFor({ mode: 'small', logic: [], ui: ['AC-*'] }), ['TS-SOLO-01', 'TS-SIGNUP-01']);
});
