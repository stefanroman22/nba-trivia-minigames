// node --test scripts/security/run.test.mjs — the weekly run's filing step (run.mjs fileWeekly): advisory first, then the
// ticket; fail closed. Nothing reaches GitHub or the board: `create` and `createCard` are fakes.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileWeekly } from './run.mjs';
import { advisoryTokenItem, ownerItem, weeklyRecord } from './lib/report.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/weekly-sample.json', import.meta.url), 'utf8')).findings;
const tmp = mkdtempSync(path.join(os.tmpdir(), 'security-run-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const opts = { date: '2026-12-09', runId: 'r1', tmp, print: () => {} };

test('fail closed: the advisory cannot be created → no board write, partial run, token and revoke questions', () => {
  let cards = 0;
  const r = fileWeekly(fixture, { ...opts, boardMode: 'live', token: null, create: () => { throw new Error('no SECURITY_ADVISORY_TOKEN'); }, createCard: () => { cards++; return 't-x'; } });
  assert.equal(cards, 0, 'createCard is never called');
  assert.deepEqual(r, { ticket: null, advisories: [], noAdvisory: true, refused: null });
  assert.equal(weeklyRecord({ fresh: fixture, ticket: r.ticket, noAdvisory: r.noAdvisory }).status, 'partial');
  assert.match(advisoryTokenItem(fixture, { refused: r.refused }).title, /^Create a token/);
  assert.ok(ownerItem(fixture, { advisories: r.advisories }), 'the leaked credential still reaches the owner');
});

test('fail closed after a first advisory: no ticket, the token refusal is kept for the owner (gh line only)', () => {
  let n = 0, cards = 0;
  const create = () => { if (n++) throw new Error('advisory not created: gh: Bad credentials (HTTP 401)'); return { id: 'GHSA-2345-6789-cfgh', url: '' }; };
  // two advisories: force a split with many findings
  const many = Array.from({ length: 400 }, (_, i) => ({ ...fixture[3], fingerprint: `f${i}`, title: `T${i}`, fix: [`Step ${i} for \`backend/x${i}.py\` ${'x'.repeat(200)}`] }));
  const r = fileWeekly(many, { ...opts, boardMode: 'backlog', token: 'tok', create, createCard: () => { cards++; return 't-x'; } });
  assert.equal(cards, 0);
  assert.equal(r.noAdvisory, true);
  assert.equal(r.refused, 'gh: Bad credentials (HTTP 401)');
  const notDraft = fileWeekly(fixture, { ...opts, boardMode: 'live', token: 'tok', create: () => { throw new Error('advisory not a draft'); }, createCard: () => assert.fail('no ticket') });
  assert.equal(notDraft.noAdvisory, true);
  assert.equal(notDraft.refused, null, 'not a refusal of the token');
});

test('advisories created → one ticket naming them, no detail in its body', () => {
  let meta = null, body = '';
  const r = fileWeekly(fixture, { ...opts, boardMode: 'live', token: 'tok', create: (p) => { assert.equal('state' in p, false); return { id: 'GHSA-2345-6789-cfgh', url: '' }; },
    createCard: (m, file) => { meta = m; body = readFileSync(file, 'utf8'); return 't-20261209-security'; } });
  assert.equal(r.ticket, 't-20261209-security');
  assert.equal(meta.target, 'dev');
  assert.match(body, /^Security advisory \(private\): GHSA-2345-6789-cfgh$/m);
  for (const f of fixture) assert.ok(!body.includes(f.file) && !body.includes(f.title), f.file);
});

test('dry: prints the ticket, then the advisory; files only below the first advisory line; nothing created', () => {
  const out = [], saved = process.env.GITHUB_ACTIONS;
  delete process.env.GITHUB_ACTIONS; // in Actions the advisory text is not printed (tested below)
  const r = fileWeekly(fixture, { ...opts, boardMode: 'dry', create: () => assert.fail('no advisory in a dry run'), createCard: () => assert.fail('no ticket in a dry run'), print: (s) => out.push(s) });
  assert.equal(r.ticket, null);
  const text = out.join('\n');
  const cut = text.indexOf('security: DRY advisory 1 of 1');
  assert.ok(text.startsWith('security: DRY public ticket') && cut > 0);
  assert.doesNotMatch(text.slice(0, cut), /backend\/|\.env\b/);
  assert.match(text.slice(cut), /backend\/users\/views\.py:10/);
  process.env.GITHUB_ACTIONS = 'true';
  const pub = [];
  fileWeekly(fixture, { ...opts, boardMode: 'dry', print: (s) => pub.push(s) });
  if (saved === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = saved;
  assert.doesNotMatch(pub.join('\n'), /backend\/|\.env\b|Sample:/);
  assert.match(pub.join('\n'), /not printed in a public log/);
});
