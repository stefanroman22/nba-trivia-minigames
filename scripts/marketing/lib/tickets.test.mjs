import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readDecisions } from './decisions.mjs';
import { ticketText } from '../fixtures/tickets.mjs';
import { cardBody, cardTitle, idFromSource, parseTicket, privacyErrors, readTickets, sourceOf, validateAll, validateTicket } from './tickets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TICKETS = path.join(ROOT, 'docs', 'marketing', 'tickets');

test('a well-formed ticket is valid and parses its front matter', () => {
  const t = parseTicket(ticketText({ gate: 'owner', decision: 'D1, D2', after: 'mkt-a@Done, mkt-b' }), 'x/mkt-test.md');
  assert.deepEqual(validateTicket(t), []);
  assert.deepEqual(t.decisions, ['D1', 'D2']);
  assert.deepEqual(t.after, [{ id: 'mkt-a', status: 'Done' }, { id: 'mkt-b', status: 'QA' }]);
  assert.equal(t.rank, 1);
});

test('format errors are named', () => {
  const bad = parseTicket(ticketText({ gate: 'owner', done: '- run it by hand' }).replace('## Scope', '## Plan'), 'x/bad.md');
  const e = validateTicket(bad).join('\n');
  assert.match(e, /gate owner needs decision/);
  assert.match(e, /sections must be exactly/);
  assert.match(e, /Done when needs at least one/);
  assert.match(validateTicket(parseTicket(ticketText({ extra: '\n```\ncode\n```' }))).join(), /no code fences/);
});

test('privacy: Search Console figures and private queries are refused, thresholds in words are not', () => {
  assert.equal(privacyErrors('the page got 340 impressions last month').length, 1);
  assert.equal(privacyErrors('its CTR is 1.2 %').length, 1);
  assert.equal(privacyErrors('average position 9.4').length, 1);
  assert.equal(privacyErrors('at least ten impressions, positions 8-20').length, 0);
  const t = parseTicket(ticketText({ extra: ' People search "nba wordle hint today".' }));
  assert.match(validateTicket(t, { privateTerms: ['nba wordle hint today'] }).join(), /private Search Console query/);
  assert.equal(validateTicket(t, { privateTerms: ['nba wordle hint today'] }).join().includes('hint today'), false, 'the error never repeats the query');
});

test('Source round trip and the card body', () => {
  assert.equal(sourceOf('mkt-share-daily', '20261207-1000-mkt'), 'marketing fp:[mkt-share-daily] run:20261207-1000-mkt');
  assert.equal(idFromSource('marketing fp:[mkt-share-daily] run:x'), 'mkt-share-daily');
  assert.equal(idFromSource('seo-check fp:[OP-01]'), null);
  const t = parseTicket(ticketText(), 'docs/marketing/tickets/mkt-test.md');
  const body = cardBody(t, { runId: 'r1', evidence: 'private numbers' });
  assert.ok(body.indexOf('Filed by the marketing team (run r1)') < body.indexOf('## Scope'));
  assert.equal(body.includes('private numbers') || body.includes('### Evidence'), false, 'the board is public: no evidence in a ticket');
  assert.equal(cardTitle(t), '[marketing] A test ticket');
});

test('the committed first batch is valid, ranked 1..n, and its decisions exist', () => {
  const tickets = readTickets(TICKETS);
  assert.ok(tickets.length >= 10);
  assert.deepEqual(validateAll(tickets), []);
  assert.deepEqual(tickets.map((t) => t.rank), tickets.map((_, i) => i + 1));
  const ids = new Set(readDecisions(path.join(ROOT, 'docs', 'marketing', 'decisions.json')).decisions.map((d) => d.id));
  for (const t of tickets) for (const d of t.decisions) assert.ok(ids.has(d), `${t.id} names ${d}`);
  for (const t of tickets.filter((x) => x.gate === 'owner')) assert.ok(t.decisions.length, t.id);
});
