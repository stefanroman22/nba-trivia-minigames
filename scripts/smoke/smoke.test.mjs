// node --test scripts/smoke/ — the daily smoke's decisions (lib/smoke-state.mjs), its selection and its argument rules.
// The I/O (the board, the store push, the agents) is not run here: the period lease is covered on a real local git store
// by scripts/check-core/period.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byCard, cardsOfRun, checkOutcomes, checksOfFinding, classifyFailures, nextOpen, recordOf, runsToPrune, summaryLines } from './lib/smoke-state.mjs';
import { LOGIC_CHECKS, SMOKE_PORTS, UI_CHECKS, UI_VIEWPORTS } from './lib/selection.mjs';
import { parseArgs, stepArgs, targetOf } from './run.mjs';
import { latestDailySlot, planPeriod } from '../check-core/lib/period.mjs';
import { SLOT } from './lib/selection.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('checkOutcomes: a check failing on one viewport fails; setup projects, skips and id-less tests are ignored', () => {
  const r = checkOutcomes([
    { checkId: 'GM-WORDLE-perfect', status: 'passed', project: 'phone-390' },
    { checkId: 'GM-WORDLE-perfect', status: 'failed', project: 'desktop-1366' },
    { checkId: 'AC-LOGIN-01', status: 'passed', project: 'phone-390' },
    { checkId: 'MP-RESULT-01', status: 'skipped', project: 'pairA' },
    { checkId: 'STACK-01', status: 'failed', project: 'stack-setup' },
    { status: 'failed', project: 'phone-390' },
    { checkId: 'LC-ROOMS-07', status: 'timedOut' },
  ]);
  assert.deepEqual(r, { failing: ['GM-WORDLE-perfect', 'LC-ROOMS-07'], passing: ['AC-LOGIN-01'] });
  assert.deepEqual(checkOutcomes(null), { failing: [], passing: [] });
});

test('classifyFailures: open / closed by hand / fix not on main are known (no model); new, shipped or unreadable are unknown', () => {
  const open = { A: { card: 'c1' }, B: { card: 'c2' }, C: { card: 'c3' }, D: { card: 'c4' }, E: { card: 'c5' }, F: { card: 'c1' } };
  const cards = {
    c1: { status: 'In Progress', commit: null, onMain: false },
    c2: { status: 'Done', commit: '', onMain: false },
    c3: { status: 'Done', commit: 'abc', onMain: false },
    c4: { status: 'Done', commit: 'def', onMain: true },
  };
  let calls = 0;
  const lookup = (id) => { calls++; if (!cards[id]) throw new Error('board down'); return cards[id]; };
  const r = classifyFailures(['A', 'B', 'C', 'D', 'E', 'F', 'G'], open, lookup);
  assert.deepEqual(r.known, [
    { check: 'A', card: 'c1', why: 'open', status: 'In Progress' },
    { check: 'B', card: 'c2', why: 'byHand', status: 'Done' },
    { check: 'C', card: 'c3', why: 'pending', status: 'Done' },
    { check: 'F', card: 'c1', why: 'open', status: 'In Progress' },
  ]);
  assert.deepEqual(r.unknown, ['D', 'E', 'G']); // D a regression, E the board did not answer, G never carded
  assert.equal(calls, 5, 'one lookup per card (c1 twice in open, looked up once)');
});

test('checksOfFinding + cardsOfRun: only this run\'s real ledger entries name a card, per check (findings and check bugs)', () => {
  assert.deepEqual(checksOfFinding({ evidence: { checkId: 'GM-X-perfect' }, acceptance: [{ id: 'GM-X-perfect' }, { lc: 'LC-ROOMS-07' }, {}] }), ['GM-X-perfect', 'LC-ROOMS-07']);
  const findings = [
    { id: 'F1', fingerprint: 'fp1', evidence: { checkId: 'GM-A-perfect' } },
    { id: 'F2', fingerprint: 'fp2', mergedFingerprints: ['fp2b'], acceptance: [{ lc: 'LC-AUTH-01' }] },
    { id: 'F3', fingerprint: 'fp3', evidence: { checkId: 'GM-B-perfect' } },
    { id: 'F4', fingerprint: 'fp4', evidence: { checkId: 'GM-C-perfect' } },
  ];
  const ledger = {
    fp1: { card: 'card-1', run: 'R' },
    fp2b: { card: 'card-2', run: 'R' },
    fp3: { card: 'card-3', run: 'OLDER' }, // another run's entry: not this run's push
    fp4: { card: 'DRY', run: 'R' },
    'check-bug|env|LC-ROOMS-08': { card: 'card-5', run: 'R' },
  };
  const bugKey = (b) => `${b.kind}|${b.key || b.checks.join(',')}`;
  assert.deepEqual(cardsOfRun({ runId: 'R', findings, ledger, bugs: [{ kind: 'env', checks: ['LC-ROOMS-08'] }], bugKey }),
    { 'GM-A-perfect': 'card-1', 'LC-AUTH-01': 'card-2', 'LC-ROOMS-08': 'card-5' });
});

test('nextOpen: a lasting failure keeps one card and its since; a pass clears it; checks not run are untouched', () => {
  const t1 = Date.parse('2026-12-01T03:20:00Z'), t2 = Date.parse('2026-12-02T03:20:00Z');
  let s = nextOpen({}, { ran: ['A', 'B', 'C'], failing: ['A', 'B'], carded: { A: 'card-1' }, runId: 'R1', now: t1 });
  assert.deepEqual(s.open, { A: { card: 'card-1', since: '2026-12-01T03:20:00.000Z', lastSeen: '2026-12-01T03:20:00.000Z', run: 'R1' } });
  assert.deepEqual(s.cleared, []); // B failed with no card: not remembered, so the next run asks the agents again
  s = nextOpen(s.open, { ran: ['A', 'C'], failing: ['A'], carded: {}, runId: 'R2', now: t2 });
  assert.equal(s.open.A.since, '2026-12-01T03:20:00.000Z');
  assert.equal(s.open.A.lastSeen, '2026-12-02T03:20:00.000Z');
  s = nextOpen({ ...s.open, Z: { card: 'card-9' } }, { ran: ['A'], failing: [], runId: 'R3', now: t2 });
  assert.deepEqual(s.cleared, [{ check: 'A', card: 'card-1' }]);
  assert.deepEqual(Object.keys(s.open), ['Z']);
  // A regression card replaces the old one (and restarts since).
  s = nextOpen({ A: { card: 'old', since: 'x' } }, { ran: ['A'], failing: ['A'], carded: { A: 'new' }, runId: 'R4', now: t2 });
  assert.equal(s.open.A.card, 'new');
  assert.equal(s.open.A.since, '2026-12-02T03:20:00.000Z');
});

test('a failure that lasts a week: the agents run on day one only, one card, then a comment a day, then closed', () => {
  const card = 'card-1';
  let open = {};
  let agentRuns = 0;
  const comments = [];
  for (let day = 1; day <= 8; day++) {
    const now = Date.parse(`2026-12-0${day}T03:30:00Z`);
    const failing = day <= 7 ? ['GM-WORDLE-perfect'] : [];
    const cls = classifyFailures(failing, open, () => ({ status: 'In Progress', commit: null, onMain: false }));
    for (const g of byCard(cls.known)) comments.push(`${g.card} day ${day}`);
    const carded = cls.unknown.length ? (agentRuns++, { 'GM-WORDLE-perfect': card }) : {};
    const n = nextOpen(open, { ran: ['GM-WORDLE-perfect'], failing, carded, runId: `R${day}`, now });
    open = n.open;
    if (day === 8) assert.deepEqual(n.cleared, [{ check: 'GM-WORDLE-perfect', card }]);
  }
  assert.equal(agentRuns, 1);
  assert.equal(comments.length, 6);
  assert.deepEqual(open, {});
});

test('byCard, runsToPrune, summaryLines', () => {
  assert.deepEqual(byCard([{ check: 'A', card: 'c1' }, { check: 'B', card: 'c2' }, { check: 'C', card: 'c1' }, { check: 'D', card: null }]),
    [{ card: 'c1', checks: ['A', 'C'] }, { card: 'c2', checks: ['B'] }]);
  const names = ['latest', 'notes.txt', ...Array.from({ length: 9 }, (_, i) => `2026120${i + 1}-0330`), ...Array.from({ length: 8 }, (_, i) => `2026120${i + 1}-0320-logic`)];
  assert.deepEqual(runsToPrune(names, 7).sort(), ['20261201-0320-logic', '20261201-0330', '20261202-0330']);
  const lines = summaryLines({ status: 'ok', holder: 'h', period: 'p', minutes: 12, checkers: { logic: { id: 'L', code: 0, failing: [] }, ui: { id: 'U', code: 1, failing: ['GM-A-perfect'] } },
    known: [{ check: 'GM-A-perfect', card: 'c1', why: 'open' }], agents: [], cleared: [], notes: [] });
  assert.equal(lines[0], 'smoke ok · run h · period from p · 12 min');
  assert.ok(lines.some((l) => l === 'ui: run U exit 1 · failing GM-A-perfect'));
  assert.equal(summaryLines({ status: 'failed', checkers: { logic: { id: 'L', code: 2, failing: [] } } })[1], 'logic: run L exit 2 · no check results');
});

test('selection: the subset the brief asked for, on one phone and one desktop', () => {
  assert.ok(UI_CHECKS.includes('GM-*-perfect') && UI_CHECKS.includes('AC-PROFILE-01') && UI_CHECKS.includes('MP-RESULT-01'));
  assert.equal(UI_VIEWPORTS, 'phone-390,desktop-1366');
  for (const id of ['LC-AUTH-01', 'LC-PROFILE-01', 'LC-GAMEDATA-01', 'LC-ROOMS-01']) assert.ok(LOGIC_CHECKS.includes(id), id);
  assert.match(SMOKE_PORTS, /^django=\d+,socket=\d+,web=\d+$/);
});

test('arguments: never a model larger than sonnet, never the main/dev branch as store; main run → Target main', () => {
  assert.throws(() => parseArgs(['--agent-model', 'opus']), /never uses a larger model/);
  assert.throws(() => parseArgs(['--state-branch', 'main']), /never main or dev/);
  assert.throws(() => parseArgs(['--ports', '8220']), /--ports/);
  const o = parseArgs(['--holder', 'h']);
  assert.equal(o.agentModel, 'sonnet');
  assert.equal(targetOf(o), 'main');
  assert.equal(targetOf(parseArgs(['--repo', '.'])), 'dev');
  const s = stepArgs(parseArgs(['--board', 'dry', '--mode', 'dev', '--ref', 'dev']));
  assert.ok(s.push('R', 'ui').includes('--dry-run'));
  assert.deepEqual(s.push('R', 'ui').slice(-3), ['--target', 'dev', '--dry-run']);
  assert.ok(s.ui.includes('--no-skip-blocked') && s.ui.includes('--skip-slow'));
  assert.equal(parseArgs(['plan', '--event', 'schedule']).cmd, 'plan');
});

test('the daily period: a trigger 23 h late still runs once; the next trigger of the day does not', () => {
  const slotOf = (t) => latestDailySlot(t, SLOT);
  const late = Date.parse('2026-12-08T02:40:00Z'); // the 03:17 cron of Dec 7, arriving almost a day late
  const p1 = planPeriod({ event: 'schedule', now: late, latestSlot: slotOf, doc: { lease: null, runs: [{ status: 'ok', startedAt: '2026-12-06T05:00:00Z' }] } });
  assert.equal(p1.run, true);
  assert.equal(new Date(p1.slot).toISOString(), '2026-12-07T03:00:00.000Z');
  const p2 = planPeriod({ event: 'schedule', now: late + 60_000, latestSlot: slotOf, doc: { lease: null, runs: [{ status: 'ok', startedAt: new Date(late).toISOString() }] } });
  assert.equal(p2.run, false);
});

test('the CLI: `plan` and --dry-run exit 0 and execute nothing', () => {
  const cli = fileURLToPath(new URL('./run.mjs', import.meta.url));
  const p = spawnSync(process.execPath, [cli, 'plan', '--event', 'schedule', '--now', '2026-12-08T02:40:00Z', '--state-branch', 'smoke-test-no-such-branch'], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /^run=true$/m);
  assert.match(p.stdout, /^slot=2026-12-07T03:00:00.000Z$/m);
  const d = spawnSync(process.execPath, [cli, '--dry-run', '--board', 'dry', '--agents', 'off'], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stdout, /nothing is executed/);
  assert.equal(spawnSync(process.execPath, [cli, '--agent-model', 'opus'], { encoding: 'utf8' }).status, 2);
});

test('recordOf: the run record says ok / partial / failed in one plain sentence, check and ticket ids only', () => {
  const green = recordOf({ status: 'ok', checkers: { logic: { failing: [] }, ui: { failing: [] } }, notes: [] });
  assert.equal(green.status, 'ok');
  assert.match(green.summary, /^The daily smoke test passed every basic check/);
  const known = recordOf({ status: 'ok', checkers: { logic: { failing: ['LC-AUTH-01'] }, ui: { failing: ['G-LOAD-01'] } },
    known: [{ check: 'LC-AUTH-01', card: 't-20261201-auth', why: 'open' }], cards: { ui: { new: 1, regression: 0 } }, cleared: [{ check: 'AC-LOGIN-01', card: 't-20261120-login' }], notes: [] });
  assert.equal(known.status, 'ok');
  assert.equal(known.summary, 'The daily smoke test found 2 failing checks: 1 already has a ticket and 1 new ticket was filed; 1 check that failed before passes again.');
  assert.deepEqual(known.items, [
    { title: 'LC-AUTH-01', result: 'failed', ref: 't-20261201-auth' },
    { title: 'G-LOAD-01', result: 'failed', ref: '' },
    { title: 'AC-LOGIN-01', result: 'passed', ref: 't-20261120-login' },
  ]);
  assert.deepEqual(known.counts, { failing: 2, filed: 1, known: 1, passingAgain: 1 });
  const partial = recordOf({ status: 'failed', checkers: { ui: { failing: ['G-LOAD-01'] } }, notes: ['ui failures not carded (--agents off): G-LOAD-01'] });
  assert.equal(partial.status, 'partial');
  assert.match(partial.summary, /could not be turned into tickets\.$/);
  const infra = recordOf({ status: 'failed', checkers: {}, notes: ['logic infra exit 2 (run -), see smoke-x.log'] });
  assert.equal(infra.status, 'failed');
  assert.ok(!infra.summary.includes('smoke-x.log'));
});
