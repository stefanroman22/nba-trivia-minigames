// node --test scripts/upgrade-check/lib.test.mjs — the upgrade check's own decisions: which relay is "old", what counts as
// a changed snapshot, how a failure reads, and which database it accepts. No server, network or database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, failureLine, requireLocalDb } from './run.mjs';
import { SetupError, childEnv } from './lib/procs.mjs';
import { diffSnapshots } from './lib/snapshot.mjs';
import { checkoutDir, headerLines, resolveOldRelay } from './lib/versions.mjs';

const RUN = { headSha: 'abc123', databaseId: 77, createdAt: '2026-12-20T10:00:00Z' };

test('the old relay is the last successful deploy, even when a ref is given', () => {
  assert.deepEqual(resolveOldRelay({ lastDeploy: () => RUN, input: 'v1' }), { ref: 'abc123', source: 'relay-deploy run 77 (2026-12-20T10:00:00Z)' });
});

test('the given ref is used, and named as such, only when no deploy is known', () => {
  assert.deepEqual(resolveOldRelay({ lastDeploy: () => null, input: 'v1' }), { ref: 'v1', source: 'input' });
  assert.deepEqual(resolveOldRelay({ lastDeploy: () => { throw new Error('gh: no auth'); }, input: 'v1' }), { ref: 'v1', source: 'input' });
});

test('no deploy and no ref is a setup error, never a guess', () => {
  assert.throws(() => resolveOldRelay({ lastDeploy: () => null }), (e) => e instanceof SetupError && e.message === 'old relay version unknown: no successful relay deploy recorded and no --old-relay given');
  assert.throws(() => resolveOldRelay({ lastDeploy: () => { throw new Error('gh: no auth'); } }), /old relay version unknown: .*gh: no auth.* no --old-relay given/);
});

test('the same commit as old, candidate and relay gets three checkouts, so two builds never share one', () => {
  const dirs = ['old', 'candidate', 'relay'].map((role) => checkoutDir('/w', role, 'a'.repeat(40)));
  assert.equal(new Set(dirs).size, 3);
  assert.equal(dirs[0], '/w/old-aaaaaaaaaaaa');
});

test('diffSnapshots names every lost or changed value and accepts added keys', () => {
  const before = { me: { points: 320, rank: null }, game_sessions: [{ score: 160 }, { score: 40 }] };
  assert.deepEqual(diffSnapshots(before, structuredClone(before)), []);
  assert.deepEqual(diffSnapshots(before, { me: { points: 320, rank: null, photo_version: 2 }, game_sessions: [{ score: 160, difficulty: '' }, { score: 40 }] }), []);
  assert.deepEqual(diffSnapshots(before, { me: { points: 0 }, game_sessions: [{ score: 160 }] }), ['me.points: 320 → 0', 'me.rank: null → missing', 'game_sessions.1: {"score":40} → missing']);
  assert.deepEqual(diffSnapshots({ rows: [1] }, { rows: [1, 2] }), ['rows: 1 rows → 2']);
  assert.deepEqual(diffSnapshots({ me: { points: 1 } }, { me: null }), ['me.points: 1 → missing']);
});

test('a failure names the step id and its title; the header names all three versions', () => {
  assert.equal(failureLine('LC-UPG-02'), 'UPGRADE CHECK FAILED at LC-UPG-02 after the switch both players are still signed in with the same data');
  assert.deepEqual(STEPS.map(([id]) => id), ['LC-UPG-01', 'LC-UPG-02', 'LC-UPG-03', 'LC-UPG-04', 'LC-UPG-05', 'LC-UPG-06']);
  assert.deepEqual(headerLines({ old: 'o', candidate: 'c', dev: 'd', sameAsDev: false, relay: 'r', relaySource: 'input' }), [
    'old (main)      o',
    'candidate       c   product tree equals origin/dev d: no',
    'old relay       r   source: input',
  ]);
});

test('only a database on this machine is accepted, and no real service reaches a child process', () => {
  assert.equal(requireLocalDb('postgres://u:p@localhost:5432/upgrade'), 'postgres://u:p@localhost:5432/upgrade');
  for (const url of ['postgres://u:p@db.example.com/x', 'postgres://localhost/x?host=db.example.com', 'postgres://localhost.example.com/x', 'sqlite:///x', 'nonsense']) assert.throws(() => requireLocalDb(url), SetupError, url);
  process.env.VITE_BACKEND_URL = 'https://api.example.com';
  try { assert.equal('VITE_BACKEND_URL' in childEnv(), false); } finally { delete process.env.VITE_BACKEND_URL; }
});
