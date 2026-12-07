// The smaller modules: state, owner list, SEO summary, agents, product.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { agentEnv, claudeArgs, claudeFeatures, outcome, rolePrompt } from './agents.mjs';
import { ownerList } from './owner-list.mjs';
import { productEnv, readProduct } from './product.mjs';
import { doNowCount, seoSummary } from './seo-state.mjs';
import { STATE_FILE, cleanMemory, gatePlan, readState, runStatus, stateStore } from './state.mjs';

const NOW = Date.parse('2026-12-09T10:00:00Z'); // a Wednesday

test('state: defaults, one ok run per Paris week, busy while another lease lives', () => {
  const empty = readState({});
  assert.deepEqual([empty.lease, empty.runs, empty.memory.flagKeys], [null, [], []]);
  const doc = readState({ [STATE_FILE]: JSON.stringify({ runs: [{ holder: 'a', status: 'ok', startedAt: '2026-12-07T09:00:00Z' }] }) });
  assert.equal(runStatus(doc, { now: NOW }).status, 'done');
  assert.equal(runStatus(doc, { now: NOW, force: true }).status, 'free');
  assert.equal(runStatus(readState({ [STATE_FILE]: JSON.stringify({ runs: [{ status: 'ok', startedAt: '2026-12-06T22:00:00Z' }] }) }), { now: NOW }).status, 'free', 'Sunday 23:00 Paris was last week');
  assert.equal(runStatus(readState({ [STATE_FILE]: JSON.stringify({ lease: { holder: 'b', until: '2026-12-09T11:00:00Z' } }) }), { now: NOW, holder: 'a' }).status, 'busy');
  const plan = gatePlan({ event: 'schedule', now: NOW, doc });
  assert.equal(plan.run, false);
  assert.equal(gatePlan({ event: 'schedule', now: NOW, doc: null }).run, true);
});

test('state: cleanMemory keeps only known keys and no numbers as numbers', () => {
  const m = cleanMemory({ lastLead: '2026-12-01', flagKeys: ['b', 'a', 'a'], sources: { gsc: true }, clicks: 999, doneSeen: { 'mkt-a': '2026-11-01' } });
  assert.equal('clicks' in m, false);
  assert.deepEqual(m.flagKeys, ['a', 'b']);
  assert.deepEqual(m.sources, { gsc: true });
});

test('state: the local store writes runs and memory, and a dry run writes nothing', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mkt-state-'));
  const dry = stateStore({ home, holder: 'h', dryRun: true, now: () => NOW });
  assert.equal(dry.release({ status: 'ok', summary: 's', memory: { lastLead: 'x' } }), false);
  const s = stateStore({ home, holder: 'h', now: () => NOW });
  assert.equal(s.acquire(), 'acquired');
  s.release({ status: 'ok', summary: 's', memory: { lastLead: '2026-12-09T10:00:00.000Z' } });
  assert.equal(s.read().memory.lastLead, '2026-12-09T10:00:00.000Z');
  assert.equal(s.acquire(), 'done');
  s.release({ status: 'failed', summary: 'x' });
  assert.equal(s.read().memory.lastLead, '2026-12-09T10:00:00.000Z', 'a release without memory keeps it');
});

test('owner list: open decisions with the tickets waiting on them, missing setup, answered ones', () => {
  const t = ownerList({
    decisions: { decisions: [{ id: 'D5', question: 'Share format?', why: 'w', cost: 'none', status: 'open' }, { id: 'D8', question: 'No GA4?', status: 'approved', answeredOn: '2026-12-08' }] },
    tickets: [{ id: 'mkt-share-daily', decisions: ['D5'] }], missing: ['product', 'gsc'], runId: 'r1', date: '2026-12-07',
  });
  assert.match(t, /### D5\. Share format\?/);
  assert.match(t, /Waiting on it: `mkt-share-daily`/);
  assert.match(t, /MARKETING_DATABASE_URL/);
  assert.match(t, /GOOGLE_SEO_CLIENT_ID/);
  assert.match(t, /D8 approved 2026-12-08/);
});

test('SEO summary and the owner-actions count', () => {
  assert.equal(doNowCount('# x\n\n## Do now\n\n- none\n'), 0);
  assert.equal(doNowCount('## Setup (once)\n\nOA-r-1\n\n## Do now\n\n### OA-20261207-1000-seo-2 Request indexing\n- [ ] OA-20261207-1000-seo-2\n### OA-20261207-1000-seo-3 x\n'), 2);
  const ledger = { urls: { a: { audit: { fail: [] }, gsc: { verdict: 'PASS' } }, b: { audit: { fail: ['IX-01'] }, gsc: { verdict: 'NEUTRAL' } }, c: { audit: {}, expectNoindex: true } }, history: [{ at: '2026-12-07', status: 'ok' }] };
  assert.deepEqual(seoSummary(ledger, ''), { urls: 2, indexed: 1, notIndexed: 1, auditFailing: 1, lastRunAt: '2026-12-07', lastRunStatus: 'ok', ownerActionsDoNow: 0 });
  assert.equal(seoSummary(null), null);
});

test('agents: no secret in the env; --agent/--effort only when the CLI knows them; prompt points at the agent file otherwise', () => {
  const env = agentEnv({ PATH: '/bin', DATABASE_URL: 'postgres://x', MARKETING_DATABASE_URL: 'y', DJANGO_SECRET_KEY: 'k', TEAM_STATE_TOKEN: 'n', GOOGLE_SEO_CLIENT_SECRET: 's', CHECKS_STATE_TOKEN: 't', CLAUDE_CODE_OAUTH_TOKEN: 'keep' });
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS', 'PATH']);
  const f = claudeFeatures('  --agent <agent>  ...\n  --effort <level>');
  assert.deepEqual(claudeArgs({ agent: 'marketing-growth-lead', model: 'opus', effort: 'medium', features: f }), ['--dangerously-skip-permissions', '--model', 'opus', '--agent', 'marketing-growth-lead', '--effort', 'medium', '-p']);
  const old = claudeFeatures('--model <model>');
  assert.deepEqual(claudeArgs({ agent: 'a', model: 'sonnet', effort: 'medium', features: old }), ['--dangerously-skip-permissions', '--model', 'sonnet', '-p']);
  assert.throws(() => claudeArgs({ agent: 'a', model: 'opus; rm', features: old }));
  assert.match(rolePrompt('lead', { agent: 'marketing-growth-lead', runDir: '/r', features: old, runId: 'r1', reasons: ['first run'] }), /read \.claude\/agents\/marketing-growth-lead\.md first/);
  assert.doesNotMatch(rolePrompt('lead', { agent: 'marketing-growth-lead', runDir: '/r', features: f, runId: 'r1' }), /read \.claude/);
  assert.equal(outcome({ status: 'done', code: 0 }, 5), 'ran');
  assert.equal(outcome({ status: 'timeout' }, 5), 'timed out after 5 s');
});

test('product: the URL goes to the child only, preferred from MARKETING_DATABASE_URL; failures never print it', () => {
  assert.equal(productEnv({}, 'auto'), null);
  assert.equal(productEnv({ DATABASE_URL: 'u' }, 'off'), null);
  const e = productEnv({ MARKETING_DATABASE_URL: 'postgres://ro', DATABASE_URL: 'postgres://rw', TEAM_STATE_TOKEN: 'n' }, 'auto');
  assert.equal(e.env.DATABASE_URL, 'postgres://ro');
  assert.equal(e.source, 'marketing');
  assert.equal('MARKETING_DATABASE_URL' in e.env || 'TEAM_STATE_TOKEN' in e.env, false);
  assert.equal(productEnv({}, 'local').source, 'local');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mkt-product-'));
  const out = path.join(dir, 'p.json');
  const failed = readProduct({ root: dir, env: { DATABASE_URL: 'postgres://user:pw@host/db' }, outFile: out, spawn: () => ({ status: 1, stderr: 'boom postgres://user:pw@host/db' }) });
  assert.equal(failed.ok, false);
  assert.equal(failed.why.includes('pw@host'), false);
  const ok = readProduct({ root: dir, env: { DATABASE_URL: 'x' }, outFile: out, spawn: (_, args, o) => { assert.equal(o.env.DATABASE_URL, 'x'); writeFileSync(args[2], '{"source":"postgres"}'); return { status: 0 }; } });
  assert.deepEqual([ok.ok, ok.data.source, ok.via], [true, 'postgres', 'database']);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).source, 'postgres');
});

test('state on a git store (checks-state): lease, release with memory, the week done, other files kept', async () => {
  const { spawnSync } = await import('node:child_process');
  const { storeGit } = await import('../../check-core/lib/state-store.mjs');
  const base = mkdtempSync(path.join(os.tmpdir(), 'mkt-store-'));
  const g = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
  g(base, 'init', '--quiet', '--bare', 'remote.git');
  g(base, 'init', '--quiet', 'work');
  const work = path.join(base, 'work');
  g(work, 'remote', 'add', 'origin', path.join(base, 'remote.git'));
  const env = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  Object.assign(process.env, env);
  const git = storeGit({ cwd: work, remote: 'origin', branch: 'checks-state' });
  const s = stateStore({ git, home: base, holder: 'cloud-1', now: () => NOW });
  assert.equal(s.acquire(), 'acquired');
  assert.equal(stateStore({ git, home: base, holder: 'cloud-2', now: () => NOW }).acquire(), 'busy');
  s.release({ status: 'ok', summary: 'quiet', memory: { lastLead: '2026-12-09T10:00:00.000Z', flagKeys: ['abc'] } });
  const doc = s.read();
  assert.equal(doc.lease, null);
  assert.equal(doc.runs.at(-1).status, 'ok');
  assert.deepEqual(doc.memory.flagKeys, ['abc']);
  assert.equal(stateStore({ git, home: base, holder: 'cloud-2', now: () => NOW }).acquire(), 'done');
  assert.ok(Object.keys(git.files(git.fetch())).includes('README.md'), 'the store README is kept');
});
