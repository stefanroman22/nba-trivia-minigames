// node --test scripts/release-gate/*.test.mjs: what the release gate tells the owner (lib/gate.mjs, run.mjs). The checks and
// their verdict are tested in scripts/check-parallel. Nothing here touches the real board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inboxItem, mayWrite, recordOf, verdictOf } from './lib/gate.mjs';
import { parseArgs, recordIsThere, reportPlan } from './run.mjs';

const SHA = 'a'.repeat(40);
const pass = { result: 'pass', sha: SHA, passed: 40, failing: [], flaky: [], unchecked: [], leftOut: ['Backend: rooms and matchmaking'] };
const fail = { ...pass, result: 'fail', failing: Array.from({ length: 6 }, (_, i) => ({ id: `AC-X-0${i}`, where: 'phone-390', words: 'x'.repeat(300) })) };

test('blocked unless the checks and the test players both passed on this commit', () => {
  assert.equal(verdictOf(pass, SHA, 'success').result, 'pass');
  for (const [v, sha, players] of [[null, SHA, 'success'], [{}, SHA, 'success'], [pass, 'b'.repeat(40), 'success'], [fail, SHA, 'success'], [pass, SHA, 'failure'], [pass, SHA, 'skipped'], [pass, SHA, '']]) {
    const r = verdictOf(v, sha, players);
    assert.equal(r.result, 'fail');
    assert.ok(r.failing.length + r.unchecked.length, 'a block always says why');
    assert.ok(inboxItem(r));
  }
  assert.equal(pass.unchecked.length, 0, 'the input is not changed');
});

test('the owner reads what failed, and on a pass what was not run', () => {
  assert.equal(inboxItem(verdictOf(pass, SHA, 'success')), null);
  assert.match(recordOf(verdictOf(pass, SHA, 'success')).summary, /Not needed for these changes: Backend: rooms/);
  const item = inboxItem(verdictOf(fail, SHA, 'success'), 'https://run/1');
  assert.ok(item.why.length <= 600 && /AC-X-00/.test(item.why) && /Nothing went live/.test(item.why));
  assert.equal(item.title, inboxItem(verdictOf(null, SHA, 'failure')).title, 'one item per commit');
  const s = recordOf(null, { sha: SHA, actor: 'owner', reason: 'relay is\ndown' });
  assert.deepEqual([s.status, s.summary], ['skipped', 'owner released aaaaaaa without the release gate. Reason: relay is down']);
});

test('a test run never writes to the board', () => {
  assert.equal(mayWrite({ ref: 'refs/heads/dev' }), true);
  assert.equal(mayWrite({ ref: 'refs/heads/ci-test/release-gate-x' }), false);
  assert.equal(mayWrite({ ref: 'refs/heads/dev', dryRun: true }), false);
  assert.equal(reportPlan({ sha: SHA, skipped: true, actor: 'o', reason: 'because' }, null, 'refs/heads/ci-test/release-gate-x').write, false);
});

const cli = (args, env = {}) => spawnSync(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', ...env } });

test('a skip goes through only with its record on the board, read back', () => {
  const summary = 'owner released aaaaaaa without the release gate. Reason: the relay is down';
  const rec = { id: 'testers-1', name: 'release-gate', summary };
  const board = (r) => () => ({ 'runs/testers/testers-1.json': JSON.stringify(r) });
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1","needsOwner":0}' }, summary, board(rec)), true);
  assert.equal(recordIsThere({ ok: true, out: '' }, summary, board(rec)), false); // notify warned and exited 0
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-2"}' }, summary, board(rec)), false);
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1"}' }, summary, board({ ...rec, summary: 'another run' })), false);
  assert.equal(recordIsThere({ ok: true, out: '{"id":"testers-1"}' }, summary, () => { throw new Error('no network'); }), false);
  // the real command on a plain directory as the board (BOARD_DIR: no git, no network, never the real board)
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-gate-')), file = path.join(dir, 'not-a-directory');
  writeFileSync(file, '');
  const skip = (env, ...more) => cli(['report', '--skipped', '--sha', SHA, '--actor', 'owner', '--reason', 'the relay is down', '--run-url', 'https://run/1', ...more], { GITHUB_REF: 'refs/heads/dev', TEAM_STATE_TOKEN: '', ...env });
  const ok = skip({ BOARD_DIR: path.join(dir, 'board') });
  assert.equal(ok.status, 0, ok.stderr);
  const runs = readdirSync(path.join(dir, 'board', 'runs', 'testers')).filter((n) => n.startsWith('testers-'));
  assert.equal(runs.length, 1);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'board', 'runs', 'testers', runs[0]), 'utf8')).summary, summary);
  const lost = skip({ BOARD_DIR: file });
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /not on the board: no release without it/);
  // a ref that may not write cannot skip either; --dry-run only prints
  const test = skip({ BOARD_DIR: path.join(dir, 'none'), GITHUB_REF: 'refs/heads/ci-test/release-gate-x' });
  assert.equal(test.status, 1);
  assert.equal(skip({ BOARD_DIR: path.join(dir, 'none') }, '--dry-run').status, 0);
  assert.ok(!existsSync(path.join(dir, 'none')));
  // the ordinary report stays best effort: the commit status is what blocks
  assert.equal(cli(['report', '--verdict', path.join(dir, 'nope.json'), '--test-site', 'success', '--sha', SHA, '--run-url', 'https://run/1'], { GITHUB_REF: 'refs/heads/dev', TEAM_STATE_TOKEN: '', BOARD_DIR: file }).status, 0);
});

test('parseArgs refuses what it does not know', () => {
  for (const a of [[], ['job'], ['report'], ['report', '--sha', SHA], ['report', '--sha', 'abc', '--verdict', 'f'], ['report', '--sha', SHA, '--skipped'], ['report', '--sha', SHA, '--verdict', 'f', '--nope', '1']]) assert.throws(() => parseArgs(a), a.join(' '));
});
