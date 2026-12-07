// node --test scripts/check-core/weekly-slot.test.mjs — the weekly checks' slot (Sundays 02:00 Europe/Paris) and the
// "once per period, whenever the trigger arrives" decision (lib/weekly-slot.mjs planStart over lib/period.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lastSundayMidnight, planStart, slotOn, weekStart, weekendSlot } from './lib/weekly-slot.mjs';

const T = (s) => Date.parse(s);
const iso = (t) => new Date(t).toISOString();
const run = (startedAt, status = 'ok', holder = 'cloud-1') => ({ holder, startedAt, status });

test('slot: 02:00 CEST in summer (00:00 UTC), 02:00 CET in winter (01:00 UTC)', () => {
  assert.equal(iso(slotOn(2026, 10, 18)), '2026-10-18T00:00:00.000Z');
  assert.equal(iso(slotOn(2026, 11, 1)), '2026-11-01T01:00:00.000Z');
  assert.equal(iso(slotOn(2027, 1, 10)), '2027-01-10T01:00:00.000Z');
});

test('slot on the DST Sundays: the first 02:00 in October, 03:00 CEST in March (02:00 does not exist)', () => {
  assert.equal(iso(slotOn(2026, 10, 25)), '2026-10-25T00:00:00.000Z');
  assert.equal(iso(slotOn(2027, 3, 28)), '2027-03-28T01:00:00.000Z');
});

test('weekendSlot: a Saturday-evening UTC instant belongs to the next Sunday', () => {
  assert.equal(iso(weekendSlot(T('2026-10-17T23:30:00Z'))), '2026-10-18T00:00:00.000Z');
  assert.equal(weekendSlot(T('2026-10-21T12:00:00Z')), null);
});

test('weekStart: the latest Sunday 02:00 Paris at or before now (the period a trigger belongs to)', () => {
  // winter: Sunday 2026-12-06 02:00 CET = 01:00 UTC
  assert.equal(iso(weekStart(T('2026-12-06T01:00:00Z'))), '2026-12-06T01:00:00.000Z', 'on the slot');
  assert.equal(iso(weekStart(T('2026-12-06T00:59:00Z'))), '2026-11-29T01:00:00.000Z', 'a minute before: last week');
  assert.equal(iso(weekStart(T('2026-12-06T09:06:04Z'))), '2026-12-06T01:00:00.000Z', 'Sunday morning, 8 h late');
  assert.equal(iso(weekStart(T('2026-12-12T23:59:00Z'))), '2026-12-06T01:00:00.000Z', 'the Saturday after');
  // summer (00:00 UTC) and both DST Sundays
  assert.equal(iso(weekStart(T('2026-10-21T12:00:00Z'))), '2026-10-18T00:00:00.000Z');
  assert.equal(iso(weekStart(T('2026-10-25T06:00:00Z'))), '2026-10-25T00:00:00.000Z');
  assert.equal(iso(weekStart(T('2026-11-01T00:30:00Z'))), '2026-10-25T00:00:00.000Z', 'first winter Sunday, before 02:00 CET');
  assert.equal(iso(weekStart(T('2027-03-28T05:00:00Z'))), '2027-03-28T01:00:00.000Z');
});

test('the 2026-12-06 case: triggers 3 h, 7 h and 8 h late; the first runs, the later two skip', () => {
  const triggers = ['2026-12-06T04:06:40Z', '2026-12-06T07:59:47Z', '2026-12-06T09:06:04Z'];
  const empty = { lease: null, runs: [run('2026-11-29T05:00:00Z')] }; // last week ran ok
  const first = planStart({ event: 'schedule', now: T(triggers[0]), weekly: empty });
  assert.equal(first.run, true, first.reason);
  assert.equal(iso(first.slot), '2026-12-06T01:00:00.000Z');
  // while the first one runs it holds the lease (7 h TTL)
  const running = { lease: { holder: 'cloud-9', until: '2026-12-06T11:06:40Z' }, runs: [...empty.runs, run('2026-12-06T04:10:00Z', 'running', 'cloud-9')] };
  const second = planStart({ event: 'schedule', now: T(triggers[1]), weekly: running });
  assert.deepEqual([second.run, second.status], [false, 'busy']);
  // after it finished ok
  const done = { lease: null, runs: [...empty.runs, run('2026-12-06T04:10:00Z', 'ok', 'cloud-9')] };
  const third = planStart({ event: 'schedule', now: T(triggers[2]), weekly: done });
  assert.deepEqual([third.run, third.status], [false, 'done']);
});

test('a trigger is never too late: a whole day late still runs the week it belongs to', () => {
  const p = planStart({ event: 'schedule', now: T('2026-12-07T01:30:00Z'), weekly: { lease: null, runs: [] } });
  assert.equal(p.run, true);
  assert.equal(iso(p.slot), '2026-12-06T01:00:00.000Z');
});

test('a failed run does not count: a later trigger of the same week retries it', () => {
  const p = planStart({ event: 'schedule', now: T('2026-12-06T09:00:00Z'), weekly: { lease: null, runs: [run('2026-12-06T04:10:00Z', 'failed')] } });
  assert.equal(p.run, true);
});

test('an expired lease (a killed run) does not block; last week\'s ok run does not count for this week', () => {
  const p = planStart({ event: 'schedule', now: T('2026-12-06T12:00:00Z'), weekly: { lease: { holder: 'cloud-8', until: '2026-12-06T11:00:00Z' }, runs: [run('2026-11-29T03:00:00Z')] } });
  assert.deepEqual([p.run, p.status], [true, 'free']);
});

test('a trigger before the slot (an early cron, a manual run on Sunday 01:00 Paris) belongs to last week', () => {
  const lastWeekDone = { lease: null, runs: [run('2026-11-29T04:00:00Z')] };
  const p = planStart({ event: 'schedule', now: T('2026-12-06T00:30:00Z'), weekly: lastWeekDone });
  assert.deepEqual([p.run, p.status, iso(p.slot)], [false, 'done', '2026-11-29T01:00:00.000Z']);
});

test('manual dispatch: runs unless the week already ran ok; force runs anyway; an unreadable store says run', () => {
  const done = { lease: null, runs: [run('2026-12-06T04:10:00Z')] };
  assert.equal(planStart({ event: 'workflow_dispatch', now: T('2026-12-08T10:00:00Z'), weekly: { lease: null, runs: [] } }).run, true);
  assert.equal(planStart({ event: 'workflow_dispatch', now: T('2026-12-08T10:00:00Z'), weekly: done }).run, false);
  assert.equal(planStart({ event: 'workflow_dispatch', now: T('2026-12-08T10:00:00Z'), weekly: done, force: true }).run, true);
  const unread = planStart({ event: 'schedule', now: T('2026-12-08T10:00:00Z'), weekly: null });
  assert.deepEqual([unread.run, unread.status], [true, 'unknown']);
});

test('lastSundayMidnight (the SEO week): Sunday 00:00 Paris time', () => {
  assert.equal(iso(lastSundayMidnight(T('2026-10-18T00:05:00Z'))), '2026-10-17T22:00:00.000Z');
  assert.equal(iso(lastSundayMidnight(T('2026-10-21T12:00:00Z'))), '2026-10-17T22:00:00.000Z');
  assert.equal(iso(lastSundayMidnight(T('2026-11-10T12:00:00Z'))), '2026-11-07T23:00:00.000Z');
  assert.equal(iso(lastSundayMidnight(T('2026-10-17T21:00:00Z'))), '2026-10-10T22:00:00.000Z');
});

test('the plan CLI reads a store branch and exits 0 (no import-cycle deadlock with state-store.mjs)', () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./lib/weekly-slot.mjs', import.meta.url)), 'plan', '--event', 'schedule',
    '--now', '2026-12-06T04:06:00Z', '--state-branch', 'weekly-slot-test-no-such-branch'], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^run=true$/m);
  assert.match(r.stdout, /^slot=2026-12-06T01:00:00.000Z$/m);
});
