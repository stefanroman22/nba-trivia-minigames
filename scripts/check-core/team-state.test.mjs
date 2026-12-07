// node --test scripts/check-core/team-state.test.mjs — the divisions' board / notify calls (lib/team-state.mjs) with an
// injected spawn: board.mjs and notify.mjs never start here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { authEnv, boardClient, cli, createdId, isTicketId, needsYou, note, oneSentence, runRecord } from './lib/team-state.mjs';

const fake = (reply = () => ({ status: 0, stdout: '' })) => {
  const calls = [];
  const spawn = (exe, args, opts) => { calls.push({ script: path.basename(args[0]), args: args.slice(1), env: opts.env }); return reply(args.slice(1), calls.length); };
  return { calls, spawn };
};
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'team-state-'));

test('authEnv: board.mjs / notify.mjs get the held token as TEAM_STATE_TOKEN, nothing else changes', () => {
  const env = authEnv('tok', { PATH: '/bin', TEAM_STATE_TOKEN: 'other', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'a', GIT_CONFIG_VALUE_0: 'b' });
  assert.equal(env.TEAM_STATE_TOKEN, 'tok');
  assert.equal(env.GIT_CONFIG_COUNT, '1');
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  const none = authEnv(null, { PATH: '/bin', TEAM_STATE_TOKEN: 'x' });
  assert.equal(none.TEAM_STATE_TOKEN, undefined);
});

test('ticket ids: board ids only, never a Notion page id', () => {
  assert.ok(isTicketId('t-20261207-fix-login'));
  assert.ok(isTicketId('t-20261207-fix-login-2'));
  assert.ok(!isTicketId('3be2cfb1-c595-816e-9ff8-fa0909d3641f'));
  assert.ok(!isTicketId('3be2cfb1c595816e9ff8fa0909d3641f'));
  assert.ok(!isTicketId(null));
});

test('createdId reads create-card\'s { id }, also after other output; nothing → an error', () => {
  assert.equal(createdId('{ "id": "t-20261207-a" }'), 't-20261207-a');
  assert.equal(createdId('pulled team-state\n{"id":"t-20261207-b"}\n'), 't-20261207-b');
  assert.throws(() => createdId('created'), /no ticket id/);
});

test('boardClient.createCard: one create-card with --body-file and --attach per file (ticket and findings in one write); find/list/comment/get', () => {
  const { calls, spawn } = fake((args) => ({ status: 0, stdout: args[0] === 'create-card' ? '{"id":"t-20261207-x"}' : args[0] === 'find-cards' ? '[{"id":"t-1"}]' : args[0] === 'get-card' ? '{"status":"Done","commit":"abc"}' : '[]' }));
  const c = boardClient({ spawn, token: null });
  const id = c.createCard({ title: '[ui-check] T', category: 'frontend', priority: 'P1', difficulty: 'standard', source: 'ui-check fp:k run:r', target: 'main' }, '/tmp/body.md', ['/tmp/findings.json']);
  assert.equal(id, 't-20261207-x');
  assert.deepEqual(calls.map((x) => [x.script, x.args[0]]), [['board.mjs', 'create-card']], 'no separate attach call');
  assert.deepEqual(calls[0].args, ['create-card', '[ui-check] T', '--category', 'frontend', '--priority', 'P1', '--difficulty', 'standard', '--source', 'ui-check fp:k run:r', '--target', 'main', '--body-file', '/tmp/body.md', '--attach', '/tmp/findings.json']);
  // a file that cannot be attached: create-card fails, so there is no ticket without its findings
  const failing = fake((args) => ({ status: args[0] === 'create-card' ? 2 : 0, stderr: 'no such file: /tmp/gone.json' }));
  assert.throws(() => boardClient({ spawn: failing.spawn, token: null }).createCard({ title: 'T', category: 'frontend', priority: 'P1' }, '/tmp/body.md', ['/tmp/gone.json']), /no such file/);
  assert.equal(failing.calls.length, 1);
  assert.deepEqual(c.findCards(['k1', 'k2']), [{ id: 't-1' }]);
  assert.deepEqual(calls.at(-1).args, ['find-cards', '--source-fp', 'k1', '--source-fp', 'k2']);
  assert.deepEqual(c.getCard('t-1'), { status: 'Done', commit: 'abc' });
});

test('board errors throw with board.mjs\'s last line', () => {
  const { spawn } = fake(() => ({ status: 1, stderr: 'pull failed\nno such ticket t-x' }));
  assert.throws(() => boardClient({ spawn, token: null }).getCard('t-x'), /board\.mjs get-card failed: no such ticket t-x/);
});

test('runRecord: summary and record files, notify.mjs run with the contract flags; never throws', () => {
  const dir = tmp();
  const { calls, spawn } = fake();
  const r = runRecord({ division: 'testers', name: 'smoke-daily', status: 'ok', summary: 'The daily smoke\n test passed.', record: { counts: { failing: 0 }, items: Array.from({ length: 50 }, (_, i) => ({ title: `c${i}`, result: 'passed', ref: '' })) }, dir, spawn, token: 'tok' });
  assert.equal(r.ok, true);
  assert.equal(calls[0].script, 'notify.mjs');
  assert.deepEqual(calls[0].args, ['run', '--division', 'testers', '--name', 'smoke-daily', '--status', 'ok', '--summary-file', path.join(dir, 'summary.txt'), '--record', path.join(dir, 'record.json')]);
  assert.equal(readFileSync(path.join(dir, 'summary.txt'), 'utf8'), 'The daily smoke test passed.\n');
  const rec = JSON.parse(readFileSync(path.join(dir, 'record.json'), 'utf8'));
  assert.equal(rec.items.length, 40);
  assert.deepEqual(rec.counts, { failing: 0 });
  assert.equal(calls[0].env.TEAM_STATE_TOKEN, 'tok');
  // a failing or missing notify.mjs never throws
  assert.equal(runRecord({ division: 'testers', name: 'x', status: 'ok', summary: 's', dir, spawn: () => ({ status: 1, stderr: 'Cannot find module notify.mjs' }) }).ok, false);
  assert.equal(runRecord({ division: 'testers', name: 'x', status: 'ok', summary: 's', dir, spawn: () => { throw new Error('boom'); } }).ok, false);
  assert.equal(runRecord({ division: 'nope', name: 'x', status: 'ok', summary: 's', spawn }).ok, false);
  assert.equal(runRecord({ division: 'seo', name: 'x', status: 'great', summary: 's', spawn }).ok, false);
});

test('needsYou writes one inbox item and calls notify.mjs needs-you; note goes into the run record', () => {
  const dir = tmp();
  const { calls, spawn } = fake();
  needsYou({ kind: 'question', division: 'security', title: 'Revoke a leaked credential', why: 'Only you can.' }, { dir, spawn, token: null });
  assert.deepEqual(calls[0].args, ['needs-you', path.join(dir, 'needs-you.json')]);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'needs-you.json'), 'utf8')), { kind: 'question', ticket: null, look: null, division: 'security', title: 'Revoke a leaked credential', why: 'Only you can.' });
  note('seo', 'line one\nline two', { spawn, token: null });
  assert.deepEqual(calls[1].args, ['note', '--division', 'seo', 'line one line two']);
  assert.equal(needsYou({ kind: 'nope', title: 't', why: 'w' }, { dir, spawn }).ok, false);
});

test('CLI: run and needs-you always exit 0, missing flags exit 2, board passes the exit code through', () => {
  const { calls, spawn } = fake();
  const quiet = { log: () => {}, err: () => {}, spawn, token: null };
  assert.equal(cli(['run', '--division', 'data', '--name', 'game-data-freshness', '--status', 'ok', '--summary', 'Fresh.', '--count', 'stale=0'], quiet), 0);
  assert.equal(calls[0].args[0], 'run');
  assert.equal(cli(['run', '--division', 'data'], quiet), 2);
  assert.equal(cli(['needs-you', '--division', 'data', '--title', 't', '--why', 'w', '--kind', 'failed'], quiet), 0);
  assert.equal(calls[1].args[0], 'needs-you');
  assert.equal(cli(['board', 'get-card', 't-1'], { ...quiet, spawn: () => ({ status: 3, stdout: '' }) }), 3);
  assert.equal(cli(['bogus'], quiet), 2);
  assert.equal(oneSentence('x'.repeat(400)).length, 300);
});

test('CLI run --from: the script\'s record file wins; a missing file falls back to --status / --summary', () => {
  const dir = tmp();
  const recFile = path.join(dir, 'usage-record.json');
  writeFileSync(recFile, JSON.stringify({ status: 'partial', summary: 'The weekly report could not measure 2 files.', counts: { files: 9, bad: 'x' } }));
  const { calls, spawn } = fake();
  const quiet = { log: () => {}, err: () => {}, spawn, token: null };
  const flag = (args, f) => args[args.indexOf(f) + 1];
  assert.equal(cli(['run', '--division', 'data', '--name', 'game-data-usage', '--status', 'failed', '--summary', 'It stopped early.', '--from', recFile, '--count', 'extra=1'], quiet), 0);
  let args = calls.at(-1).args;
  assert.equal(flag(args, '--status'), 'partial');
  assert.equal(readFileSync(flag(args, '--summary-file'), 'utf8').trim(), 'The weekly report could not measure 2 files.');
  assert.deepEqual(JSON.parse(readFileSync(flag(args, '--record'), 'utf8')).counts, { extra: 1, files: 9 });
  assert.equal(cli(['run', '--division', 'data', '--name', 'game-data-usage', '--status', 'failed', '--summary', 'It stopped early.', '--from', path.join(dir, 'missing.json')], quiet), 0);
  args = calls.at(-1).args;
  assert.equal(flag(args, '--status'), 'failed');
  assert.equal(readFileSync(flag(args, '--summary-file'), 'utf8').trim(), 'It stopped early.');
});
