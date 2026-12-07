import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decisionItem, privateDigest, publicLines, publicReport, runRecordOf, statusLine } from './digest.mjs';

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
const sources = { gsc: { ok: true }, product: { ok: true, note: 'postgres via marketing' }, board: { ok: false, note: 'board.mjs find-cards failed: fetch refused', publicNote: 'not readable' } };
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
    for (const s of ['98765', '4321', '5555', '3333', 'secret query', '/wordle|striking', 'fetch refused']) assert.equal(text.includes(s), false, s);
  }
  assert.match(r, /lead: ran \(new Search Console flag\)/);
  assert.match(r, /waiting on the owner: mkt-share-daily \(D5\)/);
  assert.match(r, /board: missing \(not readable\)/);
});

test('the lead\'s public lines: numbers and private queries dropped, at most six', () => {
  const r = publicLines(['Fine line.', 'We got 120 clicks on wordle.', 'Mentions secret query phrase here.', 'Page grew by 1234 visits.', '', 'a', 'b', 'c', 'd'], ['secret query phrase']);
  assert.deepEqual(r.ok, ['Fine line.', 'a']);
  assert.equal(r.dropped, 3);
});

test('run record: one plain sentence for the admin page, ticket titles as items; partial or failed when a step did not finish', () => {
  const filed = [{ id: 'mkt-a', title: '[marketing] Share button', action: 'card', cardId: 't-20261207-share' }, { id: 'mkt-b', action: 'error' }];
  const quiet = runRecordOf({ openDecisions: 9 });
  assert.deepEqual([quiet.status, quiet.summary], ['ok', 'In the weekly marketing run nothing new needed a review and no ticket was filed; 9 decisions in docs/marketing/owner-decisions.md still wait for you.']);
  const busy = runRecordOf({ filed, newDecisions: [{ id: 'D10' }], openDecisions: 1, agents: { lead: 'ran', ads: 'timed out after 5 s', analyst: 'off (--agents off)' }, failures: ['board: mkt-b: ticket not created'] });
  assert.equal(busy.status, 'partial');
  assert.equal(busy.summary, 'In the weekly marketing run the growth lead reviewed the week, 1 new ticket went to the pipeline and 1 new question is in your inbox; 1 decision in docs/marketing/owner-decisions.md still waits for you; the ads planner did not finish; 1 step failed (see the run log).');
  assert.deepEqual(busy.items, [{ title: '[marketing] Share button', result: 'filed', ref: 't-20261207-share' }]);
  assert.deepEqual(busy.counts, { filed: 1, newDecisions: 1, openDecisions: 1 });
  assert.equal(runRecordOf({ finished: false }).status, 'failed');
});

test('decision item: a decision for the owner\'s inbox, with how to answer it', () => {
  const i = decisionItem({ id: 'D10', question: 'Run a third daily game?', why: 'Habit.', cost: 'none' }, { repo: 'o/r' });
  assert.deepEqual([i.kind, i.division, i.ticket], ['decision', 'marketing', null]);
  assert.equal(i.title, 'Marketing D10: Run a third daily game?');
  assert.match(i.why, /^Habit\. Cost: none\. Answer yes or no here/);
  assert.equal(i.look, 'https://github.com/o/r/blob/dev/docs/marketing/owner-decisions.md');
});
