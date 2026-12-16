import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datePageRows } from '../fixtures/gsc.mjs';
import { breakdown, flagKeys, pageMoves, privateTermsOf, pullSearchConsole, queries, trend } from './gsc.mjs';

const U = 'https://swishquest.com';
test('trend: windows end on the last day with data, weekly blocks oldest first, pages compared 28 vs 28', () => {
  const rows = datePageRows(91, ['/wordle', '/contexto'], (p, k) => (p === '/wordle' ? [1, 10, 9] : [0, k < 28 ? 4 : 1, 15]));
  const t = trend(rows);
  assert.equal(t.lastDate, '2026-12-05');
  assert.deepEqual(t.windows.last7, { clicks: 7, impressions: 98, ctr: 7.14, position: 10.7 });
  assert.equal(t.windows.last28.impressions, 28 * 14);
  assert.equal(t.weeks.at(-1).to, '2026-12-05');
  assert.equal(t.weeks.at(-1).from, '2026-11-29');
  assert.equal(t.weeks.length, 13);
  const c = t.pages.find((p) => p.path === '/contexto');
  assert.deepEqual([c.last28.impressions, c.prev28.impressions], [112, 28]);
  assert.deepEqual(trend([]), { lastDate: null, weeks: [], windows: null, pages: [] });
});

test('page moves: direction only, small pages ignored', () => {
  const pages = [
    { path: '/a', last28: { impressions: 120 }, prev28: { impressions: 40 } },
    { path: '/b', last28: { impressions: 20 }, prev28: { impressions: 50 } },
    { path: '/c', last28: { impressions: 10 }, prev28: { impressions: 2 } },
    { path: '/d', last28: { impressions: 100 }, prev28: { impressions: 90 } },
  ];
  assert.deepEqual(pageMoves(pages, { minImpressions: 30, ratio: 0.5 }), [{ path: '/a', direction: 'up' }, { path: '/b', direction: 'down' }]);
});

test('queries: OP-11 view, lower-case terms, flag keys; private terms skip one-word and keyword-map phrases', () => {
  const rows = [
    { keys: [`${U}/wordle`, 'NBA Wordle'], clicks: 1, impressions: 80, ctr: 0.01, position: 12 },
    { keys: [`${U}/wordle`, 'nba wordle answer today'], clicks: 0, impressions: 40, ctr: 0, position: 14 },
    { keys: [`${U}/contexto`, 'contexto'], clicks: 3, impressions: 10, ctr: 0.3, position: 3 },
  ];
  const q = queries(rows, { '/wordle': { primary: 'nba wordle', related: [] } });
  assert.equal(q.rowCount, 3);
  // Position 12.7 is past the top-10 low-ctr rule (and /contexto is alone in its band): striking only.
  assert.deepEqual(q.flags['/wordle'].flags, ['striking']);
  assert.ok(flagKeys(q.flags).every((k) => /^\/[\w-]*\|[\w-]+$/.test(k)));
  assert.deepEqual(privateTermsOf(q.terms, { '/wordle': { primary: 'nba wordle', related: [] } }), ['nba wordle answer today']);
});

test('breakdown: largest first, capped', () => {
  const rows = [{ keys: ['fra'], clicks: 1, impressions: 5 }, { keys: ['usa'], clicks: 2, impressions: 50 }, { keys: ['rou'], clicks: 0, impressions: 9 }];
  assert.deepEqual(breakdown(rows, 2).map((r) => r.key), ['usa', 'rou']);
});

test('pull: four reports; one failing report does not stop the others', async () => {
  const seen = [];
  const client = { analytics: async (o) => { seen.push(`${o.days}:${o.dimensions.join(',')}`); if (o.dimensions[0] === 'country') throw new Error('quota\nmore'); return [{ keys: ['x'] }]; } };
  const r = await pullSearchConsole(client, { trendDays: 91, queryDays: 90, breakdownDays: 28 });
  assert.deepEqual(seen, ['91:date,page', '90:page,query', '28:country', '28:device']);
  assert.deepEqual(r.country, { error: 'quota' });
  assert.equal(r.device.rows.length, 1);
});
