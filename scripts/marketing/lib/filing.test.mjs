import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { capsFor, cardsByTicket, fileCards, planFiling } from './filing.mjs';
import { parseTicket } from './tickets.mjs';
import { ticketText } from '../fixtures/tickets.mjs';

const T = (o) => parseTicket(ticketText(o), `docs/marketing/tickets/${o.id}.md`);
const tiers = [{ minWeeklyClicks: 0, cardsPerWeek: 2, openMax: 3 }, { minWeeklyClicks: 500, cardsPerWeek: 3, openMax: 4 }];
const WEEK = Date.parse('2026-12-07T00:00:00+01:00');
const card = (id, status, created = '2026-11-01T10:00:00Z') => ({ id: `c-${id}`, status, created, source: `marketing fp:[${id}] run:r0`, title: id });
const decisions = { decisions: [{ id: 'D1', question: 'q1', status: 'approved' }, { id: 'D2', question: 'q2', status: 'open' }, { id: 'D3', question: 'q3', status: 'declined' }] };

test('caps by weekly clicks; no data = the first tier', () => {
  assert.deepEqual(capsFor(tiers, null), { cardsPerWeek: 2, openMax: 3, minWeeklyClicks: 0 });
  assert.equal(capsFor(tiers, 499).cardsPerWeek, 2);
  assert.equal(capsFor(tiers, 500).cardsPerWeek, 3);
});

test('newest card per ticket; non-marketing cards ignored', () => {
  const m = cardsByTicket([card('mkt-a', 'Done', '2026-10-01'), card('mkt-a', 'To Do', '2026-12-01'), { source: 'seo-check fp:[OP-01]' }]);
  assert.equal(m.size, 1);
  assert.equal(m.get('mkt-a').status, 'To Do');
});

test('the plan: dedupe, owner gate, declined, after, cap; the lead orders', () => {
  const tickets = [
    T({ id: 'mkt-a', rank: 1 }),
    T({ id: 'mkt-b', rank: 2, gate: 'owner', decision: 'D2' }),
    T({ id: 'mkt-c', rank: 3, gate: 'owner', decision: 'D3' }),
    T({ id: 'mkt-d', rank: 4, after: 'mkt-a@Done' }),
    T({ id: 'mkt-e', rank: 5, gate: 'owner', decision: 'D1' }),
    T({ id: 'mkt-f', rank: 6 }),
    T({ id: 'mkt-g', rank: 7 }),
  ];
  const cards = [card('mkt-a', 'In progress')];
  const p = planFiling({ tickets, decisions, cards, caps: capsFor(tiers, 0), weekStart: WEEK, order: ['mkt-g'] });
  const by = Object.fromEntries(p.entries.map((e) => [e.id, e.action]));
  assert.deepEqual(by, { 'mkt-a': 'on-board', 'mkt-b': 'owner', 'mkt-c': 'declined', 'mkt-d': 'waiting', 'mkt-e': 'file', 'mkt-f': 'cap', 'mkt-g': 'file' });
  assert.equal(p.entries[0].id, 'mkt-g', 'the lead\'s order first');
  assert.equal(p.open, 1);
});

test('the weekly cap counts cards created since Monday; the open cap counts To Do and In progress', () => {
  const tickets = [T({ id: 'mkt-x', rank: 1 }), T({ id: 'mkt-y', rank: 2 })];
  const thisWeek = [card('mkt-p', 'Done', '2026-12-07T08:00:00Z'), card('mkt-q', 'QA', '2026-12-07T09:00:00Z')];
  assert.equal(planFiling({ tickets, decisions, cards: thisWeek, caps: capsFor(tiers, 0), weekStart: WEEK }).entries.filter((e) => e.action === 'file').length, 0);
  const open = [card('mkt-p', 'To Do'), card('mkt-q', 'To Do'), card('mkt-r', 'In progress')];
  assert.equal(planFiling({ tickets, decisions, cards: open, caps: capsFor(tiers, 0), weekStart: WEEK }).entries.filter((e) => e.action === 'file').length, 0);
  const last = planFiling({ tickets, decisions, cards: [card('mkt-p', 'Done', '2026-12-06T22:00:00Z')], caps: capsFor(tiers, 0), weekStart: WEEK });
  assert.equal(last.entries.filter((e) => e.action === 'file').length, 2, 'Sunday evening (Paris) belongs to last week');
});

test('an invalid or privacy-failing ticket is never filed', () => {
  const t = T({ id: 'mkt-z', rank: 1, extra: ' It had 900 clicks.' });
  const p = planFiling({ tickets: [t], decisions, cards: [], caps: capsFor(tiers, 0), weekStart: WEEK });
  assert.equal(p.entries[0].action, 'invalid');
});

test('filing: the ticket carries Source and Target-less meta, never the private evidence (the board is public); dry run and errors', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mkt-filing-'));
  mkdirSync(path.join(dir, 'evidence'));
  writeFileSync(path.join(dir, 'evidence', 'mkt-a.md'), 'PRIVATE evidence line');
  const tickets = [T({ id: 'mkt-a', rank: 1 }), T({ id: 'mkt-b', rank: 2 })];
  const plan = planFiling({ tickets, decisions, cards: [], caps: capsFor(tiers, 0), weekStart: WEEK });
  const calls = [];
  const logs = [];
  const client = { createCard: (m, f) => { calls.push({ m, body: readFileSync(f, 'utf8') }); if (m.source.includes('mkt-b')) throw new Error('board.mjs create-card failed'); return 't-20261207-mkt-a'; } };
  const r = fileCards(plan, { tickets, client, runId: 'r1', workDir: path.join(dir, 'cards'), evidenceDir: path.join(dir, 'evidence'), log: (l) => logs.push(l) });
  assert.deepEqual(r.map((x) => x.action), ['card', 'error']);
  assert.deepEqual(calls[0].m, { title: '[marketing] A test ticket', category: 'frontend', priority: 'P2', difficulty: 'standard', source: 'marketing fp:[mkt-a] run:r1' });
  assert.equal(calls[0].body.includes('PRIVATE evidence'), false, 'the evidence stays in the run dir');
  assert.match(calls[0].body, /Filed by the marketing team \(run r1\)/);
  assert.equal(logs.join('\n').includes('PRIVATE evidence'), false, 'never logged either');
  assert.deepEqual(r[0], { id: 'mkt-a', title: '[marketing] A test ticket', action: 'card', cardId: 't-20261207-mkt-a' });
  const dry = fileCards(plan, { tickets, client: { createCard: () => assert.fail('no call in a dry run') }, runId: 'r1', workDir: dir, dryRun: true, log: () => {} });
  assert.deepEqual(dry.map((x) => x.action), ['dry', 'dry']);
});
