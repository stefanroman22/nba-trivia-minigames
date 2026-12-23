// node --test scripts/security/wait-status.test.mjs — wait-status.mjs against a local stand-in for GitHub's statuses API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./wait-status.mjs', import.meta.url));

/** Run the script against `statuses` (newest first, as the API answers) → { code, out, urls }. */
async function wait(statuses, args = []) {
  const urls = [];
  const server = createServer((req, res) => { urls.push(req.url); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(statuses)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { ...process.env, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GH_TOKEN: 'test', GITHUB_REPOSITORY: 'o/r' };
  const child = spawn(process.execPath, [SCRIPT, 'abc123', '--timeout-min', '0', '--every-sec', '0', ...args], { env });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const code = await new Promise((r) => child.on('close', r));
  server.close();
  return { code, out: out.trim(), urls };
}

const STATUSES = [
  { context: 'release-gate/functional', state: 'failure', description: 'blocked: AC-LOGIN-01' },
  { context: 'security/pr-scan', state: 'success', description: 'clean' },
  { context: 'release-gate/functional', state: 'success', description: 'an older run' },
];

test('without --context it still waits for security/pr-scan', async () => {
  const r = await wait(STATUSES);
  assert.deepEqual([r.code, r.out], [0, 'success clean']);
  assert.match(r.urls[0], /^\/repos\/o\/r\/commits\/abc123\/statuses/);
});

test('--context picks that status, newest first: a failure is exit 1', async () => {
  const r = await wait(STATUSES, ['--context', 'release-gate/functional']);
  assert.deepEqual([r.code, r.out], [1, 'failure blocked: AC-LOGIN-01']);
});

test('a status that never comes, or stays pending, is a timeout (exit 3), never a pass', async () => {
  const none = await wait(STATUSES.slice(1, 2), ['--context', 'release-gate/functional']);
  assert.deepEqual([none.code, none.out], [3, 'timeout no release-gate/functional status yet']);
  const pending = await wait([{ context: 'release-gate/functional', state: 'pending', description: 'running' }, ...STATUSES], ['--context', 'release-gate/functional']);
  assert.deepEqual([pending.code, pending.out], [3, 'timeout running']);
});

test('--context without a name is refused', async () => {
  assert.equal((await wait(STATUSES, ['--context'])).code, 2);
});
