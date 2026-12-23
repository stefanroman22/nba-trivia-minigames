// node --test scripts/seo/run.test.mjs — the weekly orchestrator: parseArgs, runWeekly's step order with a fake for every
// dep (no network, no git, no claude), the Search Console owner action, the lease, the agent's failure and env, the
// owner-actions commit and its inbox item, the technical line and the run record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyLedger } from './lib/ledger.mjs';
import { fingerprintOf, validateFindings } from './lib/findings.mjs';
import { QUERY_DAYS } from './lib/onpage-checks.mjs';
import { auditRecord, seoLine, seoRecord } from './lib/run-line.mjs';
import { RESEARCH_REL, SECRET_ENV, agentPrompt, commitOwnerActions, itemWritten, mustTell, onpageStep, ownerActionsItem, ownerAsks, parseArgs, researchGuard, runWeekly, searchConsoleStep } from './run.mjs';

const SITE = 'https://swishquest.com';
const NOW = Date.parse('2026-10-26T05:00:00Z');
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'seo-run-'));
const ENV = {
  PATH: '/usr/bin', CLAUDE_CODE_OAUTH_TOKEN: 'keep-me',
  GOOGLE_SEO_CLIENT_ID: 'cid', GOOGLE_SEO_CLIENT_SECRET: 'csecret', GOOGLE_SEO_REFRESH_TOKEN: 'rtoken',
  TEAM_STATE_TOKEN: 'ttoken', CHECKS_STATE_TOKEN: 'ctoken',
};
const CONFIG = { site: SITE, property: 'sc-domain:swishquest.com', expectedNoindex: ['/admin'], inspectBudget: 200 };

/** An AuditResult: the home page and /wordle clean, /trivia failing IX-03, /admin the expected-noindex page. */
const auditResult = (runId) => ({
  runId, site: SITE, only: null, gaps: [], siteFailures: [], regressions: null,
  urls: {
    [`${SITE}/`]: { status: 200, failures: [] },
    [`${SITE}/wordle`]: { status: 200, failures: [] },
    [`${SITE}/trivia`]: { status: 200, failures: [{ id: 'IX-03', url: `${SITE}/trivia`, evidence: 'no title' }] },
    [`${SITE}/admin`]: { status: 200, failures: [] },
  },
  counts: { urls: 4, pass: 3, fail: 1 },
});

/**
 * An OnpageResult (onpage.json): OP-02 on the home page, OP-02 and OP-05 on /wordle, OP-07 on /nba_grid → 2 failing
 * checks that can be a card (OP-07 never is, so it does not count).
 */
const onpageResult = (runId) => ({
  runId, site: SITE, gaps: [],
  urls: {
    [`${SITE}/`]: { status: 200, path: '/', kind: 'home', failures: [{ id: 'OP-02', url: `${SITE}/`, evidence: 'title 12 characters' }] },
    [`${SITE}/wordle`]: { status: 200, path: '/wordle', kind: 'game', failures: [
      { id: 'OP-02', url: `${SITE}/wordle`, evidence: 'no brand suffix' }, { id: 'OP-05', url: `${SITE}/wordle`, evidence: '10 unique words' }] },
    [`${SITE}/nba_grid`]: { status: 200, path: '/nba_grid', kind: 'game', failures: [{ id: 'OP-07', url: `${SITE}/nba_grid`, evidence: 'underscore in the path' }] },
  },
  counts: { urls: 3, pass: 0, fail: 3 },
});

/** Every dep faked; `calls` records the step order. `over` replaces deps (ledgerStore fields merge). */
function fakes(over = {}) {
  const calls = [];
  const lines = [];
  const seen = {};
  const rec = (name, fn = () => undefined) => async (arg, ...rest) => { calls.push(name); seen[name] = arg; return fn(arg, ...rest); };
  const ownerFile = path.join(tmp(), 'owner-actions.md');
  const researchFile = path.join(tmp(), 'research.md');
  const deps = {
    now: () => NOW,
    log: (m) => lines.push(m),
    env: { ...ENV },
    config: CONFIG,
    credentials: () => ({ clientId: 'a', clientSecret: 'b', refreshToken: 'c' }),
    ownerActionsFile: ownerFile,
    researchFile,
    resetResearch: rec('resetResearch'),
    ownerActionsChanged: () => false,
    commitOwnerActions: rec('commitOwnerActions', () => ({ status: 'pushed' })),
    audit: rec('audit', ({ runId }) => auditResult(runId)),
    onpage: rec('onpage', ({ runId, runDir }) => {
      writeFileSync(path.join(runDir, 'onpage-summary.md'), `# seo-onpage: run ${runId} · site ${SITE} · 2 urls · 2 failing checks\n\n## FAIL OP-05 content\n- ${SITE}/wordle: 10 unique words\n`);
      return onpageResult(runId);
    }),
    gsc: rec('gsc', ({ urls }) => ({
      inspections: Object.fromEntries(urls.map((u) => [u, u.endsWith('/trivia')
        ? { verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }
        : { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }])),
    })),
    runAgent: rec('agent', ({ runDir }) => {
      const id = path.basename(runDir);
      writeFileSync(path.join(runDir, 'findings.json'), JSON.stringify({ runId: id, findings: [{
        id: `SEO-${id}-001`, check: 'IX-03', severity: 'major', urls: [`${SITE}/trivia`], current: 'no title', expected: 'a title',
        files: ['src/app/trivia/page.tsx'], howToFix: 'add metadata', acceptance: { audit: 'IX-03 passes', qa: [] },
        fingerprint: `IX-03|${SITE}/trivia`, decision: 'card' }] }));
      writeFileSync(path.join(runDir, 'REPORT.md'), '# Report\n\n## Summary\n\nok\n\n## Research\n\n- none\n');
      return { status: 'done', code: 0 };
    }),
    boardPush: rec('board', () => ({ results: [{ action: 'card', id: 'x', cardId: 't-20261026-c1', title: '[seo] IX-03 title on 1 page(s)' }, { action: 'skip', id: 'y', cardId: 't-20261020-c2', why: 'open' }] })),
    ownerItem: rec('ownerItem', () => ({ ok: true })),
    indexnow: rec('indexnow', () => ({ code: 0, record: { at: '2026-10-26T05:01:00.000Z', status: 202, count: 1, urls: [`${SITE}/trivia`], dryRun: false } })),
    record: rec('record', () => ({ ok: true })),
    ...over,
    ledgerStore: {
      acquire: rec('lease', () => 'free'),
      pull: rec('pull', () => emptyLedger()),
      push: rec('push', () => ({ pushed: true })),
      release: rec('release'),
      ...over.ledgerStore,
    },
  };
  return { deps, calls, lines, seen };
}

const opts = (argv = []) => ({ ...parseArgs(argv), home: tmp() });
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));

test('parseArgs: defaults, --gsc off and the bad values', () => {
  const o = parseArgs([]);
  assert.equal(o.dryRun, false);
  assert.equal(o.site, null);
  assert.equal(o.gsc, true);
  assert.equal(o.board, 'live');
  assert.equal(o.record, true);
  assert.equal(o.agents, true);
  assert.equal(o.agentModel, 'fable');
  assert.equal(o.agentTimeoutSec, 1800);
  assert.equal(o.state, true);
  assert.equal(o.home, null);
  assert.equal(o.stateBranch, process.env.CHECKS_STATE_BRANCH || 'checks-state');
  assert.ok(o.holder);
  assert.equal(parseArgs(['--gsc', 'off']).gsc, false);
  const all = parseArgs(['--dry-run', '--site', 'http://localhost:5173/', '--board', 'dry', '--record', 'off', '--agents', 'off',
    '--agent-model', 'sonnet', '--agent-timeout-sec', '600', '--holder', 'me', '--state-branch', 'seo-test', '--no-state', '--home', 'h']);
  assert.equal(all.dryRun, true);
  assert.equal(all.site, 'http://localhost:5173');
  assert.equal(all.board, 'dry');
  assert.equal(all.record, false);
  assert.equal(all.agents, false);
  assert.equal(all.agentModel, 'sonnet');
  assert.equal(all.agentTimeoutSec, 600);
  assert.equal(all.holder, 'me');
  assert.equal(all.stateBranch, 'seo-test');
  assert.equal(all.state, false);
  assert.equal(all.home, path.resolve('h'));
  for (const bad of [['--gsc', 'maybe'], ['--board', 'live2'], ['--notion', 'live'], ['--slack', 'on'], ['--record', 'maybe'], ['--agent-timeout-sec', '5'], ['--state-branch', 'dev'], ['--site', 'ftp://x'],
    ['--agent-model', 'fable && calc'], ['--wat'], ['--holder']]) {
    assert.throws(() => parseArgs(bad), Error, bad.join(' '));
  }
});

test('runWeekly runs the steps in order, merges the ledger and appends the history', async () => {
  const { deps, calls, seen } = fakes();
  const o = opts();
  const r = await runWeekly(o, deps);
  assert.equal(r.code, 0);
  assert.deepEqual(calls, ['lease', 'pull', 'audit', 'gsc', 'agent', 'board', 'indexnow', 'push', 'record', 'release']);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  assert.ok(existsSync(path.join(runDir, 'ledger-previous.json')));
  assert.match(readFileSync(path.join(runDir, 'ledger-summary.md'), 'utf8'), /# Ledger summary/);
  assert.equal(seen.audit.baseline, null, 'an empty ledger is no baseline');
  assert.deepEqual(seen.gsc.urls.sort(), [`${SITE}/`, `${SITE}/admin`, `${SITE}/trivia`, `${SITE}/wordle`]);
  const ledger = seen.push;
  assert.equal(ledger.urls[`${SITE}/trivia`].gsc.verdict, 'NEUTRAL');
  assert.deepEqual(ledger.urls[`${SITE}/trivia`].audit.fail, ['IX-03']);
  assert.equal(ledger.urls[`${SITE}/trivia`].decision.kind, 'card');
  assert.deepEqual(ledger.urls[`${SITE}/trivia`].indexnow, { lastPingAt: '2026-10-26T05:01:00.000Z', status: 202 });
  assert.equal(ledger.dataAsOf.indexnow, '2026-10-26T05:01:00.000Z');
  assert.equal(ledger.history.length, 1);
  assert.deepEqual(ledger.history[0], { runId: r.state.runId, at: new Date(NOW).toISOString(), status: 'ok', indexed: 2, notIndexed: 1, failedChecks: 1, cards: 1 });
  assert.equal(r.line, `seo: run ${r.state.runId} · 4 urls · indexed 2 · not indexed 1 · audit fails 1 · cards 1 new/1 seen · owner actions 0 · ideas 0 · 0 s`);
  assert.equal(seen.record.status, 'ok');
  assert.equal(seen.record.summary, 'The weekly SEO check looked at 4 pages (2 indexed by Google, 1 not) and found 1 problem and filed 1 new ticket for the pipeline.');
  assert.deepEqual(seen.record.record.items, [{ title: '[seo] IX-03 title on 1 page(s)', result: 'filed', ref: 't-20261026-c1' }]);
  assert.equal(seen.record.record.startedAt, new Date(NOW).toISOString());
  assert.deepEqual(seen.record.record.counts, { pages: 4, indexed: 2, notIndexed: 1, problems: 1, filed: 1, ownerActions: 0, ideas: 0 });
});

test('runWeekly hands the previous ledger to the audit as its baseline and caps the history at 52', async () => {
  const prev = emptyLedger();
  prev.urls[`${SITE}/wordle`] = { audit: { runId: 'old', pass: [], fail: ['IX-05'] } };
  prev.history = Array.from({ length: 52 }, (_, i) => ({ runId: `r${i}`, at: '2026-01-01T00:00:00.000Z', status: 'ok' }));
  const { deps, seen } = fakes({ ledgerStore: { pull: async () => structuredClone(prev) } });
  const r = await runWeekly(opts(), deps);
  assert.deepEqual(seen.audit.baseline, { [`${SITE}/wordle`]: ['IX-05'] });
  assert.equal(seen.push.history.length, 52);
  assert.equal(seen.push.history.at(-1).runId, r.state.runId);
  assert.equal(seen.push.history[0].runId, 'r1');
});

test('--gsc off without credentials: no gsc step, the Search Console owner action lands in findings.json', async () => {
  const { deps, calls } = fakes({ credentials: () => null });
  const o = opts(['--gsc', 'off', '--agents', 'off']);
  const r = await runWeekly(o, deps);
  assert.equal(r.code, 0);
  assert.ok(!calls.includes('gsc'));
  assert.ok(!calls.includes('agent'));
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  const doc = read(path.join(runDir, 'findings.json'));
  assert.deepEqual(validateFindings(doc), []);
  assert.equal(doc.findings.length, 1);
  const f = doc.findings[0];
  assert.equal(f.check, 'GSC');
  assert.equal(f.decision, 'owner');
  assert.deepEqual(f.owner, { action: 'Set up Search Console access', clickPath: 'docs/seo/README.md → Owner setup' });
  assert.deepEqual(f.urls, [`${SITE}/`]);
  assert.ok(calls.includes('board'), 'findings.json exists, so the push runs');
  assert.match(r.line, /owner actions 1/);
  assert.match(r.line, / · judgement needed$/);
});

test('no credentials with the agent on: the owner action is appended to the agent\'s findings with the next id', async () => {
  const { deps } = fakes({ credentials: () => null });
  const o = opts();
  const r = await runWeekly(o, deps);
  const doc = read(path.join(o.home, 'seo', 'runs', r.state.runId, 'findings.json'));
  assert.deepEqual(validateFindings(doc), []);
  assert.deepEqual(doc.findings.map((f) => f.id), [`SEO-${r.state.runId}-001`, `SEO-${r.state.runId}-002`]);
  assert.equal(doc.findings[1].check, 'GSC');
});

test('--gsc off with credentials: no gsc step and no owner action', async () => {
  const { deps, calls } = fakes();
  const o = opts(['--gsc', 'off', '--agents', 'off']);
  const r = await runWeekly(o, deps);
  assert.ok(!calls.includes('gsc'));
  assert.ok(!existsSync(path.join(o.home, 'seo', 'runs', r.state.runId, 'findings.json')));
  assert.ok(!calls.includes('board'), 'no findings.json, no push');
});

test('the lease is busy: exit 0 and no step runs', async () => {
  const { deps, calls } = fakes({ ledgerStore: { acquire: async () => { calls.push('lease'); return 'busy'; } } });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.code, 0);
  assert.equal(r.skipped, true);
  assert.deepEqual(calls, ['lease']);
  assert.equal(r.line, null);
});

test('the agent throws: the run goes on, REPORT.md is the placeholder and the line says judgement needed', async () => {
  const { deps, calls } = fakes({ runAgent: async () => { calls.push('agent'); throw new Error('claude crashed'); } });
  const o = opts();
  const r = await runWeekly(o, deps);
  assert.equal(r.code, 0);
  assert.deepEqual(calls, ['lease', 'pull', 'audit', 'gsc', 'agent', 'indexnow', 'push', 'record', 'release']);
  assert.match(r.line, / · judgement needed$/);
  const report = readFileSync(path.join(o.home, 'seo', 'runs', r.state.runId, 'REPORT.md'), 'utf8');
  assert.match(report, /## Summary\n+judgement needed/);
});

test('the agent gets the binding prompt, the model, the watchdog and an env without any secret', async () => {
  const { deps, seen } = fakes();
  const o = opts(['--agent-model', 'opus', '--agent-timeout-sec', '900']);
  const r = await runWeekly(o, deps);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  const a = seen.agent;
  assert.equal(a.prompt, `Load the seo skill, then the seo-indexing skill, then the seo-research skill. Run dir: ${runDir}. Site: ${SITE}. Write ${runDir}/findings.json, docs/seo/owner-actions.md and docs/seo/research.md per the skills. Return ≤ 10 lines.`);
  assert.equal(a.prompt, agentPrompt(runDir, SITE));
  assert.equal(a.model, 'opus');
  assert.equal(a.timeoutSec, 900);
  for (const k of ['GOOGLE_SEO_CLIENT_ID', 'GOOGLE_SEO_CLIENT_SECRET', 'GOOGLE_SEO_REFRESH_TOKEN', 'TEAM_STATE_TOKEN', 'CHECKS_STATE_TOKEN']) {
    assert.ok(SECRET_ENV.includes(k), k);
    assert.ok(!(k in a.env), `${k} reached the agent`);
  }
  assert.equal(a.env.CLAUDE_CODE_OAUTH_TOKEN, 'keep-me');
  assert.equal(a.env.PATH, '/usr/bin');
});

test('commitOwnerActions: only when the file changed and not on --dry-run; a rejection does not fail the run', async () => {
  let f = fakes({ ownerActionsChanged: () => true });
  writeFileSync(f.deps.ownerActionsFile, '- [ ] something\n');
  let r = await runWeekly(opts(), f.deps);
  assert.ok(f.calls.includes('commitOwnerActions'));
  assert.deepEqual(f.seen.commitOwnerActions, { runId: r.state.runId, rels: ['docs/seo/owner-actions.md'] });
  assert.equal(f.calls.indexOf('commitOwnerActions'), f.calls.indexOf('agent') + 1);
  assert.deepEqual(f.seen.ownerItem, { runId: r.state.runId, pushed: true }, 'the changed to-do list reaches the owner\'s inbox');

  f = fakes({ ownerActionsChanged: () => false });
  await runWeekly(opts(), f.deps);
  assert.ok(!f.calls.includes('commitOwnerActions'));
  assert.ok(!f.calls.includes('ownerItem'), 'unchanged: no inbox item');

  f = fakes({ ownerActionsChanged: () => true });
  await runWeekly(opts(['--board', 'dry']), f.deps);
  assert.ok(f.calls.includes('commitOwnerActions') && !f.calls.includes('ownerItem'), '--board dry: no inbox item');

  f = fakes({ ownerActionsChanged: () => true });
  r = await runWeekly(opts(['--dry-run']), f.deps);
  assert.ok(!f.calls.includes('commitOwnerActions'));
  assert.ok(!f.calls.includes('push'), 'a dry run pushes nothing');
  assert.ok(!f.calls.includes('record') && !f.calls.includes('ownerItem'), 'a dry run writes no record and no inbox item');
  assert.ok(f.lines.includes(r.line));
  assert.match(f.lines.at(-1), /^dry: run record ok: The weekly SEO check looked at/);

  for (const reject of [async () => { f.calls.push('commitOwnerActions'); return { status: 'rejected' }; },
    async () => { f.calls.push('commitOwnerActions'); throw new Error('push rejected'); }]) {
    f = fakes({ ownerActionsChanged: () => true, commitOwnerActions: reject });
    writeFileSync(f.deps.ownerActionsFile, '- [ ] something\n');
    const o = opts();
    r = await runWeekly(o, f.deps);
    assert.equal(r.code, 0);
    assert.ok(f.lines.includes('owner actions: push rejected, file left in the run artifact'), f.lines.join('\n'));
    assert.ok(existsSync(path.join(o.home, 'seo', 'runs', r.state.runId, 'owner-actions.md')));
    assert.ok(f.calls.includes('push'));
    assert.deepEqual(f.seen.ownerItem, { runId: r.state.runId, pushed: false });
  }
});

/** owner-actions.md in the template's layout: `pages` under one Request indexing item, `other` action labels. */
const todo = (runId, pages, other = []) => [
  '# SEO owner actions', '', `Run \`${runId}\` · site ${SITE}.`, '', '## Do now', '',
  ...(pages.length ? [`- [ ] **OA-${runId}-1 Request indexing.** Open each link, press REQUEST INDEXING, then run the command.`,
    ...pages.map((p) => `      - [\`${p}\`](https://search.google.com/search-console/inspect?resource_id=sc-domain%3Aswishquest.com&id=x): NEUTRAL · unknown. \`node scripts/seo/ledger.mjs requested ${SITE}${p}\``)] : []),
  ...other.map((l, i) => `- [ ] **OA-${runId}-${i + 2} ${l}.** Somewhere. Reason: one.`),
  ...(pages.length || other.length ? [] : ['- none']), '', '## Optional (once)', '', '**OA-x Bing Webmaster Tools** (only here).', ''].join('\n');

/** The findings.json behind todo(): one GSC finding per page, one per other action. */
const ownerDoc = (runId, pages, other = []) => ({ runId, findings: [
  ...pages.map((p) => ({ urls: [`${SITE}${p}`], owner: { action: 'Request indexing', clickPath: 'the link' } })),
  ...other.map((action) => ({ urls: [`${SITE}/`], owner: { action, clickPath: 'somewhere' } })),
].map((f, i) => {
  const x = { id: `SEO-${runId}-${String(i + 1).padStart(3, '0')}`, check: 'GSC', severity: 'major', current: 'now', expected: 'then', decision: 'owner', ...f };
  return { ...x, fingerprint: fingerprintOf(x) };
}) });

test('mustTell: a page or action he was not told about; never a new run id, a removed page or the optional section', () => {
  const told = ownerAsks(ownerDoc('r1', ['/wordle', '/trivia'], ['Decide: a paid tool']));
  assert.equal(told.length, 3);
  const tell = (pages, other = []) => mustTell(ownerAsks(ownerDoc('r2', pages, other)), told, todo('r2', pages, other));
  assert.equal(tell(['/trivia', '/wordle'], ['Decide: a paid tool']), false);
  assert.equal(tell(['/wordle']), false);
  assert.equal(tell([]), false);
  assert.equal(tell(['/wordle', '/bingo']), true);
  assert.equal(tell(['/wordle'], ['Set up Search Console access']), true);
  assert.equal(mustTell(ownerAsks(ownerDoc('r2', ['/wordle'])), null, todo('r2', ['/wordle'])), true, 'not known what he was told');
});

test('mustTell: whatever cannot be read is told, not taken for "nothing new"', () => {
  const asks = ownerAsks(ownerDoc('r1', ['/wordle']));
  const list = todo('r2', ['/wordle']);
  assert.equal(mustTell(asks, asks, list), false);
  assert.equal(ownerAsks(null), null);
  assert.equal(ownerAsks({ runId: 'r2', findings: [{ decision: 'owner' }] }), null, 'invalid findings');
  assert.equal(mustTell(null, asks, list), true, 'no usable findings.json');
  assert.equal(mustTell(asks, asks, null), true, 'no file');
  // an item the findings do not explain, however it is written
  for (const extra of ['- [ ] Renew the Google token', '* [ ] __Renew__ the token', '**OA-r2-2 Set up Search Console access.** Text.']) {
    assert.equal(mustTell(asks, asks, list.replace('## Optional', `${extra}\n\n## Optional`)), true, extra);
  }
});

test('itemWritten: only the item id notify.mjs prints proves the write (it exits 0 on a failure too)', () => {
  assert.equal(itemWritten({ ok: true, out: '{"id":"i-20261223-x","kind":"question","state":"open"}' }), true);
  assert.equal(itemWritten({ ok: true, out: '' }), false);
  assert.equal(itemWritten({ ok: false, error: 'x' }), false);
});

test('the inbox item: once per ask, again after a failed write, a --board dry run or unreadable findings', async () => {
  let ledger = emptyLedger();
  const run = async (pages, { argv = [], over = {}, doc = null } = {}) => {
    const f = fakes({ ownerActionsChanged: () => [OWNER_REL], ledgerStore: { pull: () => ledger, push: (l) => { ledger = l; return { pushed: true }; } }, ...over });
    const agent = f.deps.runAgent;
    f.deps.runAgent = async (a) => {
      const r = await agent(a);
      const id = path.basename(a.runDir);
      writeFileSync(path.join(a.runDir, 'findings.json'), doc ?? JSON.stringify(ownerDoc(id, pages)));
      writeFileSync(f.deps.ownerActionsFile, todo(id, pages));
      return r;
    };
    await runWeekly(opts(argv), f.deps);
    assert.equal(f.calls.filter((c) => c === 'commitOwnerActions').length, 1);
    return { items: f.calls.filter((c) => c === 'ownerItem').length, lines: f.lines };
  };
  const failing = { ownerItem: async () => ({ ok: false }) };
  assert.equal((await run(['/wordle'], { argv: ['--board', 'dry'] })).items, 0);
  const failed = await run(['/wordle'], { over: failing });
  assert.ok(failed.lines.some((l) => l.includes('the next run asks again')), failed.lines.join('\n'));
  assert.equal((await run(['/wordle'])).items, 1, 'the dry run and the failed write told him nothing');
  const same = await run(['/wordle']);
  assert.equal(same.items, 0);
  assert.ok(same.lines.includes('owner actions: nothing new on the list, no inbox item'));
  assert.equal((await run(['/wordle', '/bingo'])).items, 1);
  assert.equal((await run(['/wordle'], { doc: '{ not json' })).items, 1, 'unreadable findings');
  assert.equal((await run(['/wordle', '/bingo'])).items, 0, 'what he was told survives a run that could not tell');
});

test('dead Google credentials: "Set up Search Console access" reaches him although the list has no line for it', async () => {
  const f = fakes({ ownerActionsChanged: () => [OWNER_REL], credentials: () => null });
  writeFileSync(f.deps.ownerActionsFile, todo('r2', []));
  await runWeekly(opts(), f.deps);
  assert.ok(f.calls.includes('ownerItem'));
});

test('ownerActionsItem: one question for the owner, linking the file on dev when it was pushed', () => {
  const pushed = ownerActionsItem({ runId: 'r1', pushed: true });
  assert.deepEqual([pushed.kind, pushed.division, pushed.ticket], ['question', 'seo', null]);
  assert.match(pushed.look, /\/blob\/dev\/docs\/seo\/owner-actions\.md$/);
  assert.match(pushed.why, /^The weekly SEO run r1 changed docs\/seo\/owner-actions\.md/);
  const kept = ownerActionsItem({ runId: 'r1', pushed: false });
  assert.equal(kept.look, null);
  assert.match(kept.why, /run's artifact/);
});

test('seoRecord / auditRecord: one plain sentence, counts only; partial or failed when a step did not do its job', () => {
  const s = { runId: 'r', urls: 17, indexed: 14, notIndexed: 1, auditFails: 0, cards: { new: 0, seen: 2 }, ownerActions: 0, failures: [] };
  assert.deepEqual(seoRecord(s), { status: 'ok', summary: 'The weekly SEO check looked at 17 pages (14 indexed by Google, 1 not) and found no problem.',
    counts: { pages: 17, indexed: 14, notIndexed: 1, problems: 0, filed: 0, ownerActions: 0, ideas: 0 } });
  const busy = seoRecord({ ...s, auditFails: 2, onpageFails: 1, cards: { new: 2, seen: 0 }, ownerActions: 1 });
  assert.equal(busy.summary, 'The weekly SEO check looked at 17 pages (14 indexed by Google, 1 not) and found 3 problems, filed 2 new tickets for the pipeline and 1 thing needs you (docs/seo/owner-actions.md).');
  const noJudge = seoRecord({ ...s, indexed: 0, notIndexed: 0, judgementNeeded: true, failures: ['gsc: 403'] });
  assert.equal(noJudge.status, 'partial');
  assert.equal(noJudge.summary, 'The weekly SEO check looked at 17 pages and found no problem; the judgement step did not run, so nothing new was filed; the Search Console check failed.');
  const down = seoRecord({ ...s, urls: 0, indexed: 0, notIndexed: 0, failures: ['audit: every page request failed (ECONNREFUSED)'] });
  assert.equal(down.status, 'failed');
  assert.equal(down.summary, 'The weekly SEO check did not finish (the site check failed); next Monday\'s run tries again.');
  assert.ok(!/ECONNREFUSED/.test(down.summary));
  assert.deepEqual(auditRecord(), { status: 'ok', summary: 'The SEO check after the production deploy found nothing that broke.' });
  assert.equal(auditRecord({ regressions: ['IX-04', 'IX-05'], filed: 1 }).summary, 'The SEO check after the production deploy found 2 checks that broke (IX-04, IX-05) and filed 1 ticket for the pipeline.');
  assert.equal(auditRecord({ error: 'x' }).status, 'failed');
});

/** A fake git for commitOwnerActions: HEAD `head`, FETCH_HEAD bbb; the checkout resets `file` to HEAD's content. */
function fakeGit(file, { head = 'aaa', ffOk = true } = {}) {
  const calls = [];
  const seen = {};
  const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
  const git = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'rev-parse') return ok(`${args[1] === 'HEAD' ? head : 'bbb'}\n`);
    if (args[0] === 'checkout') { writeFileSync(file, 'old\n'); return ok(); }
    if (args[0] === 'merge') {
      seen.fileAtMerge = readFileSync(file, 'utf8');
      if (!ffOk) return { status: 128, stdout: '', stderr: 'fatal: Not possible to fast-forward, aborting.' };
      head = 'bbb';
      return ok();
    }
    if (args[0] === 'merge-base') return { status: head === 'bbb' ? 0 : 1, stdout: '', stderr: '' };
    return ok();
  };
  return { git, calls, seen };
}

test('commitOwnerActions: dev moved during the run → fast-forward with the file kept, then commit and a plain push to dev', () => {
  const file = path.join(tmp(), 'owner-actions.md');
  writeFileSync(file, 'new\n');
  const { git, calls, seen } = fakeGit(file);
  const r = commitOwnerActions({ runId: 'r1', toLog: () => {}, git, file });
  assert.deepEqual(r, { status: 'pushed' });
  assert.deepEqual(calls, [
    'fetch --quiet origin dev', 'rev-parse HEAD', 'rev-parse FETCH_HEAD', 'checkout --quiet HEAD -- docs/seo/owner-actions.md',
    'merge --ff-only --quiet FETCH_HEAD', 'merge-base --is-ancestor HEAD FETCH_HEAD', 'add -- docs/seo/owner-actions.md',
    'commit --quiet -m seo: owner actions r1 -- docs/seo/owner-actions.md', 'push --porcelain origin HEAD:dev',
  ]);
  assert.equal(seen.fileAtMerge, 'old\n', 'the tree is clean for the fast-forward');
  assert.equal(readFileSync(file, 'utf8'), 'new\n', 'the run\'s content survives it');
  assert.ok(!calls.some((c) => /force|stash/.test(c)));

  // HEAD already at origin/dev: no merge, straight to the commit.
  const same = fakeGit(file, { head: 'bbb' });
  assert.deepEqual(commitOwnerActions({ runId: 'r1', toLog: () => {}, git: same.git, file }), { status: 'pushed' });
  assert.ok(!same.calls.some((c) => c.startsWith('merge ') || c.startsWith('checkout')));
});

test('commitOwnerActions: the fast-forward fails → skipped and logged, nothing committed, the file kept', async () => {
  const file = path.join(tmp(), 'owner-actions.md');
  writeFileSync(file, 'new\n');
  const { git, calls } = fakeGit(file, { ffOk: false });
  const logged = [];
  const r = commitOwnerActions({ runId: 'r1', toLog: (m) => logged.push(m), git, file });
  assert.deepEqual(r, { status: 'skipped', why: 'the fast-forward to origin/dev failed, not committed' });
  assert.deepEqual(logged, ['fatal: Not possible to fast-forward, aborting.']);
  assert.ok(!calls.some((c) => /^(add|commit|push)\b/.test(c)), calls.join('\n'));
  assert.equal(readFileSync(file, 'utf8'), 'new\n');

  // Through the run: one log line, the run goes on.
  const f = fakes({ ownerActionsChanged: () => true, commitOwnerActions: ({ runId }) => commitOwnerActions({ runId, toLog: () => {}, git: fakeGit(file, { ffOk: false }).git, file }) });
  const run = await runWeekly(opts(), f.deps);
  assert.equal(run.code, 0);
  assert.ok(f.lines.includes('owner actions: the fast-forward to origin/dev failed, not committed, file left in the run artifact'), f.lines.join('\n'));

  // HEAD ahead of origin/dev (another branch): the ff is a no-op, HEAD is no ancestor of FETCH_HEAD → skipped.
  const ahead = fakeGit(file, { head: 'ccc' });
  const aheadGit = (args) => (args[0] === 'merge' ? { status: 0, stdout: 'Already up to date.', stderr: '' } : ahead.git(args));
  assert.deepEqual(commitOwnerActions({ runId: 'r1', toLog: () => {}, git: aheadGit, file }),
    { status: 'skipped', why: 'the tooling checkout is not at origin/dev, not committed' });
});

test('a --site of another host than the configured site: the store is not pushed, the run goes on', async () => {
  const { deps, calls, lines } = fakes({ audit: async ({ runId }) => { calls.push('audit'); return { ...auditResult(runId), site: 'http://localhost:5173' }; } });
  const r = await runWeekly(opts(['--site', 'http://localhost:5173']), deps);
  assert.equal(r.code, 0);
  assert.ok(!calls.includes('push'), calls.join(' '));
  assert.ok(calls.includes('record') && calls.includes('release'));
  assert.ok(lines.includes('ledger: not recorded (site localhost:5173 is not the configured swishquest.com)'), lines.join('\n'));
});

test('an audit infra failure: exit 1, the store still gets a failed history entry, the lease is released', async () => {
  const { deps, calls, seen } = fakes({ audit: async () => { calls.push('audit'); throw new Error('every page request failed (ECONNREFUSED)'); } });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.code, 1);
  assert.deepEqual(calls, ['lease', 'pull', 'audit', 'push', 'record', 'release']);
  assert.equal(seen.push.history.at(-1).status, 'failed');
  assert.match(r.line, /failed: audit: every page request failed/);
});

test('the run record write throws: exit 1 and the lease is still released', async () => {
  const { deps, calls } = fakes({ record: async () => { calls.push('record'); throw new Error('notify.mjs crashed'); } });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.code, 1);
  assert.deepEqual(calls.slice(-2), ['record', 'release']);
  assert.deepEqual(r.state.failures, ['record: notify.mjs crashed']);
});

test('searchConsoleStep writes gsc.json and a short summary; no Search Analytics pull without pageQuery', async () => {
  const runDir = tmp();
  let analyticsCalls = 0;
  const client = {
    sitemaps: async () => [{ path: `${SITE}/sitemap.xml`, errors: 0, warnings: 1, isPending: false }],
    inspect: async (u) => (u.endsWith('/x') ? { error: 'budget' } : { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }),
    analytics: async () => { analyticsCalls += 1; return []; },
  };
  const r = await searchConsoleStep({ creds: null, urls: [`${SITE}/`, `${SITE}/x`], runDir, config: CONFIG, client });
  assert.equal(r.error, null);
  assert.equal(analyticsCalls, 0);
  assert.deepEqual(Object.keys(read(path.join(runDir, 'gsc.json'))), [`${SITE}/`, `${SITE}/x`]);
  assert.ok(!existsSync(path.join(runDir, 'gsc-analytics.json')));
  const md = readFileSync(path.join(runDir, 'gsc-summary.md'), 'utf8');
  assert.ok(md.trimEnd().split('\n').length <= 10);
  assert.match(md, /verdict: PASS 1/);
  assert.match(md, /errors: budget 1/);
  assert.ok(!md.includes('analytics'), 'no analytics line');
});

test('seoLine: the technical line (log and step summary)', () => {
  const s = { runId: '20261026-0600-seo', urls: 17, indexed: 14, notIndexed: 1, auditFails: 0, cards: { new: 1, seen: 2 }, ownerActions: 1,
    durationMs: 7 * 60_000 + 10_000, judgementNeeded: false, failures: [] };
  assert.equal(seoLine(s), 'seo: run 20261026-0600-seo · 17 urls · indexed 14 · not indexed 1 · audit fails 0 · cards 1 new/2 seen · owner actions 1 · 7 min');
  assert.equal(seoLine({ ...s, durationMs: 42_000, judgementNeeded: true }),
    'seo: run 20261026-0600-seo · 17 urls · indexed 14 · not indexed 1 · audit fails 0 · cards 1 new/2 seen · owner actions 1 · 42 s · judgement needed');
  assert.equal(seoLine({ ...s, onpageFails: 4 }),
    'seo: run 20261026-0600-seo · 17 urls · indexed 14 · not indexed 1 · audit fails 0 · onpage fails 4 · cards 1 new/2 seen · owner actions 1 · 7 min');
  assert.equal(seoLine({ ...s, onpageFails: 0 }), seoLine(s).replace(' · cards', ' · onpage fails 0 · cards'));
  assert.equal(seoLine({ ...s, onpageFails: null }), seoLine(s), 'no on-page step, no on-page part');
});

// ---- Phase 2 (on-page): opt-in through --areas

const OLD_PROMPT = (runDir, site) => `Load the seo skill, then the seo-indexing skill, then the seo-research skill. Run dir: ${runDir}. Site: ${site}. Write ${runDir}/findings.json, docs/seo/owner-actions.md and docs/seo/research.md per the skills. Return ≤ 10 lines.`;

test('parseArgs --areas: default indexing; indexing,onpage in any order, deduped; onpage alone or an unknown area is an error', () => {
  assert.deepEqual(parseArgs([]).areas, ['indexing']);
  assert.deepEqual(parseArgs(['--areas', 'indexing']).areas, ['indexing']);
  for (const v of ['indexing,onpage', 'onpage,indexing', 'onpage, indexing,onpage', 'indexing,indexing,onpage']) {
    assert.deepEqual(parseArgs(['--areas', v]).areas, ['indexing', 'onpage'], v);
  }
  assert.throws(() => parseArgs(['--areas', 'onpage']), /--areas onpage needs indexing/);
  for (const bad of [['--areas', 'queries'], ['--areas', 'indexing,perf'], ['--areas', ','], ['--areas']]) {
    assert.throws(() => parseArgs(bad), Error, bad.join(' '));
  }
});

test('run.mjs --areas onpage exits 2 with a clear message before any step', () => {
  const runMjs = fileURLToPath(new URL('./run.mjs', import.meta.url));
  const home = tmp();
  const r = spawnSync(process.execPath, [runMjs, '--areas', 'onpage', '--home', home], { encoding: 'utf8', env: { ...process.env, CHECKS_STATE_TOKEN: '' } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^seo-run: --areas onpage needs indexing/m);
  assert.ok(!existsSync(path.join(home, 'seo')), 'nothing written');
});

test('agentPrompt: the default and onpage prompts load seo-research and name docs/seo/research.md', () => {
  const runDir = path.join('C:', 'h', 'seo', 'runs', '20261026-0600-seo');
  assert.equal(agentPrompt(runDir, SITE), OLD_PROMPT(runDir, SITE));
  assert.equal(agentPrompt(runDir, SITE, { onpage: false }), OLD_PROMPT(runDir, SITE));
  assert.equal(agentPrompt(runDir, SITE, { onpage: true }),
    `Load the seo skill, then the seo-indexing skill, then the seo-onpage skill, then the seo-research skill. Run dir: ${runDir}. Site: ${SITE}. Write ${runDir}/findings.json, docs/seo/owner-actions.md and docs/seo/research.md per the skills. Return ≤ 10 lines.`);
  for (const p of [agentPrompt(runDir, SITE), agentPrompt(runDir, SITE, { onpage: true })]) {
    assert.match(p, /seo-research/);
    assert.match(p, /docs\/seo\/research\.md/);
    assert.match(p, /then the seo-research skill\. Run dir:/, 'seo-research is loaded last');
  }
  assert.equal(RESEARCH_REL, 'docs/seo/research.md');
});

test('the default run (no --areas) is phase 1: no on-page step, no page × query pull, the phase 1 prompt (with seo-research) and line', async () => {
  const { deps, calls, seen } = fakes();
  const o = opts();
  const r = await runWeekly(o, deps);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  assert.ok(!calls.includes('onpage'));
  assert.deepEqual(Object.keys(seen.gsc).sort(), ['creds', 'runDir', 'urls']);
  assert.equal(seen.agent.prompt, OLD_PROMPT(runDir, SITE));
  assert.ok(!/onpage/.test(r.line));
  assert.ok(!existsSync(path.join(runDir, 'onpage-summary.md')));
});

test('--areas indexing,onpage: audit, gsc with the page × query pull, then the on-page step; the new prompt; onpage fails on the line', async () => {
  const { deps, calls, seen, lines } = fakes({
    gsc: async (a) => {
      calls.push('gsc'); seen.gsc = a;
      if (a.pageQuery) writeFileSync(path.join(a.runDir, 'gsc-analytics-pq.json'), '[]\n');
      return { inspections: Object.fromEntries(a.urls.map((u) => [u, { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }])) };
    },
  });
  const o = opts(['--areas', 'indexing,onpage']);
  const r = await runWeekly(o, deps);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  assert.equal(r.code, 0, r.state.failures.join('\n'));
  assert.deepEqual(calls, ['lease', 'pull', 'audit', 'gsc', 'onpage', 'agent', 'board', 'indexnow', 'push', 'record', 'release']);
  assert.equal(seen.gsc.pageQuery, true);
  assert.deepEqual(seen.onpage, { site: SITE, runId: r.state.runId, runDir, analyticsFile: path.join(runDir, 'gsc-analytics-pq.json') });
  assert.equal(seen.agent.prompt, agentPrompt(runDir, SITE, { onpage: true }));
  // OP-02 and OP-05 count; OP-07 (never a card) does not.
  assert.ok(lines.includes('onpage: 3 urls · 2 failing checks'), lines.join('\n'));
  assert.match(r.line, / · audit fails 1 · onpage fails 2 · cards /);
  assert.equal(r.state.onpageFails, 2);
});

test('--areas indexing,onpage: the on-page step gets genAiFile only when the gsc step wrote gsc-analytics-genai.json', async () => {
  const { deps, seen } = fakes({
    gsc: async (a) => {
      writeFileSync(path.join(a.runDir, 'gsc-analytics-genai.json'), '[]\n');
      return { inspections: Object.fromEntries(a.urls.map((u) => [u, { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }])) };
    },
  });
  const o = opts(['--areas', 'indexing,onpage']);
  const r = await runWeekly(o, deps);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  assert.equal(seen.onpage.genAiFile, path.join(runDir, 'gsc-analytics-genai.json'));
  assert.equal(seen.onpage.analyticsFile, null);

  const none = fakes();
  await runWeekly(opts(['--areas', 'indexing,onpage']), none.deps);
  assert.ok(!('genAiFile' in none.seen.onpage));
});

test('a generativeAi response of the wrong shape: no genai file, a fixed failed line without its figures, onpage-summary.md still written with the gaps line, the step does not fail', async () => {
  const runDir = path.join(tmp(), '20261026-0600-seo');
  mkdirSync(runDir, { recursive: true });
  const client = {
    sitemaps: async () => [],
    inspect: async () => ({ verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }),
    analytics: async (a) => (a.scope ? [{ clicks: 7777, impressions: 8888 }] : []),
  };
  const r = await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir, config: CONFIG, client, pageQuery: true });
  assert.equal(r.error, null);
  assert.deepEqual(r.genAi, { error: 'unexpected response shape' });
  assert.ok(!existsSync(path.join(runDir, 'gsc-analytics-genai.json')));
  const md = readFileSync(path.join(runDir, 'gsc-summary.md'), 'utf8');
  assert.match(md, /^- generative AI: failed \(unexpected response shape\)$/m);
  for (const v of ['7777', '8888']) assert.ok(!md.includes(v), `${v} in the summary`);
  // An empty array is a valid answer (no page shown): the file is written.
  const empty = tmp();
  await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir: empty, config: CONFIG, client: { ...client, analytics: async () => [] }, pageQuery: true });
  assert.deepEqual(read(path.join(empty, 'gsc-analytics-genai.json')), []);

  const page = (t) => `<!doctype html><html><head><title>${t}</title></head><body><main><h1>${t}</h1></main></body></html>`;
  const bodies = {
    '/sitemap.xml': `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}/</loc></url><url><loc>${SITE}/wordle</loc></url></urlset>`,
    '/': page('Swish Quest'), '/wordle': page('Wordle'),
  };
  const fetcher = { get: async (u) => { const b = bodies[new URL(u).pathname]; return b ? { status: 200, headers: {}, body: b, location: null } : { status: 404, headers: {}, body: '', location: null }; } };
  const logged = [];
  await onpageStep({ site: SITE, runId: path.basename(runDir), runDir, analyticsFile: null, env: {}, fetcher, log: (m) => logged.push(m), toLog: (m) => logged.push(m) });
  const summary = readFileSync(path.join(runDir, 'onpage-summary.md'), 'utf8');
  assert.match(summary, /AI features not checked: no --genai file/);
  assert.ok(!summary.includes('## AI features'));
});

test('--areas indexing,onpage: the log has one figure-free generative AI line (pulled / failed (<first line>)); a failed pull does not fail the run', async () => {
  const gsc = (genAi) => async (a) => {
    writeFileSync(path.join(a.runDir, 'gsc-analytics-pq.json'), '[]\n');
    return { inspections: Object.fromEntries(a.urls.map((u) => [u, { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }])), error: null, genAi };
  };
  const ok = fakes({ gsc: gsc({ error: null }) });
  const rOk = await runWeekly(opts(['--areas', 'indexing,onpage']), ok.deps);
  assert.ok(ok.lines.includes('gsc: generative AI: pulled'), ok.lines.join('\n'));

  const bad = fakes({ gsc: gsc({ error: 'analytics: 400' }) });
  const rBad = await runWeekly(opts(['--areas', 'indexing,onpage']), bad.deps);
  assert.ok(bad.lines.includes('gsc: generative AI: failed (analytics: 400)'), bad.lines.join('\n'));
  assert.equal(rBad.code, rOk.code, 'the same exit code as a run whose generativeAi pull worked');
  assert.deepEqual(rBad.state.failures, rOk.state.failures);
  assert.ok(!/generative AI/.test(rBad.line), rBad.line);
  assert.equal(bad.seen.push.history.at(-1).status, ok.seen.push.history.at(-1).status);
  assert.equal(bad.seen.record.status, ok.seen.record.status);

  // Phase 1 (no pageQuery, so no genAi): no generative AI line.
  const p1 = fakes();
  await runWeekly(opts([]), p1.deps);
  assert.ok(!p1.lines.some((l) => /generative AI/.test(l)));
});

test('onpage fails counts only the OP ids that can be a card (not OP-07, not OP-11)', async () => {
  const only = (ids) => async ({ runId }) => ({ ...onpageResult(runId), urls: { [`${SITE}/x`]: { status: 200, path: '/x', kind: 'game', failures: ids.map((id) => ({ id, url: `${SITE}/x`, evidence: 'e' })) } } });
  for (const [ids, n] of [[['OP-07'], 0], [['OP-07', 'OP-11'], 0], [['OP-07', 'OP-10'], 1], [['OP-01', 'OP-08', 'OP-11'], 2]]) {
    const { deps } = fakes({ onpage: only(ids) });
    const r = await runWeekly(opts(['--areas', 'indexing,onpage']), deps);
    assert.equal(r.state.onpageFails, n, ids.join(','));
    assert.match(r.line, new RegExp(` · onpage fails ${n} · `));
  }
});

test('--areas indexing,onpage: a throwing gsc step still runs the on-page step, with no analytics file', async () => {
  const { deps, calls, seen } = fakes({ gsc: async () => { calls.push('gsc'); throw new Error('token refresh failed'); } });
  const r = await runWeekly(opts(['--areas', 'indexing,onpage']), deps);
  assert.equal(r.code, 1);
  assert.deepEqual(calls.slice(0, 5), ['lease', 'pull', 'audit', 'gsc', 'onpage']);
  assert.equal(seen.onpage.analyticsFile, null);
  assert.equal(seen.onpage.runId, r.state.runId);
  assert.equal(r.state.onpageFails, 2);
  assert.match(r.line, /failed: gsc: token refresh failed/);
});

test('--areas indexing,onpage with --gsc off and no agent: the on-page step runs without analytics; REPORT.md placeholder carries its summary', async () => {
  const { deps, calls, seen } = fakes();
  const o = opts(['--areas', 'indexing,onpage', '--gsc', 'off', '--agents', 'off']);
  const r = await runWeekly(o, deps);
  const runDir = path.join(o.home, 'seo', 'runs', r.state.runId);
  assert.deepEqual(calls.slice(0, 4), ['lease', 'pull', 'audit', 'onpage']);
  assert.equal(seen.onpage.analyticsFile, null);
  const report = readFileSync(path.join(runDir, 'REPORT.md'), 'utf8');
  assert.match(report, /## On-page \(onpage-summary\.md\)\n\n## seo-onpage: run /);
  assert.ok(!report.includes('queries-summary'), 'the private file never reaches REPORT.md');
});

test('the on-page step throws: failed: onpage on the line, no onpage fails part, the run goes on', async () => {
  const { deps, calls } = fakes({ onpage: async () => { calls.push('onpage'); throw new Error('every page request failed (ECONNREFUSED)'); } });
  const r = await runWeekly(opts(['--areas', 'indexing,onpage']), deps);
  assert.equal(r.code, 1);
  assert.ok(calls.includes('agent') && calls.includes('push') && calls.includes('release'));
  assert.ok(!/onpage fails/.test(r.line));
  assert.match(r.line, /failed: onpage: every page request failed/);
});

test('searchConsoleStep with pageQuery: gsc-analytics-pq.json (page × query); the summary has neither values nor query strings', async () => {
  const runDir = tmp();
  const asked = [];
  const client = {
    sitemaps: async () => [],
    inspect: async () => ({ verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }),
    analytics: async (a) => {
      asked.push(a);
      return [{ keys: [`${SITE}/wordle`, 'secret nba query'], clicks: 31337, impressions: 4242, ctr: 0.0731, position: 9.25 }];
    },
  };
  const r = await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir, config: CONFIG, client, pageQuery: true });
  assert.equal(r.error, null);
  assert.deepEqual(r.genAi, { error: null });
  assert.deepEqual(asked, [{ days: QUERY_DAYS, dimensions: ['page', 'query'] }, { days: QUERY_DAYS, dimensions: ['page'], scope: 'generativeAi' }]);
  assert.equal(QUERY_DAYS, 90);
  assert.equal(read(path.join(runDir, 'gsc-analytics-pq.json'))[0].keys[1], 'secret nba query');
  assert.ok(!existsSync(path.join(runDir, 'gsc-analytics.json')));
  const md = readFileSync(path.join(runDir, 'gsc-summary.md'), 'utf8');
  assert.match(md, /page × query: 90 days in gsc-analytics-pq\.json \(private: never uploaded\)/);
  assert.match(md, /^- generative AI: pulled \(private: never uploaded\)$/m);
  assert.equal(read(path.join(runDir, 'gsc-analytics-genai.json'))[0].keys[0], `${SITE}/wordle`);
  for (const v of ['31337', '4242', '0.0731', '9.25', 'secret nba query']) assert.ok(!md.includes(v), `${v} in the summary`);

  // Without pageQuery: no analytics call, as phase 1, and no page × query file or line.
  const plain = tmp();
  asked.length = 0;
  await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir: plain, config: CONFIG, client });
  assert.deepEqual(asked, []);
  assert.ok(!existsSync(path.join(plain, 'gsc-analytics-pq.json')));
  assert.ok(!existsSync(path.join(plain, 'gsc-analytics-genai.json')));
  const plainMd = readFileSync(path.join(plain, 'gsc-summary.md'), 'utf8');
  assert.ok(!plainMd.includes('page × query') && !plainMd.includes('generative AI'));

  // A failed page × query pull is the step's error (and a summary line), never a crash; the genAi pull still runs.
  const failing = { ...client, analytics: async (a) => { if (a.dimensions.length === 2) throw new Error('analytics: 403'); return []; } };
  const bad = await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir: tmp(), config: CONFIG, client: failing, pageQuery: true });
  assert.equal(bad.error, 'page × query analytics: analytics: 403');

  // A failed generativeAi pull is `generative AI: failed (<first line>)` in the summary and the error; gsc.json and the pq file are still written, no genai file.
  const genDir = tmp();
  const genFailing = { ...client, analytics: async (a) => { if (a.scope) throw new Error('analytics: 400\nsecond line 31337'); return [{ keys: [`${SITE}/wordle`, 'q'], clicks: 1, impressions: 2, ctr: 0.5, position: 3 }]; } };
  const genBad = await searchConsoleStep({ creds: null, urls: [`${SITE}/`], runDir: genDir, config: CONFIG, client: genFailing, pageQuery: true });
  assert.equal(genBad.error, null, 'a generativeAi failure is not the step error');
  assert.deepEqual(genBad.genAi, { error: 'analytics: 400' });
  assert.match(readFileSync(path.join(genDir, 'gsc-summary.md'), 'utf8'), /^- generative AI: failed \(analytics: 400\)$/m);
  assert.ok(existsSync(path.join(genDir, 'gsc.json')) && existsSync(path.join(genDir, 'gsc-analytics-pq.json')));
  assert.ok(!existsSync(path.join(genDir, 'gsc-analytics-genai.json')));
});

test('onpageStep runs onpage.mjs in the run dir: onpage.json back, queries-summary.md only with analytics, PSI only with a key, no query in the log', async () => {
  const page = (title) => `<!doctype html><html><head><title>${title}</title></head><body><main><h1>${title}</h1></main></body></html>`;
  const bodies = {
    '/sitemap.xml': `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}/</loc></url><url><loc>${SITE}/wordle</loc></url><url><loc>${SITE}/contexto</loc></url></urlset>`,
    '/': page('Swish Quest'), '/wordle': page('Wordle'), '/contexto': page('Contexto'),
  };
  const fetcher = { get: async (u) => { const b = bodies[new URL(u).pathname]; return b ? { status: 200, headers: {}, body: b, location: null } : { status: 404, headers: {}, body: '', location: null }; } };
  const runId = '20261026-0600-seo';
  const run = async ({ analytics = false, genAi = false, env = {}, fetch } = {}) => {
    const runDir = path.join(tmp(), runId);
    let analyticsFile = null;
    let genAiFile = null;
    if (genAi) {
      genAiFile = path.join(runDir, 'gsc-analytics-genai.json');
      mkdirSync(runDir, { recursive: true });
      writeFileSync(genAiFile, JSON.stringify([{ keys: [`${SITE}/wordle`], clicks: 7777, impressions: 8888, ctr: 0.4321 }]));
    }
    if (analytics) {
      analyticsFile = path.join(runDir, 'gsc-analytics-pq.json');
      mkdirSync(runDir, { recursive: true });
      writeFileSync(analyticsFile, JSON.stringify([{ keys: [`${SITE}/wordle`, 'secret nba query'], clicks: 31337, impressions: 4242, ctr: 0.0731, position: 9.25 }]));
    }
    const logged = [];
    const result = await onpageStep({ site: SITE, runId, runDir, analyticsFile, genAiFile, env, fetcher, fetch, log: (m) => logged.push(m), toLog: (m) => logged.push(m) });
    return { runDir, result, logged };
  };
  const plain = await run();
  assert.equal(plain.result.runId, runId);
  assert.ok(plain.result.counts.urls >= 3);
  assert.ok(existsSync(path.join(plain.runDir, 'onpage.json')) && existsSync(path.join(plain.runDir, 'onpage-summary.md')));
  assert.ok(!existsSync(path.join(plain.runDir, 'queries-summary.md')));
  assert.match(readFileSync(path.join(plain.runDir, 'onpage-summary.md'), 'utf8'), /run with --psi and env PSI_API_KEY/);

  const withData = await run({ analytics: true });
  assert.ok(existsSync(path.join(withData.runDir, 'queries-summary.md')));
  for (const v of ['secret nba query', '31337', '4242']) assert.ok(!withData.logged.join('\n').includes(v), `${v} logged`);

  const withGenAi = await run({ genAi: true });
  const genSummary = readFileSync(path.join(withGenAi.runDir, 'onpage-summary.md'), 'utf8');
  assert.ok(genSummary.includes(`- ${SITE}/wordle: AI features: shown`));
  assert.ok(genSummary.includes(`- ${SITE}/contexto: AI features: not shown`));
  for (const v of ['7777', '8888', '0.4321']) assert.ok(!(genSummary + withGenAi.logged.join('\n')).includes(v), `${v} leaked`);

  let psiCalls = 0;
  const keyed = await run({ env: { PSI_API_KEY: 'K-123' }, fetch: async () => { psiCalls += 1; return new Response('{}', { status: 429 }); } });
  assert.equal(psiCalls, 1);
  assert.ok(!keyed.logged.join('\n').includes('K-123'));

  await assert.rejects(onpageStep({ site: SITE, runId, runDir: path.join(tmp(), runId), analyticsFile: null, env: {}, fetcher: { get: async () => ({ status: 500, headers: {}, body: '' }) }, log: () => {}, toLog: () => {} }),
    /sitemap\.xml answered 500/);

  // The on-page run id is the weekly run's: onpage.mjs names it after the run dir, and a dir of another name is refused.
  assert.equal(plain.result.runId, path.basename(plain.runDir));
  await assert.rejects(onpageStep({ site: SITE, runId, runDir: path.join(tmp(), 'not-a-run-id'), analyticsFile: null, env: {}, fetcher, toLog: () => {} }),
    /onpage\.json has run id \d{8}-\d{4}-seo, want the weekly run's 20261026-0600-seo/);
});

test('the agent never gets PSI_API_KEY', () => {
  assert.ok(SECRET_ENV.includes('PSI_API_KEY'));
});

// ---- The weekly research (skill seo-research): research.md commit and guard, ideas in the record, never gated

const OWNER_REL = 'docs/seo/owner-actions.md';

test('research.md: only it changed → committed alone, copied into the run dir, no inbox item', async () => {
  const f = fakes({ ownerActionsChanged: () => [RESEARCH_REL] });
  writeFileSync(f.deps.researchFile, '# SEO research notes\n\n## Checked\n| date | topic | source | verdict |\n|---|---|---|---|\n');
  const o = opts();
  const r = await runWeekly(o, f.deps);
  assert.equal(r.code, 0);
  assert.deepEqual(f.seen.commitOwnerActions, { runId: r.state.runId, rels: [RESEARCH_REL] });
  assert.ok(f.lines.includes('research notes: committed and pushed to dev'), f.lines.join('\n'));
  assert.ok(!f.calls.includes('ownerItem'), 'research notes are no to-do for the owner');
  assert.ok(existsSync(path.join(o.home, 'seo', 'runs', r.state.runId, 'research.md')));
  assert.ok(!f.calls.includes('resetResearch'));
});

test('research.md and owner-actions.md both changed → one commit of both, one inbox item', async () => {
  const f = fakes({ ownerActionsChanged: () => [RESEARCH_REL, OWNER_REL] });
  writeFileSync(f.deps.researchFile, '# SEO research notes\n');
  const r = await runWeekly(opts(), f.deps);
  assert.equal(f.calls.filter((c) => c === 'commitOwnerActions').length, 1);
  assert.deepEqual(f.seen.commitOwnerActions, { runId: r.state.runId, rels: [OWNER_REL, RESEARCH_REL] });
  assert.ok(f.lines.includes('owner actions and research notes: committed and pushed to dev'), f.lines.join('\n'));
  assert.deepEqual(f.seen.ownerItem, { runId: r.state.runId, pushed: true });
  assert.equal(f.calls.filter((c) => c === 'ownerItem').length, 1);
});

test('research.md holding "12 impressions" or a run query → not committed, reset, logged without the text', async () => {
  const query = 'lebron rookie stats';
  for (const [text, reason] of [['- 2026-12-14 faq-pages: 12 impressions last week\n', 'it holds a Search Analytics figure'],
    [`- 2026-12-14 people search "${query}"\n`, 'it holds a Search Console query of this run']]) {
    // research.md alone: nothing to commit at all
    let f = fakes({
      ownerActionsChanged: () => [RESEARCH_REL],
      gsc: async (a) => { f.calls.push('gsc'); writeFileSync(path.join(a.runDir, 'gsc-analytics-pq.json'), JSON.stringify([{ keys: [`${SITE}/`, query], clicks: 2 }])); return { inspections: {} }; },
    });
    writeFileSync(f.deps.researchFile, text);
    let r = await runWeekly(opts(), f.deps);
    assert.equal(r.code, 0);
    assert.ok(!f.calls.includes('commitOwnerActions'), reason);
    assert.ok(f.calls.includes('resetResearch'), reason);
    assert.ok(f.lines.includes(`research notes: not committed (${reason})`), f.lines.join('\n'));
    for (const l of f.lines) assert.ok(!l.includes('12 impressions') && !l.includes(query), l);
    // with owner-actions.md changed too: owner-actions.md alone is committed
    f = fakes({
      ownerActionsChanged: () => [OWNER_REL, RESEARCH_REL],
      gsc: async (a) => { f.calls.push('gsc'); writeFileSync(path.join(a.runDir, 'gsc-analytics-pq.json'), JSON.stringify([{ keys: [`${SITE}/`, query], clicks: 2 }])); return { inspections: {} }; },
    });
    writeFileSync(f.deps.researchFile, text);
    r = await runWeekly(opts(), f.deps);
    assert.deepEqual(f.seen.commitOwnerActions, { runId: r.state.runId, rels: [OWNER_REL] });
    assert.ok(f.lines.includes('owner actions: committed and pushed to dev'), f.lines.join('\n'));
  }
});

test('researchGuard: figures and run queries are refused (whole phrases), clean notes and a missing file pass', () => {
  const dir = tmp();
  const file = path.join(dir, 'research.md');
  assert.equal(researchGuard(file, dir), null, 'no file');
  writeFileSync(file, '| 2026-12-14 | faq-on-game-pages | https://developers.google.com/search/docs (2026-12-01) | filed |\n');
  assert.equal(researchGuard(file, dir), null);
  for (const t of ['3 clicks', '12 Impressions', '40\timpressions']) {
    writeFileSync(file, `note: ${t}\n`);
    assert.equal(researchGuard(file, dir), 'it holds a Search Analytics figure', t);
  }
  for (const t of ['1 click', '1,204 clicks', '1 impression', '12impressions', 'CTR 2.1 %', 'ctr: 3', 'position 8', 'average position: 12.4']) {
    writeFileSync(file, `note: ${t}\n`);
    assert.equal(researchGuard(file, dir), 'it holds a Search Analytics figure', t);
  }
  // Documented: a digit before click(s)/impression(s) is refused even as general guidance ("2 clicks" deep); the skill
  // says to write "two clicks" instead.
  writeFileSync(file, 'keep every game within 2 clicks of the home page\n');
  assert.equal(researchGuard(file, dir), 'it holds a Search Analytics figure');
  for (const t of ['clicks on the share button', 'position the H2 first', '2026-12-14 | ctr-copy |', 'within two clicks of the home page', 'position zero']) {
    writeFileSync(file, `note: ${t}\n`);
    assert.equal(researchGuard(file, dir), null, t);
  }
  writeFileSync(path.join(dir, 'gsc-analytics-pq.json'), JSON.stringify([{ keys: [`${SITE}/`, 'lebron rookie stats'] }]));
  writeFileSync(file, 'Lebron Rookie Stats pages rank\n');
  assert.equal(researchGuard(file, dir), 'it holds a Search Console query of this run');
  // A topic slug spelling the query is the query; so are a proposed new path and a search-URL source.
  writeFileSync(file, '| 2026-12-14 | lebron-rookie-stats | https://developers.google.com/search/docs (2026-12-01) | filed | SEO-x-007 |\n');
  assert.equal(researchGuard(file, dir), 'it holds a Search Console query of this run');
  for (const t of ['a new page /lebron-rookie-stats', 'https://www.google.com/search?q=lebron+rookie+stats', 'lebron%20rookie%20stats']) {
    writeFileSync(file, `${t}\n`);
    assert.equal(researchGuard(file, dir), 'it holds a Search Console query of this run', t);
  }
  // A page the site already has (an audited URL of the run) is public; a file path is code.
  writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ urls: { [`${SITE}/lebron-rookie-stats`]: {} } }));
  writeFileSync(file, `| 2026-12-14 | rookie-pages | ${SITE}/lebron-rookie-stats | not now | page exists |\nfiles: src/views/lebron_rookie_stats/Page.tsx\n`);
  assert.equal(researchGuard(file, dir), null);
  writeFileSync(file, 'lebron rookie statsheet\n');
  assert.equal(researchGuard(file, dir), null);
});

test('research.md on --dry-run: copied into the run dir, nothing committed, no guard or reset', async () => {
  const f = fakes({ ownerActionsChanged: () => [RESEARCH_REL, OWNER_REL] });
  writeFileSync(f.deps.researchFile, '12 impressions\n');
  const o = opts(['--dry-run']);
  const r = await runWeekly(o, f.deps);
  assert.ok(!f.calls.includes('commitOwnerActions') && !f.calls.includes('resetResearch') && !f.calls.includes('ownerItem'));
  assert.ok(existsSync(path.join(o.home, 'seo', 'runs', r.state.runId, 'research.md')));
});

test('commitOwnerActions with both docs: dev moved → both files kept across the fast-forward, one commit "owner actions and research"', () => {
  const dir = tmp();
  const owner = path.join(dir, 'owner-actions.md');
  const research = path.join(dir, 'research.md');
  writeFileSync(owner, 'new owner\n');
  writeFileSync(research, 'new research\n');
  const calls = [];
  let head = 'aaa';
  const atMerge = {};
  const git = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'rev-parse') return { status: 0, stdout: `${args[1] === 'HEAD' ? head : 'bbb'}\n`, stderr: '' };
    if (args[0] === 'checkout') { writeFileSync(args.at(-1) === RESEARCH_REL ? research : owner, 'old\n'); return { status: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'merge') { atMerge.owner = readFileSync(owner, 'utf8'); atMerge.research = readFileSync(research, 'utf8'); head = 'bbb'; return { status: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'merge-base') return { status: head === 'bbb' ? 0 : 1, stdout: '', stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  const paths = { [OWNER_REL]: owner, [RESEARCH_REL]: research };
  assert.deepEqual(commitOwnerActions({ runId: 'r1', toLog: () => {}, git, paths }), { status: 'pushed' });
  assert.deepEqual(calls, [
    'fetch --quiet origin dev', 'rev-parse HEAD', 'rev-parse FETCH_HEAD',
    `checkout --quiet HEAD -- ${OWNER_REL}`, `checkout --quiet HEAD -- ${RESEARCH_REL}`, 'merge --ff-only --quiet FETCH_HEAD',
    'merge-base --is-ancestor HEAD FETCH_HEAD', `add -- ${OWNER_REL} ${RESEARCH_REL}`,
    `commit --quiet -m seo: owner actions and research r1 -- ${OWNER_REL} ${RESEARCH_REL}`, 'push --porcelain origin HEAD:dev',
  ]);
  assert.deepEqual(atMerge, { owner: 'old\n', research: 'old\n' });
  assert.equal(readFileSync(owner, 'utf8'), 'new owner\n');
  assert.equal(readFileSync(research, 'utf8'), 'new research\n');
  // research.md alone: its own message and pathspec
  calls.length = 0;
  assert.deepEqual(commitOwnerActions({ runId: 'r2', toLog: () => {}, git, paths, rels: [RESEARCH_REL] }), { status: 'pushed' });
  assert.ok(calls.includes(`commit --quiet -m seo: research r2 -- ${RESEARCH_REL}`), calls.join('\n'));
  assert.ok(!calls.some((c) => c.includes(OWNER_REL)), calls.join('\n'));
});

/** An agent that writes `findings` (built from the run id) and a REPORT.md with or without its research section. */
const agentWriting = (calls, makeFindings, { research = true } = {}) => async ({ runDir, prompt }) => {
  calls.push('agent');
  const id = path.basename(runDir);
  writeFileSync(path.join(runDir, 'findings.json'), JSON.stringify({ runId: id, findings: makeFindings(id) }));
  writeFileSync(path.join(runDir, 'REPORT.md'), `# Report\n\n## Summary\n\nok\n${research ? '\n## Research\n\n- idea\n\n### Considered, not now\n\n- x\n' : ''}`);
  return { status: 'done', code: 0, prompt };
};
const rsIdea = (id, n, decision = 'card') => ({
  id: `SEO-${id}-${String(n).padStart(3, '0')}`, check: 'RS', severity: 'minor', topic: `idea-${n}`, urls: [`${SITE}/`],
  current: 'the home page has no section an AI answer could cite', expected: 'a short answer-first section',
  sources: [{ url: 'https://developers.google.com/search/docs/appearance/ai-features', date: '2026-12-01' }],
  fingerprint: `RS|idea-${n}`, decision,
  ...(decision === 'card' && { files: ['src/app/page.tsx'], howToFix: 'Add the section.', acceptance: { audit: `node scripts/seo/onpage.mjs --site ${SITE}`, qa: [] } }),
  ...(decision === 'owner' && { owner: { action: 'Decide on a paid tool', clickPath: 'docs/seo/owner-actions.md' } }),
});

test('ideas proposed: 3 RS ideas (card, card, owner) → counts.ideas 3, "ideas 3" on the line, the summary says so; other findings do not count', async () => {
  const calls = [];
  const ixNone = (id) => ({ id: `SEO-${id}-004`, check: 'IX-06', severity: 'minor', urls: [`${SITE}/wordle`], current: 'c', expected: 'e', fingerprint: `IX-06|${SITE}/wordle`, decision: 'none' });
  const { deps, seen, lines } = fakes({ runAgent: agentWriting(calls, (id) => [rsIdea(id, 1), rsIdea(id, 2), rsIdea(id, 3, 'owner'), ixNone(id)]) });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.code, 0, r.state.failures.join('\n'));
  assert.equal(r.state.ideas, 3);
  assert.equal(seen.record.record.counts.ideas, 3);
  assert.match(r.line, / · owner actions 1 · ideas 3 · /);
  assert.match(seen.record.summary, /and proposed 3 research ideas\.$/);
  assert.ok(!/[0-9]+ (impressions|clicks)/.test(seen.record.summary));
  assert.ok(!lines.some((l) => l.startsWith('research: REPORT.md has no')), 'the report has its section');
  // The ideas never become per-URL ledger decisions (the home page's indexing state stays the audit's).
  assert.equal(seen.push.urls[`${SITE}/`].decision?.kind ?? null, null);
});

test('the agent ran but REPORT.md has no "## Research" section: one log line, never a failure', async () => {
  const calls = [];
  const { deps, lines } = fakes({ runAgent: agentWriting(calls, () => [], { research: false }) });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.code, 0);
  assert.ok(lines.includes('research: REPORT.md has no "## Research" section'), lines.join('\n'));
  assert.equal(r.state.judgementNeeded, false);
});

test('seoRecord / seoLine with ideas: the count and one clause; nothing new when the agent did not run', () => {
  const s = { runId: 'r', urls: 17, indexed: 14, notIndexed: 1, auditFails: 0, cards: { new: 0, seen: 0 }, ownerActions: 0, ideas: 1, durationMs: 42_000, failures: [] };
  assert.equal(seoRecord(s).summary, 'The weekly SEO check looked at 17 pages (14 indexed by Google, 1 not) and found no problem and proposed 1 research idea.');
  assert.equal(seoRecord(s).counts.ideas, 1);
  assert.equal(seoRecord({ ...s, ideas: 0 }).summary, 'The weekly SEO check looked at 17 pages (14 indexed by Google, 1 not) and found no problem.');
  assert.equal(seoRecord({ ...s, ideas: 0, judgementNeeded: true }).summary, 'The weekly SEO check looked at 17 pages (14 indexed by Google, 1 not) and found no problem; the judgement step did not run, so nothing new was filed.');
  assert.equal(seoLine(s), 'seo: run r · 17 urls · indexed 14 · not indexed 1 · audit fails 0 · cards 0 new/0 seen · owner actions 0 · ideas 1 · 42 s');
});

test('the weekly research is never gated: a fully clean run (no audit failure, every verdict PASS) still calls the agent once with seo-research', async () => {
  const clean = (runId) => ({ ...auditResult(runId), urls: Object.fromEntries(Object.keys(auditResult(runId).urls).map((u) => [u, { status: 200, failures: [] }])), counts: { urls: 4, pass: 4, fail: 0 } });
  const { deps, calls, seen } = fakes({
    audit: async ({ runId }) => { calls.push('audit'); return clean(runId); },
    gsc: async ({ urls }) => { calls.push('gsc'); return { inspections: Object.fromEntries(urls.map((u) => [u, { verdict: 'PASS', coverageState: 'Submitted and indexed', inspectedAt: '2026-10-26T05:00:00.000Z' }])) }; },
  });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.state.auditFails, 0);
  assert.equal(r.state.notIndexed, 0);
  assert.equal(calls.filter((c) => c === 'agent').length, 1);
  assert.match(seen.agent.prompt, /seo-research/);
  for (const areas of [['--areas', 'indexing,onpage']]) {
    const f = fakes({ audit: async ({ runId }) => clean(runId), onpage: async ({ runId }) => ({ ...onpageResult(runId), urls: {} }) });
    await runWeekly(opts(areas), f.deps);
    assert.equal(f.calls.filter((c) => c === 'agent').length, 1, areas.join(' '));
  }
});

test('ideas are counted from findings.json whatever the agent\'s exit: an agent that wrote 2 RS ideas and then exited 1 → ideas 2, as the tickets filed', async () => {
  const calls = [];
  const write = agentWriting(calls, (id) => [rsIdea(id, 1), rsIdea(id, 2)]);
  const { deps, seen } = fakes({ runAgent: async (a) => { await write(a); return { status: 'done', code: 1 }; } });
  const r = await runWeekly(opts(), deps);
  assert.equal(r.state.judgementNeeded, true);
  assert.equal(r.state.ideas, 2);
  assert.equal(seen.record.record.counts.ideas, 2);
  assert.match(r.line, / · ideas 2 · .* · judgement needed$/);
  assert.match(seen.record.summary, /proposed 2 research ideas; the judgement step did not run/);
  // No agent at all: ideas 0 (nothing was proposed), on the line as always.
  const off = fakes();
  const r0 = await runWeekly(opts(['--agents', 'off']), off.deps);
  assert.equal(r0.state.ideas, 0);
  assert.match(r0.line, / · ideas 0 · /);
});
