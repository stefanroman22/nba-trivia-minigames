// node --test scripts/check-core/period.test.mjs — "once per period, whenever the trigger arrives" (lib/period.mjs),
// and the period lease in a real local store (lib/state-store.mjs acquirePeriodLease / releasePeriodLease).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { latestDailySlot, periodStatus, planPeriod } from './lib/period.mjs';
import { acquirePeriodLease, readPeriodDoc, readStore, releasePeriodLease, storeGit } from './lib/state-store.mjs';

const T = (s) => Date.parse(s);
const iso = (t) => new Date(t).toISOString();

test('latestDailySlot: the latest 03:00 UTC at or before now', () => {
  assert.equal(iso(latestDailySlot(T('2026-12-07T03:00:00Z'))), '2026-12-07T03:00:00.000Z');
  assert.equal(iso(latestDailySlot(T('2026-12-07T02:59:59Z'))), '2026-12-06T03:00:00.000Z');
  assert.equal(iso(latestDailySlot(T('2026-12-07T23:10:00Z'))), '2026-12-07T03:00:00.000Z');
  assert.equal(iso(latestDailySlot(T('2026-12-07T10:00:00Z'), { hourUtc: 12, minute: 30 })), '2026-12-06T12:30:00.000Z');
});

test('periodStatus: busy on another holder\'s live lease (not on our own), done on an ok run since the slot', () => {
  const slot = T('2026-12-07T03:00:00Z'), now = T('2026-12-07T09:00:00Z');
  const lease = { holder: 'a', until: '2026-12-07T10:00:00Z' };
  assert.equal(periodStatus({ slot, now, lease }).status, 'busy');
  assert.equal(periodStatus({ slot, now, lease, holder: 'a' }).status, 'free');
  assert.equal(periodStatus({ slot, now, lease: { holder: 'a', until: '2026-12-07T08:00:00Z' } }).status, 'free', 'expired');
  const runs = [{ holder: 'a', startedAt: '2026-12-07T05:00:00Z', status: 'ok' }];
  assert.equal(periodStatus({ slot, now, runs }).status, 'done');
  assert.equal(periodStatus({ slot, now, runs, force: true }).status, 'free');
  assert.equal(periodStatus({ slot, now, runs: [{ ...runs[0], status: 'failed' }] }).status, 'free');
  assert.equal(periodStatus({ slot, now, runs: [{ ...runs[0], startedAt: '2026-12-07T02:59:00Z' }] }).status, 'free', 'yesterday\'s period');
});

test('planPeriod, a daily job: a trigger 23 h late runs its own day; the next day\'s trigger then runs the next day', () => {
  const latestSlot = (t) => latestDailySlot(t);
  const day1 = planPeriod({ event: 'schedule', now: T('2026-12-08T02:30:00Z'), latestSlot, doc: { runs: [{ startedAt: '2026-12-06T09:00:00Z', status: 'ok' }] } });
  assert.deepEqual([day1.run, iso(day1.slot)], [true, '2026-12-07T03:00:00.000Z']);
  const doc = { runs: [{ holder: 'x', startedAt: '2026-12-08T02:31:00Z', status: 'ok' }] };
  const day2 = planPeriod({ event: 'schedule', now: T('2026-12-08T06:00:00Z'), latestSlot, doc });
  assert.deepEqual([day2.run, iso(day2.slot)], [true, '2026-12-08T03:00:00.000Z']);
  const again = planPeriod({ event: 'schedule', now: T('2026-12-08T02:50:00Z'), latestSlot, doc });
  assert.deepEqual([again.run, again.status], [false, 'done'], 'a second late trigger of day 1');
});

function bareStore() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'period-test-'));
  const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
  const bare = path.join(root, 'origin.git');
  git(root, 'init', '--bare', '-q', bare);
  const clone = (name) => {
    const dir = path.join(root, name);
    git(root, 'init', '-q', dir);
    git(dir, 'remote', 'add', 'origin', bare);
    return storeGit({ cwd: dir, branch: 'checks-state-test' });
  };
  return { a: clone('a'), b: clone('b'), cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('period lease in a real store: two late triggers on two machines make one run; release keeps the open map', () => {
  const w = bareStore();
  try {
    const slot = T('2026-12-07T03:00:00Z');
    const now = T('2026-12-07T07:00:00Z');
    assert.equal(acquirePeriodLease(w.a, { file: 'smoke.json', slot, holder: 'run-1', now, ttlMin: 120 }).status, 'acquired');
    assert.equal(acquirePeriodLease(w.b, { file: 'smoke.json', slot, holder: 'run-2', now: now + 60_000, ttlMin: 120 }).status, 'busy');
    releasePeriodLease(w.a, { file: 'smoke.json', holder: 'run-1', status: 'ok', now: now + 15 * 60_000, mutate: (d) => ({ ...d, open: { 'GM-wordle-perfect': { card: 'c1' } } }) });
    assert.equal(acquirePeriodLease(w.b, { file: 'smoke.json', slot, holder: 'run-2', now: now + 3600_000 }).status, 'done');
    const doc = readPeriodDoc(readStore(w.b).files, 'smoke.json');
    assert.equal(doc.lease, null);
    assert.deepEqual(doc.open, { 'GM-wordle-perfect': { card: 'c1' } });
    assert.deepEqual(doc.runs.map((r) => `${r.holder}:${r.status}`), ['run-1:ok']);
    // the next day's trigger: a new period
    assert.equal(acquirePeriodLease(w.b, { file: 'smoke.json', slot: slot + 86_400_000, holder: 'run-3', now: now + 86_400_000 }).status, 'acquired');
    assert.deepEqual(readPeriodDoc(readStore(w.a).files, 'smoke.json').open, { 'GM-wordle-perfect': { card: 'c1' } }, 'acquire keeps the open map');
  } finally { w.cleanup(); }
});
