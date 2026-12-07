import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseTicket } from './tickets.mjs';
import { ticketText } from '../fixtures/tickets.mjs';
import { bandOf, computeSignals, keyHash, publicReason, readinessInputs, visitsProxy } from './signals.mjs';
import { emptyMemory } from './state.mjs';

const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-07T10:00:00Z');
const KEY = 'test-key';
const gscOf = ({ flags = {}, pages = [], last28 = 0 } = {}) => ({ trend: { windows: { last28: { clicks: last28 } }, pages }, flags, rowCount: 10 });
const base = (o = {}) => ({ now: NOW, config, memory: emptyMemory(), gsc: null, product: null, tickets: [], decisions: { decisions: [] }, cards: [], plan: null, sources: {}, dispatch: {}, readiness: {}, hashKey: KEY, ...o });
/** A memory as a previous week's run left it (signals' own output), so the next run is "quiet". */
const settled = (o = {}) => {
  const first = computeSignals(base(o));
  return { ...first.memory, lastLead: '2026-12-01T10:00:00Z', lastAds: '2026-12-01T10:00:00Z', lastStrategy: null };
};

test('first run: the lead and the ads planner wake up, the strategist does not', () => {
  const s = computeSignals(base());
  assert.deepEqual(s.lead, ['first run']);
  assert.deepEqual(s.ads, ['first review']);
  assert.deepEqual(s.strategist, []);
  assert.deepEqual(s.analyst, []);
});

test('a quiet week wakes nobody', () => {
  const o = { gsc: gscOf({ flags: { '/wordle': { flags: ['striking'] } } }), sources: { gsc: true, product: true } };
  const s = computeSignals(base({ ...o, memory: settled(o) }));
  assert.deepEqual([s.lead, s.analyst, s.ads, s.strategist], [[], [], [], []]);
});

test('a new Search Console flag and a page move wake the lead; the state keeps them only as keyed hashes', () => {
  const memory = settled({ gsc: gscOf() });
  const pages = [{ path: '/wordle', last28: { impressions: 200 }, prev28: { impressions: 60 } }];
  const s = computeSignals(base({ memory, gsc: gscOf({ flags: { '/wordle': { flags: ['low-ctr'] } }, pages }) }));
  assert.ok(s.lead.some((r) => r === 'new Search Console flag: /wordle|low-ctr'));
  assert.ok(s.lead.some((r) => r === 'page moved: /wordle|up'));
  assert.deepEqual(s.memory.flagKeys, [keyHash('/wordle|low-ctr', KEY)]);
  assert.equal(JSON.stringify(s.memory).includes('/wordle'), false, 'no path in the stored memory');
  assert.equal(publicReason('page moved: /wordle|up'), 'page moved');
});

test('measurement is due 28 days after the card was first seen Done; tracking tickets wake the analyst', () => {
  const t1 = parseTicket(ticketText({ id: 'mkt-a' }), 'a.md');
  const t2 = { ...parseTicket(ticketText({ id: 'mkt-t' }), 't.md'), kind: 'tracking' };
  const cards = [{ source: 'marketing fp:[mkt-a] run:r', status: 'Done', created: '2026-10-01' }, { source: 'marketing fp:[mkt-t] run:r', status: 'QA', created: '2026-11-01' }];
  const memory = { ...settled(), doneSeen: { 'mkt-a': '2026-11-01' } };
  const s = computeSignals(base({ memory, tickets: [t1, t2], cards }));
  assert.deepEqual(s.measureIds, ['mkt-a']);
  assert.ok(s.lead.includes('measurement due: mkt-a'));
  assert.deepEqual(s.verifyIds, ['mkt-t']);
  const later = computeSignals(base({ memory: { ...memory, measured: ['mkt-a'], verified: ['mkt-t'] }, tickets: [t1, t2], cards }));
  assert.deepEqual([later.measureIds, later.verifyIds], [[], []]);
  const fresh = computeSignals(base({ memory: settled(), tickets: [t1], cards }));
  assert.equal(fresh.memory.doneSeen['mkt-a'], '2026-12-07', 'the clock starts the first run that sees Done');
});

test('a decision change, a new live source and a feedback spike wake the lead', () => {
  const memory = { ...settled(), decisions: { D1: 'open' }, sources: { gsc: false, product: true } };
  const s = computeSignals(base({ memory, decisions: { decisions: [{ id: 'D1', status: 'approved' }] }, sources: { gsc: true, product: true }, product: { feedback: { last7: 9 } } }));
  assert.ok(s.lead.includes('decision changed: D1 approved'));
  assert.ok(s.lead.includes('data source live: gsc'));
  assert.ok(s.lead.includes('feedback spike'));
});

test('the strategist wakes on a band change, not more often than its interval', () => {
  const memory = { ...settled(), trafficBand: keyHash('band:0', KEY) };
  const up = computeSignals(base({ memory, gsc: gscOf({ last28: 1500 }) }));
  assert.deepEqual(up.strategist, ['traffic band up']);
  assert.equal(up.memory.trafficBand, keyHash('band:1', KEY));
  const soon = computeSignals(base({ memory: { ...memory, lastStrategy: '2026-11-20T00:00:00Z' }, gsc: gscOf({ last28: 1500 }) }));
  assert.deepEqual(soon.strategist, []);
  assert.deepEqual(computeSignals(base({ dispatch: { strategy: true } })).strategist, ['dispatch']);
});

test('the ads planner wakes when its inputs change or after its interval', () => {
  const memory = settled({ readiness: { band: '0' } });
  assert.deepEqual(computeSignals(base({ memory, readiness: { band: '0' } })).ads, []);
  assert.deepEqual(computeSignals(base({ memory, readiness: { band: '1' } })).ads, ['readiness inputs changed']);
  assert.deepEqual(computeSignals(base({ memory: { ...memory, lastAds: '2026-08-01T00:00:00Z' }, readiness: { band: '0' } })).ads, ['91 days since the last review']);
});

test('visits proxy, bands and readiness inputs', () => {
  assert.equal(visitsProxy({ gsc: gscOf({ last28: 100 }), product: { plays: { byGame: [{ last28: 300 }, { last28: 100 }] } } }, { gamesPerSession: 2 }), 200);
  assert.equal(bandOf(999, [0, 1000, 10000]), 0);
  assert.equal(bandOf(10000, [0, 1000, 10000]), 2);
  const r = readinessInputs({ band: 1, tickets: [{ id: 'mkt-ads-x', kind: 'ads' }, { id: 'mkt-g', kind: 'growth' }], cards: [], decisions: { decisions: [{ id: 'D9', question: 'Approve the ad placement map', status: 'open' }, { id: 'D5', question: 'share', status: 'open' }] } });
  assert.deepEqual(r, { band: '1', tickets: { 'mkt-ads-x': 'not shipped' }, decisions: { D9: 'open' } });
});
