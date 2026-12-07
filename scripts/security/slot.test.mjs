// node --test scripts/security/slot.test.mjs — Fridays 12:00 Europe/Amsterdam (lib/slot.mjs) and the "once per week,
// whenever the trigger arrives" decision over the state's run records.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fridaySlot, latestSlot, planStart, slotOn } from './lib/slot.mjs';
import { emptyState, slotDone } from './lib/state.mjs';

const T = (s) => Date.parse(s);
const iso = (t) => new Date(t).toISOString();
const withRun = (slot, status = 'ok') => ({ ...emptyState(), runs: [{ id: 'gh-1', mode: 'weekly', at: slot, slot, status }] });

test('slot: 12:00 CEST = 10:00 UTC in summer, 12:00 CET = 11:00 UTC in winter', () => {
  assert.equal(iso(slotOn(2026, 10, 23)), '2026-10-23T10:00:00.000Z');
  assert.equal(iso(slotOn(2026, 10, 30)), '2026-10-30T11:00:00.000Z'); // the Friday after the October change
  assert.equal(iso(slotOn(2027, 3, 26)), '2027-03-26T11:00:00.000Z'); // the Friday before the March change
  assert.equal(iso(slotOn(2027, 4, 2)), '2027-04-02T10:00:00.000Z');
  assert.equal(fridaySlot(T('2026-10-24T10:00:00Z')), null);
});

test('latestSlot: the latest Friday 12:00 Amsterdam at or before now', () => {
  assert.equal(iso(latestSlot(T('2026-12-04T11:00:00Z'))), '2026-12-04T11:00:00.000Z', 'on the slot');
  assert.equal(iso(latestSlot(T('2026-12-04T10:59:00Z'))), '2026-11-27T11:00:00.000Z', 'Friday morning: last week');
  assert.equal(iso(latestSlot(T('2026-12-04T18:12:42Z'))), '2026-12-04T11:00:00.000Z');
  assert.equal(iso(latestSlot(T('2026-12-10T23:00:00Z'))), '2026-12-04T11:00:00.000Z', 'the Thursday after');
  assert.equal(iso(latestSlot(T('2026-10-27T08:00:00Z'))), '2026-10-23T10:00:00.000Z', 'across the October DST change');
});

test('the 2026-12-04 case: triggers 7 h, 8 h and 9 h late; the first runs, the others find the slot done', () => {
  const triggers = ['2026-12-04T18:12:42Z', '2026-12-04T19:17:12Z', '2026-12-04T19:50:04Z'];
  const first = planStart({ event: 'schedule', now: T(triggers[0]), state: emptyState() });
  assert.equal(first.run, true, first.reason);
  const slotIso = iso(first.slot);
  assert.equal(slotIso, '2026-12-04T11:00:00.000Z');
  const after = withRun(slotIso);
  assert.equal(slotDone(after, slotIso), true, 'run.mjs weekly reads the same record');
  for (const t of triggers.slice(1)) {
    const p = planStart({ event: 'schedule', now: T(t), state: after });
    assert.deepEqual([p.run, p.status], [false, 'done']);
  }
});

test('never too late; a partial run is retried; last week\'s run does not count; force runs anyway', () => {
  assert.equal(planStart({ event: 'schedule', now: T('2026-12-05T10:00:00Z'), state: emptyState() }).run, true, 'a day late');
  assert.equal(planStart({ event: 'schedule', now: T('2026-12-04T20:00:00Z'), state: withRun('2026-12-04T11:00:00.000Z', 'partial') }).run, true);
  assert.equal(planStart({ event: 'schedule', now: T('2026-12-04T20:00:00Z'), state: withRun('2026-11-27T11:00:00.000Z') }).run, true);
  assert.equal(planStart({ event: 'schedule', now: T('2026-12-04T20:00:00Z'), state: withRun('2026-12-04T11:00:00.000Z'), force: true }).run, true);
});

test('state not read → run (run.mjs re-checks); a manual or push event runs now with no slot', () => {
  const u = planStart({ event: 'schedule', now: T('2026-12-04T20:00:00Z'), state: null });
  assert.deepEqual([u.run, u.status], [true, 'unknown']);
  assert.deepEqual(planStart({ event: 'workflow_dispatch', now: T('2026-10-24T10:00:00Z'), state: withRun('2026-10-23T10:00:00.000Z') }), { run: true, slot: null, status: 'free', reason: 'workflow_dispatch: runs now (no slot)' });
});
