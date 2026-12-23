// node --test scripts/live-match/outcome.test.mjs (npm run test:live-match): what two tries mean, what the owner is told,
// and that nothing secret is. The last test goes through the real scripts/notify.mjs on a throwaway board directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, decide, inboxItem, sanitize, summary } from './lib/outcome.mjs';
import { boardInbox, parseArgs, targets, tellNoAccounts } from './run.mjs';

const PASS = { ok: true, step: null }, FAIL = { ok: false, step: 'create a private room' };
const about = { release: 'abc1234 (feat: new lobby)', runUrl: 'https://github.com/x/actions/runs/1', trigger: 'release' };

/** A check whose tries end as listed, and an inbox that remembers. */
const fakeCheck = (...tries) => { const left = [...tries]; const f = async () => { f.tries += 1; return left.shift(); }; f.tries = 0; return f; };
function fakeInbox() {
  const items = [];
  return { items, find: () => items.find((i) => i.state === 'open') || null, open: (i) => items.push({ ...i, state: 'open' }), close: () => items.filter((i) => i.state === 'open').forEach((i) => { i.state = 'answered'; }) };
}

test('one failure and then a pass opens nothing; two failures open one item; the next pass closes it', async () => {
  const inbox = fakeInbox();
  const flaky = fakeCheck(FAIL, PASS);
  assert.equal((await check({ attempt: flaky, inbox, about })).status, 'ok');
  assert.deepEqual([flaky.tries, inbox.items.length], [2, 0]);

  const down = fakeCheck(FAIL, FAIL, PASS);
  assert.equal((await check({ attempt: down, inbox, about })).status, 'failed');
  assert.deepEqual([down.tries, inbox.items.length], [2, 1], 'exactly one more try, one item');
  const [item] = inbox.items;
  assert.deepEqual([item.division, item.kind, item.key, item.look], ['testers', 'failed', 'live-match', about.runUrl]);
  assert.match(item.why, /failed twice at the step "create a private room", after the release abc1234 \(feat: new lobby\)/);
  assert.match(item.why, /vercel rollback/);

  await check({ attempt: fakeCheck(FAIL, FAIL), inbox, about });
  assert.equal(inbox.items.length, 1, 'still failing: no second item while the first is open');

  const up = fakeCheck(PASS);
  await check({ attempt: up, inbox, about });
  assert.deepEqual([up.tries, inbox.items.map((i) => i.state)], [1, ['answered']]);
});

test('a check that could not start says nothing about the site: no item', () => {
  const dead = { ok: false, step: null };
  assert.deepEqual(decide({ attempts: [dead, dead], ...about }), { status: 'failed', open: null, close: false });
  assert.match(summary([dead, dead]), /could not start/);
});

test('the item says which run it was and how to go back, within the inbox limit', () => {
  assert.match(inboxItem({ step: 'log in', trigger: 'daily' }).why, /in the daily run/);
  const relay = inboxItem({ step: 'log in', trigger: 'relay', release: 'abc1234 (fix)' }).why;
  assert.match(relay, /run "Relay deploy" on the previous commit/);
  assert.doesNotMatch(relay, /vercel/);
  assert.ok(inboxItem({ ...about, step: 'stay signed in after a reload', release: `abc1234 (${'x'.repeat(72)})` }).why.length <= 600);
  // The rollback line is quoted from the runbook: it must still say so.
  const runbook = readFileSync(new URL('../../.claude/skills/promote-to-prod/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(runbook.includes(/"(roll back first[^"]*)"/.exec(inboxItem(about).why)[1]));
});

test('sanitize removes the passwords, every email address and every token', () => {
  const jwt = `eyJ${'a'.repeat(20)}.eyJ${'b'.repeat(30)}.${'c-_'.repeat(9)}`;
  const text = sanitize(`fill("pa.ss+word") as live-check-a@swishquest.invalid with ${jwt} for someone@example.com`, ['pa.ss+word', 'live-check-a@swishquest.invalid']);
  assert.equal(text, 'fill("***") as *** with *** for ***');
});

test('a run is all production, opted in, or all localhost with production forbidden', () => {
  const live = { VITE_BACKEND_URL: 'https://api.example.invalid/api', VITE_SOCKET_URL: 'https://relay.example.invalid' };
  assert.throws(() => targets({}, {}, live), /not localhost/);
  assert.deepEqual(targets({}, { LIVE_MATCH_PRODUCTION: '1' }, live), { site: 'https://swishquest.com', api: 'https://api.example.invalid', relay: 'https://relay.example.invalid', forbidden: [] });
  assert.throws(() => targets({ url: 'http://localhost:5273' }, {}, live), /localhost --api and --relay/);
  const local = { url: 'http://localhost:5273', api: 'http://localhost:8100', relay: 'http://localhost:4100' };
  assert.deepEqual(targets(local, {}, live).forbidden, ['https://swishquest.com', 'https://api.example.invalid', 'https://relay.example.invalid']);
  assert.throws(() => parseArgs(['--trigger', 'sometimes']), /--trigger/);
  assert.throws(() => parseArgs(['--url']), /incomplete/);
  assert.throws(() => parseArgs(['--wait-live', 'abc']), /--decide/);
});

test('accounts that cannot be opened: one item on the board and a failed run record, closed by the next pass', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'live-match-test-'));
  const prev = process.env.BOARD_DIR;
  process.env.BOARD_DIR = path.join(dir, 'board');
  const read = (...p) => JSON.parse(readFileSync(path.join(dir, 'board', ...p), 'utf8'));
  try {
    const o = parseArgs(['--no-accounts', '--run-url', about.runUrl]);
    for (let i = 0; i < 2; i++) tellNoAccounts(o, new Date().toISOString());
    const items = read('inbox', 'index.json').items;
    assert.deepEqual(items.map((i) => [i.state, i.kind, i.division]), [['open', 'failed', 'testers']]);
    assert.match(items[0].title, /could not open its two test players/);
    assert.match(JSON.stringify(read('runs', 'index.json')), /"live-match"[^}]*"failed"|"failed"[^}]*"live-match"/);
    // Still one item when the match itself fails next, and the next pass closes it.
    await check({ attempt: fakeCheck(FAIL, FAIL), inbox: boardInbox, about });
    assert.equal(read('inbox', 'index.json').items.length, 1);
    await check({ attempt: fakeCheck(PASS), inbox: boardInbox, about });
    assert.equal(boardInbox.find(), null);
  } finally {
    if (prev === undefined) delete process.env.BOARD_DIR; else process.env.BOARD_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('through notify.mjs: one open item on the board, closed by the next pass and never read as the owner\'s answer', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'live-match-test-'));
  const prev = process.env.BOARD_DIR;
  process.env.BOARD_DIR = path.join(dir, 'board');
  const items = () => JSON.parse(readFileSync(path.join(dir, 'board', 'inbox', 'index.json'), 'utf8')).items;
  try {
    await check({ attempt: fakeCheck(FAIL, FAIL), inbox: boardInbox, about });
    await check({ attempt: fakeCheck(FAIL, FAIL), inbox: boardInbox, about: { ...about, release: 'def5678 (later)' } });
    assert.deepEqual(items().map((i) => [i.state, i.kind, i.division]), [['open', 'failed', 'testers']]);
    await check({ attempt: fakeCheck(PASS), inbox: boardInbox, about });
    assert.equal(boardInbox.find(), null);
    const file = JSON.parse(readFileSync(path.join(dir, 'board', 'inbox', `${items()[0].id}.json`), 'utf8'));
    assert.deepEqual([file.state, file.answer.by], ['answered', 'live-match']);
  } finally {
    if (prev === undefined) delete process.env.BOARD_DIR; else process.env.BOARD_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
