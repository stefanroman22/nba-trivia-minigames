// The weekly run end to end with every outside dependency injected: no board, Google, database, git or claude.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { datePageRows } from './fixtures/gsc.mjs';
import { ticketText } from './fixtures/tickets.mjs';
import { admitNewTickets, loadConfig, parseArgs, runWeekly, screenDocs, statusCmd } from './run.mjs';
import { stateStore } from './lib/state.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = Date.parse('2026-12-07T10:00:00Z');
const config = loadConfig();

function sandbox() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'mkt-run-'));
  mkdirSync(path.join(root, 'docs', 'marketing'), { recursive: true });
  cpSync(path.join(REPO, 'docs', 'marketing', 'tickets'), path.join(root, 'docs', 'marketing', 'tickets'), { recursive: true });
  cpSync(path.join(REPO, 'docs', 'marketing', 'decisions.json'), path.join(root, 'docs', 'marketing', 'decisions.json'));
  return { root, home: path.join(root, 'home') };
}

const gscData = () => ({
  datePage: { rows: datePageRows(91, ['/wordle', '/contexto'], (p) => (p === '/wordle' ? [2, 40, 9] : [0, 5, 18])) },
  pageQuery: { rows: [{ keys: ['https://swishquest.com/wordle', 'nba wordle secret phrase'], clicks: 3, impressions: 400, ctr: 0.0075, position: 11 }] },
  country: { rows: [{ keys: ['usa'], clicks: 1, impressions: 9 }] },
  device: { error: 'quota' },
});

function deps({ root, home }, o = {}) {
  const calls = { agents: [], cards: [], logs: [], inbox: [], records: [] };
  const d = {
    now: () => NOW, log: (m) => calls.logs.push(m), toLog: (m) => calls.logs.push(m), env: { PATH: '/bin', DATABASE_URL: 'postgres://secret', TEAM_STATE_TOKEN: 'n', GOOGLE_SEO_CLIENT_SECRET: 's' },
    root, config, site: 'https://swishquest.com', keywordMap: { '/wordle': { primary: 'nba wordle', related: [] } }, hashKey: 'k',
    state: stateStore({ home, holder: 'test', dryRun: o.dry, now: () => NOW }),
    gsc: async () => ({ ok: true, data: gscData() }),
    seo: () => null,
    product: () => ({ ok: false, why: 'no database configured (MARKETING_DATABASE_URL / DATABASE_URL)' }),
    cards: () => (o.noBoard ? (() => { throw new Error('board.mjs find-cards failed: fetch refused'); })() : o.cards ?? []),
    boardClient: { createCard: (m) => { calls.cards.push(m); return `t-20261207-card-${calls.cards.length}`; } },
    needsYou: (item) => { calls.inbox.push(item); },
    record: (r) => { calls.records.push(r); },
    claude: { agent: true, effort: true },
    runAgent: async (a) => {
      calls.agents.push(a);
      const runDir = /Run dir: (\S+?)\./.exec(a.prompt)[1];
      if (a.args.includes('marketing-growth-lead')) {
        writeFileSync(path.join(runDir, 'plan.json'), JSON.stringify({ order: ['mkt-new-idea'], summary: ['Share first.', 'It had 300 clicks.'], proposals: [{ question: 'Run a third daily game?', why: 'habit', cost: 'none' }], measured: [] }));
        const dir = path.join(root, 'docs', 'marketing', 'tickets');
        writeFileSync(path.join(dir, 'mkt-new-idea.md'), ticketText({ id: 'mkt-new-idea', rank: 12 }));
        writeFileSync(path.join(dir, 'mkt-leaky.md'), ticketText({ id: 'mkt-leaky', rank: 13, extra: ' People type nba wordle secret phrase.' }));
        writeFileSync(path.join(runDir, 'evidence', 'mkt-new-idea.md'), 'private evidence');
      }
      return o.agentFails ? { status: 'done', code: 1 } : { status: 'done', code: 0 };
    },
    docsGit: null,
  };
  return { d, calls };
}

const opts = (home, extra = {}) => ({ ...parseArgs([]), home, ...extra });

test('first run: lead and ads planner run, the lead orders, caps hold, private data stays private', async () => {
  const sb = sandbox();
  const { d, calls } = deps(sb);
  const r = await runWeekly(opts(sb.home), d);
  assert.equal(r.code, 0, calls.logs.join('\n'));
  assert.deepEqual(calls.agents.map((a) => a.args[a.args.indexOf('--agent') + 1]), ['marketing-growth-lead', 'marketing-ads-planner']);
  for (const a of calls.agents) for (const k of ['DATABASE_URL', 'TEAM_STATE_TOKEN', 'GOOGLE_SEO_CLIENT_SECRET']) assert.equal(k in a.env, false, k);
  assert.deepEqual(calls.cards.map((c) => c.source.match(/fp:\[(.+?)\]/)[1]), ['mkt-new-idea', 'mkt-seo-onpage-flags'], 'the lead\'s pick first, then rank order, cap 2');
  const tickets = readdirSync(path.join(sb.root, 'docs', 'marketing', 'tickets'));
  assert.ok(tickets.includes('mkt-new-idea.md'));
  assert.equal(tickets.includes('mkt-leaky.md'), false, 'a ticket with a private query is removed');
  const decisions = JSON.parse(readFileSync(path.join(sb.root, 'docs', 'marketing', 'decisions.json'), 'utf8'));
  assert.equal(decisions.decisions.at(-1).question, 'Run a third daily game?');
  assert.equal(decisions.decisions.at(-1).proposedBy, 'growth lead');
  assert.deepEqual(calls.inbox.map((i) => [i.kind, i.division, i.title]), [['decision', 'marketing', `Marketing ${decisions.decisions.at(-1).id}: Run a third daily game?`]], 'one inbox item per new decision');
  assert.equal(calls.records.length, 1);
  assert.equal(calls.records[0].status, 'ok');
  assert.match(calls.records[0].summary, /^In the weekly marketing run the growth lead and the ads planner reviewed the week, 2 new tickets went to the pipeline and 1 new question is in your inbox; \d+ decisions in docs\/marketing\/owner-decisions\.md still wait for you/);
  assert.deepEqual(calls.records[0].record.items.map((x) => x.ref), ['t-20261207-card-1', 't-20261207-card-2']);
  for (const r of calls.records) assert.equal(/secret phrase|\b400\b|clicks/.test(JSON.stringify(r)), false);
  assert.equal(calls.cards.some((c) => 'evidence' in c), false);
  const report = readFileSync(path.join(sb.root, 'docs', 'marketing', 'reports', '2026-12-07.md'), 'utf8');
  const owner = readFileSync(path.join(sb.root, 'docs', 'marketing', 'owner-decisions.md'), 'utf8');
  for (const text of [report, owner, calls.logs.join('\n')]) {
    assert.equal(text.includes('secret phrase'), false);
    assert.equal(/\b(40|400|2|9)\b clicks|impressions/.test(text), false);
  }
  assert.match(report, /Share first\./);
  assert.equal(report.includes('300 clicks'), false);
  assert.match(owner, /MARKETING_DATABASE_URL/, 'the missing product source is an owner setup item');
  const digest = readFileSync(path.join(r.runDir, 'digest.md'), 'utf8');
  assert.match(digest, /nba wordle secret phrase/, 'the private digest has the queries');
  const state = JSON.parse(readFileSync(path.join(sb.home, 'marketing', 'state.json'), 'utf8'));
  assert.equal(state.runs.at(-1).status, 'ok');
  assert.equal(state.memory.lastLead, new Date(NOW).toISOString());
  assert.equal(JSON.stringify(state).includes('/wordle'), false, 'no page path in the public state');

  // Same week again: done, skipped, nothing called.
  const again = deps(sb);
  assert.equal((await runWeekly(opts(sb.home), again.d)).skipped, true);
  assert.equal(again.calls.agents.length, 0);
  // Forced the same week with the board now holding the cards: quiet, no agent, nothing filed beyond the cap.
  const forced = deps(sb, { cards: calls.cards.map((c, i) => ({ source: c.source, status: 'To Do', created: new Date(NOW - i * 1000).toISOString() })) });
  const r2 = await runWeekly(opts(sb.home, { force: true }), forced.d);
  assert.equal(r2.code, 0);
  assert.deepEqual(forced.calls.agents, [], 'a quiet week runs no model');
  assert.deepEqual(forced.calls.cards, []);
});

test('a failed agent keeps its wake-up keys, so next week asks again', async () => {
  const sb = sandbox();
  const { d } = deps(sb, { agentFails: true });
  await runWeekly(opts(sb.home), d);
  const state = JSON.parse(readFileSync(path.join(sb.home, 'marketing', 'state.json'), 'utf8'));
  assert.equal(state.memory.lastLead, null);
  assert.deepEqual(state.memory.flagKeys, []);
});

test('dry run: nothing written to the repo or the state, cards only printed', async () => {
  const sb = sandbox();
  const { d, calls } = deps(sb, { dry: true });
  const r = await runWeekly(opts(sb.home, { dryRun: true, agents: false }), d);
  assert.equal(r.code, 0);
  assert.equal(existsSync(path.join(sb.root, 'docs', 'marketing', 'reports')), false);
  assert.equal(existsSync(path.join(sb.root, 'docs', 'marketing', 'owner-decisions.md')), false);
  assert.ok(existsSync(path.join(r.runDir, 'owner-decisions.md')));
  assert.ok(existsSync(path.join(r.runDir, 'report.md')));
  assert.deepEqual(calls.cards, []);
  assert.deepEqual([calls.inbox, calls.records], [[], []], 'a dry run writes no inbox item and no record');
  assert.equal(existsSync(path.join(sb.home, 'marketing', 'state.json')), false);
  assert.match(readFileSync(path.join(r.runDir, 'report.md'), 'utf8'), /lead: off \(--agents off\)/);
});

test('without the board nothing is filed (no dedupe possible) and the owner list says so', async () => {
  const sb = sandbox();
  const { d, calls } = deps(sb, { noBoard: true });
  const r = await runWeekly(opts(sb.home, { agents: false }), d);
  assert.equal(r.code, 0);
  assert.deepEqual(calls.cards, []);
  assert.match(readFileSync(path.join(sb.root, 'docs', 'marketing', 'owner-decisions.md'), 'utf8'), /the board \(the branch team-state\) could not be read/);
});

test('busy lease: skipped, no record (another run of this week writes it)', async () => {
  const sb = sandbox();
  const { d, calls } = deps(sb);
  d.state = { acquire: () => 'busy', read: () => assert.fail(), release: () => assert.fail() };
  assert.deepEqual((await runWeekly(opts(sb.home), d)).skipped, true);
  assert.deepEqual(calls.records, []);
});

test('a run that crashes still leaves a failed record', async () => {
  const sb = sandbox();
  const { d, calls } = deps(sb);
  d.seo = () => { throw new Error('x'); };
  d.product = () => { throw new Error('product exploded'); };
  const r = await runWeekly(opts(sb.home, { agents: false }), d);
  assert.equal(r.code, 1);
  assert.equal(calls.records.length, 1);
  assert.equal(calls.records[0].status, 'failed');
  assert.match(calls.records[0].summary, /stopped with an error/);
});

test('screenDocs reverts a public file with a private figure; admitNewTickets caps new tickets per run', () => {
  const sb = sandbox();
  const f = 'docs/marketing/strategy.md';
  writeFileSync(path.join(sb.root, f), 'We had 1200 impressions.');
  writeFileSync(path.join(sb.root, 'docs/marketing/ok.md'), 'Fine.');
  const reverted = [];
  const r = screenDocs({ root: sb.root, changed: [f, 'docs/marketing/ok.md'], privateTerms: [], revert: (x) => reverted.push(x) });
  assert.deepEqual([r.reverted, reverted], [[f], [f]]);
  const dir = path.join(sb.root, 'docs', 'marketing', 'tickets');
  const pre = new Set(readdirSync(dir).map((x) => x.replace(/\.md$/, '')));
  for (let i = 0; i < 5; i++) writeFileSync(path.join(dir, `mkt-n${i}.md`), ticketText({ id: `mkt-n${i}`, rank: 20 + i }));
  const after = admitNewTickets({ dir, preIds: pre, privateTerms: [], max: 3 });
  assert.equal(after.filter((t) => t.id.startsWith('mkt-n')).length, 3);
});

test('status: the workflow gate', () => {
  const lines = [];
  statusCmd({ event: 'schedule', now: NOW, force: false }, { log: (l) => lines.push(l), readDoc: () => ({ lease: null, runs: [{ status: 'ok', startedAt: '2026-12-07T08:00:00Z' }] }) });
  assert.ok(lines.includes('run=false'));
  lines.length = 0;
  statusCmd({ event: 'schedule', now: NOW }, { log: (l) => lines.push(l), readDoc: () => { throw new Error('offline'); } });
  assert.ok(lines.includes('run=true'));
});

test('arguments', () => {
  assert.equal(parseArgs(['--dry-run', '--product', 'local', '--lead']).dispatch.lead, true);
  assert.throws(() => parseArgs(['--notion', 'live']), /unknown argument/);
  assert.throws(() => parseArgs(['--board', 'maybe']));
  assert.deepEqual([parseArgs(['--board', 'dry', '--record', 'off']).board, parseArgs(['--record', 'off']).record], ['dry', false]);
  assert.equal(parseArgs(['status', '--github-output']).cmd, 'status');
});
