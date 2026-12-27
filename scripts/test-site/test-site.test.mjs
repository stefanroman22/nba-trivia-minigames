// node --test scripts/test-site/*.test.mjs (npm run test:test-site)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inboxItem, sanitize, summary } from './lib/outcome.mjs';
import { deployState, parseArgs, targets, tell } from './run.mjs';
import { testSitePolicy } from '../ui-check/lib/test-site.mjs';

const live = { VITE_BACKEND_URL: 'https://live-api.invalid/api', VITE_SOCKET_URL: 'https://live-relay.invalid' };
const ok = { check: 'TS-SOLO-01', ok: true, tries: 1, step: null }, bad = { check: 'TS-ONLINE-01', ok: false, tries: 2, step: 'log in' };

test('production is refused as a target, whichever part names it', () => {
  for (const a of [['--api', 'https://live-api.invalid'], ['--relay', 'https://live-relay.invalid/'], ['--site', 'https://swishquest.com'], ['--api', 'https://api.swishquest.com']]) {
    assert.throws(() => targets(parseArgs(a), live), /is production/, a.join(' '));
  }
  const t = targets(parseArgs([]), live);
  assert.equal(t.api, 'https://api-dev.swishquest.com');
  assert.ok(t.forbidden.includes('https://live-api.invalid') && t.forbidden.includes('https://live-relay.invalid'));
});

test('a page may write to the test site only, and reaches production in no way at all', () => {
  const { classify } = testSitePolicy(targets(parseArgs([]), live));
  for (const [m, u] of [['GET', 'https://swishquest.com/'], ['POST', 'https://live-api.invalid/api/login/'], ['WEBSOCKET', 'wss://live-relay.invalid/socket.io/']]) assert.equal(classify(m, u), 'block', u);
  assert.equal(classify('POST', 'https://api-dev.swishquest.com/api/login/'), 'allow');
  assert.equal(classify('WEBSOCKET', 'wss://relay-test-git-dev-stefanromanpers-5412s-projects.vercel.app/socket.io/'), 'allow');
  assert.equal(classify('GET', 'https://nba-minigames-data.vercel.app/x.json'), 'read');
  assert.equal(classify('POST', 'https://elsewhere.invalid/'), 'note');
});

test('sign-up runs only when asked', () => {
  assert.deepEqual(parseArgs([]).checks, ['TS-SOLO-01', 'TS-ONLINE-01']);
  assert.ok(parseArgs(['--signup']).checks.includes('TS-SIGNUP-01'));
  assert.throws(() => parseArgs(['--only', 'TS-NOPE']), /unknown check/);
});

test('the run starts only when both test deployments of the commit are live', () => {
  const st = (project, state) => ({ context: `Vercel – ${project}`, state });
  assert.equal(deployState([st('backend-test', 'success'), st('backend', 'failure')]).ready, false);
  assert.deepEqual(deployState([st('backend-test', 'success')]).waiting, ['relay-test']);
  assert.deepEqual(deployState([st('backend-test', 'failure'), st('relay-test', 'success')]).failed, ['backend-test']);
  assert.equal(deployState([st('backend-test', 'success'), st('relay-test', 'success')]).ready, true);
});

test('nothing secret is printed', () => {
  assert.equal(sanitize(`fill("pa.ss") as a@swishquest.test with eyJ${'a'.repeat(9)}.eyJb.c`, ['pa.ss']), 'fill("***") as *** with ***');
});

test('the owner reads what a player could not do; one open item while it lasts, closed by the next pass', () => {
  assert.match(summary([ok, bad]), /could not play each other online \(stopped at "log in"\)/);
  assert.ok(inboxItem([bad, { ...bad, check: 'TS-SOLO-01' }]).why.length <= 600);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'test-site-test-')), prev = process.env.BOARD_DIR;
  process.env.BOARD_DIR = path.join(dir, 'board');
  const states = () => JSON.parse(readFileSync(path.join(dir, 'board', 'inbox', 'index.json'), 'utf8')).items.map((i) => i.state);
  const about = { startedAt: new Date().toISOString() };
  try {
    tell([ok, bad], about); tell([ok, bad], about);
    assert.deepEqual(states(), ['open']);
    tell([ok], about);
    assert.deepEqual(states(), ['answered']);
  } finally {
    if (prev === undefined) delete process.env.BOARD_DIR; else process.env.BOARD_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the workflow never holds a production secret', () => {
  const text = readFileSync(new URL('../../.github/workflows/test-site.yml', import.meta.url), 'utf8');
  assert.deepEqual([...new Set([...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort(), ['TEST_PLAYER_PASSWORD']);
});
