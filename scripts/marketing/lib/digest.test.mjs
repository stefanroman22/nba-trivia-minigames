import assert from 'node:assert/strict';
import { test } from 'node:test';
import { privateDigest, publicLines, publicReport, statusLine } from './digest.mjs';

const signals = { analyst: [], lead: ['new Search Console flag: /wordle|striking'], ads: [], strategist: [], measureIds: [], verifyIds: [] };
const gsc = {
  trend: { lastDate: '2026-12-05', weeks: [{ from: '2026-11-29', to: '2026-12-05', clicks: 4321, impressions: 98765, ctr: 4.37, position: 11.2 }],
    windows: { last7: { clicks: 4321, impressions: 98765, ctr: 4.37, position: 11.2 } }, pages: [{ path: '/wordle', last28: { clicks: 4321, impressions: 98765, ctr: 4.37, position: 11.2 }, prev28: { clicks: 1, impressions: 2 } }] },
  flags: { '/wordle': { flags: ['striking'], primary: 'nba wordle', impressions: 98765, clicks: 4321, position: 11.2, queries: [{ query: 'secret query phrase', impressions: 777, clicks: 5, position: 9 }] } },
  rowCount: 1, country: [], device: [], queryDays: 90,
};
const product = {
  source: 'postgres', excluded: { staffAccounts: 1 }, weeks: ['2026-11-30'],
  plays: { perWeek: [5555], guestPerWeek: [3333], signedInPlayersPerWeek: [222], byGame: [{ game: 'wordle', last7: 5555, prev7: 1, last28: 2, prev28: 3 }], byMode: { single: { last7: 5555, prev7: 0, last28: 0, prev28: 0 } }, daily: { wordle: { last7: 5555, prev7: 0 } } },
  signups: { perWeek: [44], googlePerWeek: [33] }, activePlayersPerWeek: [222],
  retention: { cohortFrom: '2026-11-02', cohortTo: '2026-11-30', cohort: 66, d1: 0.25, d7: 0.1, week1: 0.3 },
  feedback: { last7: 1, last28: 2, ratingAvg28: 4.5, ratings28: {}, open: 0 }, reports: { last28: 0, byGame: [] }, events: null,
};
const sources = { gsc: { ok: true }, product: { ok: true, note: 'postgres via marketing' }, notion: { ok: false, note: 'no NOTION_TOKEN', publicNote: 'not readable' } };
const decisions = { decisions: [{ id: 'D5', status: 'open', question: 'Share format?' }] };
const plan = { entries: [{ id: 'mkt-share-daily', rank: 1, gate: 'owner', decisions: ['D5'], action: 'owner', why: 'waits for D5' }], filedThisWeek: 0, open: 0 };

test('the private digest holds the numbers and the queries the agents judge from', () => {
  const t = privateDigest({ runId: 'r1', now: Date.parse('2026-12-07T10:00:00Z'), weekStart: Date.parse('2026-12-06T23:00:00Z'), site: 'https://swishquest.com', sources, signals, gsc, seo: null, product, plan, caps: { cardsPerWeek: 2, openMax: 3 }, decisions });
  for (const s of ['98765', 'secret query phrase', '5555', 'D1 25 %', 'mkt-share-daily', 'PRIVATE']) assert.ok(t.includes(s), s);
});

test('the public report and the status line hold no traffic number and no query', () => {
  const x = { runId: 'r1', now: Date.parse('2026-12-07T10:00:00Z'), sources, signals, agents: { lead: 'ran' }, lead: ['Share first: the daily games have no way to share.'], plan, filed: [], decisions };
  const r = publicReport(x);
  const line = statusLine({ ...x, openDecisions: 1 });
  for (const text of [r, line]) {
    for (const s of ['98765', '4321', '5555', '3333', 'secret query', '/wordle|striking', 'no NOTION_TOKEN']) assert.equal(text.includes(s), false, s);
  }
  assert.match(r, /lead: ran \(new Search Console flag\)/);
  assert.match(r, /waiting on the owner: mkt-share-daily \(D5\)/);
  assert.match(r, /notion: missing \(not readable\)/);
});

test('the lead\'s public lines: numbers and private queries dropped, at most six', () => {
  const r = publicLines(['Fine line.', 'We got 120 clicks on wordle.', 'Mentions secret query phrase here.', 'Page grew by 1234 visits.', '', 'a', 'b', 'c', 'd'], ['secret query phrase']);
  assert.deepEqual(r.ok, ['Fine line.', 'a']);
  assert.equal(r.dropped, 3);
});
