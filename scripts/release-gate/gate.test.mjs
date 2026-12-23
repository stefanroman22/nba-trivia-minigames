// node --test scripts/release-gate/*.test.mjs — the release gate's decisions (lib/gate.mjs), its selection against the two real
// CHECKS.md files, one job's flow with fake checkers, and what `report` would write. Nothing here starts a stack, the
// board or notify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOGIC_CHECKS_MD, UI_CHECKS_MD } from '../check-core/lib/services.mjs';
import { MP_PAIRS, VIEWPORTS } from '../ui-check/lib/viewports.mjs';
import { parsePorts } from '../check-core/lib/ports.mjs';
import { visibleGames } from '../ui-check/lib/games-catalog.mjs';
import { adapterFor } from '../ui-check/games/index.mjs';
import { EVERY, GATE_JOBS, GATE_PORTS, RETRY_CAP } from './lib/selection.mjs';
import { SMOKE_PORTS } from '../smoke/lib/selection.mjs';
import { assess, coverage, documentedIds, inboxItem, matches, matrix, mayWrite, mustRun, noVerdict, outcomes, recordOf, retriable, summaryMarkdown, verdict } from './lib/gate.mjs';
import { checkerArgs, parseArgs, recordIsThere, reportPlan, runJob } from './run.mjs';

const SHA = 'a'.repeat(40);
const DOCS = [LOGIC_CHECKS_MD, UI_CHECKS_MD].flatMap((f) => documentedIds(readFileSync(f, 'utf8')));
const res = (checkId, vp, status = 'passed', suite = 'account') => ({ checkId, project: vp ? `${suite}@${vp}` : 'api', status, title: `[${checkId}] @perf does ${checkId}` });

// --- selection ---------------------------------------------------------------------------------------------------
test('matches: * stays within an id, everything else is literal', () => {
  assert.ok(matches('GM-*-perfect', 'GM-who-are-ya-perfect'));
  assert.ok(matches('LC-AUTH-*', 'LC-AUTH-GOOGLE-01'));
  assert.ok(!matches('GM-*-perfect', 'GM-wordle-wrong'));
  assert.ok(!matches('MP-RES-*', 'MP-RESULT-01'));
  assert.ok(!matches('AC-LOGIN-01', 'AC-LOGIN-011'));
  assert.ok(!matches('AC.LOGIN-01', 'AC-LOGIN-01'));
});

test('selection: every id of the families that run whole is in exactly one job', () => {
  for (const f of EVERY) assert.ok(DOCS.some((id) => id.startsWith(f)), `${f} is in no CHECKS.md`);
  assert.deepEqual(coverage(DOCS, EVERY), []);
});

test('coverage: a new id no job runs, and one two jobs run, are named', () => {
  assert.deepEqual(coverage(['MP-NEW-01'], EVERY), ['MP-NEW-01 is run by no job']);
  const twice = [...GATE_JOBS, { id: 'more', ui: ['MP-ROOM-01'] }];
  assert.deepEqual(coverage(['MP-ROOM-01'], EVERY, twice), ['MP-ROOM-01 is run by online-rooms and more: once is enough']);
});

test('selection: every entry names a documented check, the card\'s account checks are in, jobs are well formed', () => {
  assert.equal(new Set(GATE_JOBS.map((j) => j.id)).size, GATE_JOBS.length);
  const sample = (id) => id.replace('<scenario>', 'perfect').replace(/<[a-z]+>/g, 'x');
  for (const j of GATE_JOBS) {
    assert.match(j.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(j.title);
    assert.ok(j.command ? !j.logic && !j.ui : j.logic?.length || j.ui?.length, `${j.id}: checks or a command`);
    for (const p of [...(j.logic || []), ...(j.ui || []), ...(j.gaps || [])]) assert.ok(DOCS.some((d) => matches(p, sample(d))), `${j.id}: ${p} matches no documented check`);
    if (j.ui) for (const v of j.vp.split(',')) assert.ok(VIEWPORTS[v] || MP_PAIRS[v], `${j.id}: unknown viewport ${v}`);
  }
  const ui = GATE_JOBS.flatMap((j) => j.ui || []);
  for (const id of ['AC-LOGIN-01', 'AC-LOGIN-02', 'AC-SIGNUP-02', 'AC-PROFILE-01', 'AC-GOOGLE-01', 'AC-GOOGLE-02']) assert.equal(ui.filter((x) => x === id).length, 1, id);
  assert.deepEqual(GATE_JOBS.filter((j) => j.ui?.includes('GM-*-perfect')).map((j) => j.vp).sort(), ['desktop-1366', 'phone-390']);
  assert.notDeepEqual(parsePorts(GATE_PORTS), parsePorts(SMOKE_PORTS));
});

test('every visible game can be played by the gate (a new game without an adapter would block every release)', () => {
  const games = visibleGames().filter((g) => g.id !== 'coming-soon');
  assert.ok(games.length > 5);
  for (const g of games) assert.equal(adapterFor(g.id)?.scenarios?.perfect, true, g.id);
});

test('matrix through the CLI: the workflow gets one line of JSON', () => {
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'release-gate-')), 'out.txt');
  const r = cli(['matrix'], { GITHUB_OUTPUT: out });
  assert.equal(r.status, 0, r.stderr);
  const line = readFileSync(out, 'utf8');
  assert.match(line, /^matrix=\{.*\}\n$/);
  assert.deepEqual(JSON.parse(line.slice('matrix='.length)).include.map((j) => j.id), GATE_JOBS.map((j) => j.id));
});

test('matrix: every job with its limit; a command + postgres entry needs nothing else', () => {
  const m = matrix([...GATE_JOBS, { id: 'upgrade', title: 'Upgrade', command: 'node x.mjs', postgres: 'postgres:16', timeoutMin: 10 }]);
  assert.equal(m.include.length, GATE_JOBS.length + 1);
  assert.deepEqual(m.include.at(-1), { id: 'upgrade', title: 'Upgrade', timeoutMin: 10, postgres: 'postgres:16' });
  assert.deepEqual(m.include[0], { id: 'login-profile', title: 'Login, signup, profile', timeoutMin: 25, postgres: '' });
});

// --- one run read against what it should have run ----------------------------------------------------------------
const VPS = ['phone-390', 'desktop-1366'];
test('assess: a check failing on one viewport fails there, in plain words; the others pass', () => {
  const a = assess({ patterns: ['AC-LOGIN-01', 'AC-LOGIN-02'], vps: VPS, code: 1, results: [
    res('AC-LOGIN-01', 'phone-390', 'timedOut'), res('AC-LOGIN-01', 'desktop-1366'), res('AC-LOGIN-02', 'phone-390'), res('AC-LOGIN-02', 'desktop-1366')] });
  assert.equal(a.infra, null);
  assert.deepEqual(a.failing, [{ id: 'AC-LOGIN-01', vp: 'phone-390', words: 'does AC-LOGIN-01' }]);
  assert.deepEqual(a.passing.map((c) => c.id), ['AC-LOGIN-02']);
});

test('assess fails closed: exit codes, nothing ran, a pattern that matched nothing, skipped, missing on a viewport, gaps', () => {
  const ok = [res('AC-LOGIN-01', 'phone-390'), res('AC-LOGIN-01', 'desktop-1366')];
  const run = (o) => assess({ patterns: ['AC-LOGIN-01'], vps: VPS, code: 0, results: ok, ...o }).infra;
  assert.equal(run({}), null);
  assert.match(run({ code: 2 }), /could not run \(exit 2\)/);
  assert.match(run({ code: -1 }), /could not run/);
  assert.match(run({ code: 1 }), /without naming a check/);
  assert.match(run({ results: null }), /nothing ran/);
  assert.match(run({ results: [] }), /nothing ran/);
  assert.match(run({ patterns: ['AC-LOGIN-01', 'MP-GONE-*'] }), /^MP-GONE-\* did not run$/);
  assert.match(run({ results: [ok[0]] }), /^AC-LOGIN-01 did not run on desktop-1366$/);
  assert.match(run({ results: [ok[0], res('AC-LOGIN-01', 'desktop-1366', 'skipped')] }), /did not run on desktop-1366/);
  assert.match(run({ results: VPS.map((v) => res('AC-LOGIN-01', v, 'skipped')) }), /AC-LOGIN-01 was skipped/);
  assert.match(assess({ patterns: ['GM-*-perfect'], gaps: ['GM-*-adapter'], vps: ['phone-390'], code: 0, results: [res('GM-a-perfect', 'phone-390'), res('GM-b-adapter', 'phone-390', 'skipped')] }).infra, /GM-b-adapter: this one cannot be checked yet/);
  // Logic Check has no viewports: one result is enough
  assert.equal(assess({ patterns: ['LC-AUTH-*'], code: 0, results: [res('LC-AUTH-01', null)] }).infra, null);
});

test('a family that runs whole: every documented id needs a result, a <placeholder> row and other families do not', () => {
  const docs = ['LC-AUTH-01', 'LC-AUTH-02', 'MP-GAME-<game>', 'GM-<game>-adapter', 'LC-PAGES-01'];
  assert.deepEqual(mustRun(docs, EVERY, ['LC-AUTH-*', 'MP-GAME-*', 'LC-PAGES-*']), ['LC-AUTH-01', 'LC-AUTH-02']);
  const run = (results) => assess({ patterns: ['LC-AUTH-*'], must: ['LC-AUTH-01', 'LC-AUTH-02'], code: 0, results }).infra;
  assert.equal(run([res('LC-AUTH-01', null), res('LC-AUTH-02', null)]), null);
  assert.equal(run([res('LC-AUTH-01', null)]), 'LC-AUTH-02 did not run');
  assert.equal(run([res('LC-AUTH-01', null), res('LC-AUTH-02', null, 'skipped')]), 'LC-AUTH-02 was skipped');
  // the real files: every job with such a family has ids to wait for, but the one whose only row is a placeholder
  for (const j of GATE_JOBS) for (const kind of ['logic', 'ui']) {
    const whole = (j[kind] || []).filter((p) => EVERY.some((f) => p.startsWith(f)));
    if (whole.length) assert.equal(mustRun(DOCS, EVERY, whole).length > 0, j.id !== 'online-games', `${j.id} ${kind}`);
  }
});

test('outcomes and the cap', () => {
  const f = [{ id: 'A' }, { id: 'B' }], p = [{ id: 'C' }];
  assert.deepEqual(outcomes({ failing: f, passing: p, passedAgain: ['B'] }).map((c) => [c.id, c.outcome]), [['A', 'fail'], ['B', 'flaky'], ['C', 'pass']]);
  assert.equal(retriable(Array(RETRY_CAP).fill({})), true);
  assert.equal(retriable(Array(RETRY_CAP + 1).fill({})), false);
});

// --- one job's flow ----------------------------------------------------------------------------------------------
const entry = { id: 'x', title: 'X', logic: ['LC-AUTH-*'], ui: ['AC-*'], suites: 'account', vp: 'phone-390' };
const quiet = () => {}, documented = [];
/** A fake checker: `plan[id]` = the statuses of its successive runs (default passed). */
function fake(ids, plan = {}) {
  const calls = [], n = {};
  const run = async (kind, want) => {
    calls.push([kind, want.join(',')]);
    const results = ids[kind].filter((id) => want.some((p) => matches(p, id))).map((id) => {
      n[id] = (n[id] || 0) + 1;
      return res(id, kind === 'ui' ? 'phone-390' : null, plan[id]?.[n[id] - 1] || 'passed');
    });
    return { code: results.some((r) => r.status === 'failed') ? 1 : 0, results };
  };
  return { run, calls };
}
const IDS = { logic: ['LC-AUTH-01', 'LC-AUTH-02'], ui: ['AC-LOGIN-01', 'AC-X-01', 'AC-X-02', 'AC-X-03', 'AC-X-04', 'AC-X-05'] };

test('runJob: a failure runs once more on its own; twice failed = fail, passed then = flaky, both listed', async () => {
  const f = fake(IDS, { 'LC-AUTH-02': ['failed', 'passed'], 'AC-LOGIN-01': ['failed', 'failed'] });
  const r = await runJob(entry, { run: f.run, documented, log: quiet });
  assert.deepEqual(f.calls, [['logic', 'LC-AUTH-*'], ['ui', 'AC-*'], ['logic', 'LC-AUTH-02'], ['ui', 'AC-LOGIN-01']]);
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c.outcome]));
  assert.equal(by['LC-AUTH-02'], 'flaky');
  assert.equal(by['AC-LOGIN-01'], 'fail');
  assert.equal(by['LC-AUTH-01'], 'pass');
  assert.equal(r.checks.length, 8);
  assert.equal(r.infra, null);
});

test('runJob: one documented check of a whole family missing blocks the job', async () => {
  const f = fake(IDS);
  const go = (docs) => runJob(entry, { run: f.run, documented: docs, log: quiet });
  assert.equal((await go(IDS.logic)).infra, null);
  assert.equal((await go([...IDS.logic, 'LC-AUTH-03'])).infra, 'Logic Check: LC-AUTH-03 did not run');
  await assert.rejects(runJob(entry, { log: quiet, run: f.run })); // the ids are never left out by accident
});

test('runJob: what is saved on the way blocks, and names the failed checks before any retry', async () => {
  const saved = [], f = fake(IDS, { 'LC-AUTH-02': ['failed', 'passed'], 'AC-LOGIN-01': ['failed', 'passed'] });
  const asFile = (r) => ({ job: entry.id, sha: SHA, minutes: 1, ...r });
  const last = asFile(await runJob(entry, { run: f.run, documented, log: quiet, save: (r) => saved.push({ calls: f.calls.length, ...asFile(structuredClone(r)) }) }));
  assert.deepEqual(saved.map((s) => s.calls), [1, 2]); // after Logic Check; after UI check, before the two retries
  assert.match(saved[0].infra, /stopped before every check had run/);
  assert.deepEqual(saved[1].checks.filter((c) => c.outcome === 'fail').map((c) => c.id), ['LC-AUTH-02', 'AC-LOGIN-01']);
  for (const s of saved) {
    const v = verdict({ files: [s], sha: SHA, jobsResult: 'cancelled', jobs: [entry] });
    assert.equal(v.result, 'fail');
    assert.match(v.description, /LC-AUTH-02/);
  }
  assert.equal(verdict({ files: [last], sha: SHA, jobsResult: 'success', jobs: [entry] }).result, 'pass');
  // no failure: nothing that could pass is on disk before the end
  const clean = [];
  await runJob(entry, { run: fake(IDS).run, documented, log: quiet, save: (r) => clean.push(r.infra) });
  assert.deepEqual(clean, ['stopped before every check had run']);
  const cmd = [];
  await runJob({ id: 'u', title: 'U', command: 'x' }, { log: quiet, runCommand: async () => ({ code: 1 }), save: (r) => cmd.push(r.checks[0].outcome) });
  assert.deepEqual(cmd, ['fail']);
});

test('runJob: over the cap nothing is retried and everything that failed stays failed', async () => {
  const f = fake(IDS, Object.fromEntries(IDS.ui.map((id) => [id, ['failed', 'passed']])));
  const r = await runJob(entry, { run: f.run, documented, log: quiet });
  assert.equal(f.calls.length, 2);
  assert.equal(r.checks.filter((c) => c.outcome === 'fail').length, 6);
});

test('runJob: a retry that ran nothing is not a pass; an infra result stops the job', async () => {
  let n = 0;
  const r = await runJob({ ...entry, logic: undefined }, { log: quiet, documented, run: async () => (n++ ? { code: 0, results: [] } : { code: 1, results: [res('AC-LOGIN-01', 'phone-390', 'failed')] }) });
  assert.equal(r.checks[0].outcome, 'fail');
  const calls = [];
  const i = await runJob(entry, { log: quiet, documented, run: async (k) => { calls.push(k); return { code: 2, results: null }; } });
  assert.deepEqual(calls, ['logic']);
  assert.match(i.infra, /^Logic Check: the checks could not run \(exit 2\)/);
});

test('runJob: a command entry passes on exit 0 and is retried once', async () => {
  const job = (codes) => runJob({ id: 'upgrade', title: 'Upgrade', command: 'x' }, { log: quiet, runCommand: async () => ({ code: codes.shift() }) }).then((r) => [r.checks[0].id, r.checks[0].outcome, codes.length]);
  assert.deepEqual(await job([0, 1]), ['upgrade', 'pass', 1]);
  assert.deepEqual(await job([1, 0]), ['upgrade', 'flaky', 0]);
  assert.deepEqual(await job([1, -1]), ['upgrade', 'fail', 0]);
});

test('checkerArgs: this checkout, prod, nothing skipped', () => {
  for (const kind of ['logic', 'ui']) {
    const a = checkerArgs(GATE_JOBS[0], kind, ['A', 'B-*'], GATE_PORTS).join(' ');
    assert.match(a, /--only A,B-\* --mode prod --ref \. --keep-stack --no-skip-blocked --ports django=/);
    assert.ok(!a.includes('--skip-slow'));
  }
});

// --- the verdict -------------------------------------------------------------------------------------------------
const file = (job, o = {}) => ({ job, sha: SHA, minutes: 3, infra: null, checks: [{ id: `${job}-01`, vp: 'phone-390', words: 'log in', outcome: 'pass' }], ...o });
const files = (over = {}) => GATE_JOBS.map((j) => file(j.id, over[j.id]));

test('verdict: pass only when every job reported good checks on this commit', () => {
  const v = verdict({ files: files(), sha: SHA, jobsResult: 'success' });
  assert.equal(v.result, 'pass');
  assert.equal(v.description, `${GATE_JOBS.length} checks passed`);
  const bad = (over, o = {}) => verdict({ files: files(over), sha: SHA, ...o });
  const id = GATE_JOBS[0].id;
  assert.equal(bad({ [id]: { infra: 'x' } }).result, 'fail');
  assert.equal(bad({ [id]: { checks: [] } }).result, 'fail');
  assert.equal(bad({ [id]: { checks: undefined } }).result, 'fail');
  assert.equal(bad({ [id]: { sha: 'b'.repeat(40) } }).result, 'fail');
  assert.equal(bad({ [id]: { checks: [{ id: 'A', outcome: 'who knows' }] } }).result, 'fail');
  assert.equal(verdict({ files: files().slice(1), sha: SHA }).result, 'fail');
  assert.equal(verdict({ files: [], sha: SHA }).result, 'fail');
  assert.equal(verdict({ files: [], sha: SHA, jobs: [] }).result, 'fail');
  // a file left by an earlier attempt does not stand in for a job that crashed this time
  for (const r of ['failure', 'cancelled', 'skipped']) assert.equal(bad({}, { jobsResult: r }).result, 'fail', r);
});

test('verdict + summary: failing, flaky and unchecked are named in plain words; flaky alone passes but is listed', () => {
  const flaky = { checks: [{ id: 'MP-ROOM-01', vp: 'pairA', words: 'a friend room starts', outcome: 'flaky' }] };
  const p = verdict({ files: files({ 'online-rooms': flaky }), sha: SHA });
  assert.equal(p.result, 'pass');
  assert.match(p.description, /1 only on the second try/);
  assert.match(summaryMarkdown(p), /Flaky[\s\S]*\*\*MP-ROOM-01\*\* \(pairA\): a friend room starts/);
  const v = verdict({ files: files({ 'online-rooms': flaky, 'login-profile': { checks: [{ id: 'AC-LOGIN-01', vp: 'phone-390', words: 'log in through the form', outcome: 'fail' }] } }).filter((f) => f.job !== 'games-phone'), sha: SHA, mode: 'test' });
  const md = summaryMarkdown(v);
  assert.match(md, /Release gate: blocked/);
  assert.match(md, /\*\*AC-LOGIN-01\*\* \(phone-390\): log in through the form/);
  assert.match(md, /\*\*Every game, phone\*\*: did not report/);
  assert.match(md, /Flaky/);
  assert.match(md, /nothing is promoted/);
  assert.match(v.description, /^blocked: AC-LOGIN-01, job games-phone did not finish$/);
  assert.ok(verdict({ files: files({ 'login-profile': { checks: Array.from({ length: 60 }, (_, i) => ({ id: `AC-${i}`, outcome: 'fail' })) } }), sha: SHA }).description.length <= 140);
});

test('the selection is data: another list of jobs gives its own matrix and its own verdict', () => {
  const jobs = [{ ...GATE_JOBS[0], ui: ['AC-LOGIN-01'], logic: [] }];
  assert.deepEqual(matrix(jobs).include.map((j) => j.id), [jobs[0].id]);
  assert.equal(verdict({ files: [file(jobs[0].id)], sha: SHA, jobs }).result, 'pass');
  assert.equal(verdict({ files: [file(jobs[0].id)], sha: SHA }).result, 'fail'); // the full list still wants the others
});

// --- what the owner sees -----------------------------------------------------------------------------------------
const blocked = (n) => verdict({ files: files({ 'login-profile': { checks: Array.from({ length: n }, (_, i) => ({ id: `AC-${i}`, vp: '', words: `thing ${i} works`, outcome: 'fail' })) } }), sha: SHA });

test('inboxItem: none for a pass; one per commit, whatever failed (the board dedupes on division + title)', () => {
  assert.equal(inboxItem(verdict({ files: files(), sha: SHA })), null);
  const a = inboxItem(blocked(1), 'https://run/1'), b = inboxItem(blocked(9), 'https://run/2');
  assert.equal(a.title, 'Release blocked: checks failed on aaaaaaa');
  assert.equal(a.title, b.title);
  assert.equal(a.key, `release-gate:${SHA}`);
  assert.deepEqual([a.kind, a.division, a.look], ['failed', 'testers', 'https://run/1']);
  assert.match(a.why, /^Nothing went live\. thing 0 works \(AC-0\)\.$/);
  assert.match(b.why, /; and 5 more\.$/);
  assert.ok(inboxItem(noVerdict(SHA)).why.length <= 600);
});

test('recordOf: ok, failed, skipped with the reason and who', () => {
  assert.equal(recordOf(verdict({ files: files(), sha: SHA })).status, 'ok');
  const f = recordOf(blocked(2));
  assert.equal(f.status, 'failed');
  assert.match(f.summary, /blocked aaaaaaa: 2 checks failed\. Nothing went live\./);
  assert.equal(f.items.length, 2);
  const s = recordOf(null, { sha: SHA, actor: 'owner', reason: 'relay  is\ndown' });
  assert.deepEqual([s.status, s.summary], ['skipped', 'owner released aaaaaaa without the release gate. Reason: relay is down']);
});

test('a test run never writes to the board', () => {
  assert.equal(mayWrite({ mode: 'release', ref: 'refs/heads/dev' }), true);
  assert.equal(mayWrite({ mode: 'test', ref: 'refs/heads/dev' }), false);
  assert.equal(mayWrite({ mode: 'release', ref: 'refs/heads/ci-test/release-gate-x' }), false);
  assert.equal(mayWrite({ mode: 'release', ref: 'refs/heads/dev', dryRun: true }), false);
  assert.equal(reportPlan({ sha: SHA, skipped: true, actor: 'o', reason: 'because' }, null, 'refs/heads/ci-test/release-gate-x').write, false);
  const p = reportPlan({ sha: SHA, 'run-url': 'https://run/1' }, blocked(1), 'refs/heads/dev');
  assert.deepEqual([p.write, p.item.look, p.record.url], [true, 'https://run/1', 'https://run/1']);
});

// --- the CLI -----------------------------------------------------------------------------------------------------
const cli = (args, env = {}) => spawnSync(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', ...env } });

test('a skip goes through only with its record on the board, read back', () => {
  const summary = 'owner released aaaaaaa without the release gate. Reason: the relay is down';
  const rec = { id: 'testers-1', name: 'release-gate', summary };
  const board = (r) => () => ({ 'runs/testers/testers-1.json': JSON.stringify(r) });
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1","needsOwner":0}' }, summary, board(rec)), true);
  assert.equal(recordIsThere({ ok: true, out: '' }, summary, board(rec)), false); // notify warned and exited 0
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-2"}' }, summary, board(rec)), false);
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1"}' }, summary, board({ ...rec, summary: 'another run' })), false);
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1"}' }, summary, () => { throw new Error('no network'); }), false);
  // the real command on a plain directory as the board (BOARD_DIR: no git, no network, never the real board)
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-gate-')), file = path.join(dir, 'not-a-directory');
  writeFileSync(file, '');
  const skip = (env, ...more) => cli(['report', '--skipped', '--sha', SHA, '--actor', 'owner', '--reason', 'the relay is down', '--run-url', 'https://run/1', ...more], { GITHUB_REF: 'refs/heads/dev', TEAM_STATE_TOKEN: '', ...env });
  const ok = skip({ BOARD_DIR: path.join(dir, 'board') });
  assert.equal(ok.status, 0, ok.stderr);
  const runs = readdirSync(path.join(dir, 'board', 'runs', 'testers')).filter((n) => n.startsWith('testers-'));
  assert.equal(runs.length, 1);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'board', 'runs', 'testers', runs[0]), 'utf8')).summary, summary);
  const lost = skip({ BOARD_DIR: file });
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /not on the board: no release without it/);
  // a ref that may not write cannot skip either; --dry-run only prints
  const test = skip({ BOARD_DIR: path.join(dir, 'none'), GITHUB_REF: 'refs/heads/ci-test/release-gate-x' });
  assert.equal(test.status, 1);
  assert.equal(skip({ BOARD_DIR: path.join(dir, 'none') }, '--dry-run').status, 0);
  assert.ok(!existsSync(path.join(dir, 'none')));
  // the ordinary report stays best effort: the commit status is what blocks
  assert.equal(cli(['report', '--verdict', path.join(dir, 'nope.json'), '--sha', SHA, '--run-url', 'https://run/1'], { GITHUB_REF: 'refs/heads/dev', TEAM_STATE_TOKEN: '', BOARD_DIR: file }).status, 0);
});

test('parseArgs refuses what it does not know', () => {
  for (const a of [[], ['job'], ['job', 'nope'], ['job', 'games-phone', '--skip-slow'], ['job', 'games-phone', '--ports', 'x'], ['verdict', '--dir', 'x', '--sha', 'abc'], ['verdict', '--sha', SHA], ['verdict', '--dir', 'x', '--sha', SHA, '--mode', 'soft'], ['report', '--sha', SHA], ['report', '--sha', SHA, '--skipped', '--actor', 'o']]) assert.throws(() => parseArgs(a), undefined, a.join(' '));
  assert.equal(parseArgs(['job', 'games-phone']).ports, GATE_PORTS);
});

test('verdict and report --dry-run through the CLI: outputs for the workflow, a missing verdict is a blocked release', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-gate-'));
  for (const f of files()) writeFileSync(path.join(dir, `gate-${f.job}.json`), JSON.stringify(f));
  const out = path.join(dir, 'out.txt');
  assert.equal(cli(['verdict', '--dir', dir, '--sha', SHA, '--jobs-result', 'success'], { GITHUB_OUTPUT: out }).status, 0);
  assert.equal(readFileSync(out, 'utf8'), `result=pass\ndescription=${GATE_JOBS.length} checks passed\n`);
  writeFileSync(path.join(dir, 'gate-games-phone.json'), '{ half a fi');
  const r = cli(['verdict', '--dir', dir, '--sha', SHA]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^result=fail$/m);
  const dry = cli(['report', '--verdict', path.join(dir, 'nope.json'), '--sha', SHA, '--run-url', 'https://run/1', '--dry-run']);
  const j = JSON.parse(dry.stdout.slice(dry.stdout.indexOf('{\n')));
  assert.deepEqual([j.dryRun, j.record.status, j.item.kind], [true, 'failed', 'failed']);
});
