// node --test scripts/team/release-workflows.test.mjs — which workflows a release starts, that one failing start stops
// neither the others nor the promotion, and the wiring in dev-ci.yml and relay-deploy.yml. No network: `gh` is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ghArgs, startAll, workflowsToStart } from './release-workflows.mjs';

const SCRIPT = fileURLToPath(new URL('./release-workflows.mjs', import.meta.url));
const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..');
const range = { before: 'aaaaaaa', after: 'bbbbbbb' };
const files = (list) => list.map((w) => w.file);

test('relay files changed: the relay deploy starts too, with the commits before and after', () => {
  const list = workflowsToStart(['src/app/page.tsx', 'multiplayer_server/src/index.js'], range);
  assert.deepEqual(files(list), ['seo-audit.yml', 'smoke-daily.yml', 'relay-deploy.yml']);
  assert.deepEqual(ghArgs(list[2], 'o/r'), ['workflow', 'run', 'relay-deploy.yml', '--ref', 'main', '-R', 'o/r', '-f', 'before=aaaaaaa', '-f', 'after=bbbbbbb']);
  assert.deepEqual(ghArgs(list[0], ''), ['workflow', 'run', 'seo-audit.yml', '--ref', 'main']);
});

test('no relay change: only the audit and the smoke; nothing promoted: nothing', () => {
  assert.deepEqual(files(workflowsToStart(['docs/multiplayer_server/x.md', 'infra/nba-relay/src/index.js'], range)), ['seo-audit.yml', 'smoke-daily.yml']);
  assert.deepEqual(workflowsToStart(['multiplayer_server/src/index.js'], { before: 'aaaaaaa', after: 'aaaaaaa' }), []);
});

test('a start that fails: a warning, the rest still start, a failed relay start is reported once', () => {
  const tried = [], failed = [], lines = [];
  startAll(workflowsToStart(['multiplayer_server/package.json'], range), {
    run: (args) => { tried.push(args[2]); return args[2] === 'smoke-daily.yml' ? { ok: true } : { ok: false, error: 'HTTP 403' }; },
    relayFailed: (error) => failed.push(error),
    log: (m) => lines.push(m),
  });
  assert.deepEqual(tried, ['seo-audit.yml', 'smoke-daily.yml', 'relay-deploy.yml']);
  assert.deepEqual(failed, ['HTTP 403']);
  assert.deepEqual(lines, ['::warning::could not start seo-audit.yml: HTTP 403', 'started smoke-daily.yml', '::warning::could not start relay-deploy.yml: HTTP 403']);
});

const inHistory = (c) => spawnSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: ROOT }).status === 0;
// the range of 2026-12-23, whose relay change was left behind
const RANGE = ['--before', '1bddb9d6', '--after', '8099a09b'];
const cannotRun = process.platform === 'win32' ? 'the gh stub is a shell script' : !(inHistory('1bddb9d6') && inHistory('8099a09b')) && 'needs the full git history';

/** The command with a `gh` stub that always fails. It is given by its full path and the real gh is never looked up; even
 *  if it were, there is no token, no login and no reachable host in this environment. */
function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-workflows-'));
  const calls = path.join(dir, 'calls.txt'), stub = path.join(dir, 'gh-stub');
  writeFileSync(stub, `#!/bin/sh\necho "$3" >> "${calls}"\necho "HTTP 403: Resource not accessible" >&2\nexit 1\n`);
  chmodSync(stub, 0o755);
  mkdirSync(path.join(dir, 'gh-config'));
  const env = {
    ...process.env, RELEASE_GH: stub, BOARD_DIR: path.join(dir, 'board'), TEAM_ATTACH_DIR: path.join(dir, 'att'),
    GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', GH_CONFIG_DIR: path.join(dir, 'gh-config'), GH_HOST: 'gh.invalid',
  };
  for (const k of ['GITHUB_ACTIONS', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID']) delete env[k];
  return {
    run: (args, extra = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...env, ...extra } }),
    calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []),
    items: () => { const f = path.join(env.BOARD_DIR, 'inbox/index.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).items : []; },
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test('the command: --dry-run prints the three workflows; outside Actions nothing starts without --start', { skip: cannotRun }, () => {
  const t = setup();
  try {
    const dry = t.run([...RANGE, '--dry-run'], { GITHUB_ACTIONS: 'true' });
    assert.equal(dry.status, 0, dry.stderr);
    for (const w of ['seo-audit.yml', 'smoke-daily.yml']) assert.match(dry.stdout, new RegExp(`would run: gh workflow run ${w} --ref main\n`));
    assert.match(dry.stdout, /would run: gh workflow run relay-deploy\.yml --ref main -f before=1bddb9d6[0-9a-f]{32} -f after=8099a09b[0-9a-f]{32}\n/);
    const refused = t.run(RANGE);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /not on GitHub Actions: nothing started/);
    assert.deepEqual([t.calls(), t.items()], [[], []]);
  } finally { t.done(); }
});

test('the command: gh failing every time still exits 0 and leaves one inbox item', { skip: cannotRun }, () => {
  const t = setup();
  try {
    const r = t.run([...RANGE, '--start']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(t.calls(), ['seo-audit.yml', 'smoke-daily.yml', 'relay-deploy.yml']);
    assert.equal(t.items().length, 1);
    assert.match(t.items()[0].why, /^Online play still runs the old version: its deploy could not be started \(HTTP 403: Resource not accessible\)\. What to do: /);
  } finally { t.done(); }
});

test('the command: a range git cannot read is a warning and an inbox item, never a red promotion', { skip: process.platform === 'win32' }, () => {
  const t = setup();
  try {
    for (const args of [['--before', 'nosuchcommit', '--after', 'HEAD'], ['--before', '', '--after', 'HEAD']]) {
      const r = t.run(args, { GITHUB_ACTIONS: 'true' });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^::warning::could not work out what to start: /m);
    }
    assert.deepEqual(t.calls(), []);
    assert.equal(t.items().length, 1);
    assert.match(t.items()[0].why, /could not work out what to start/);
  } finally { t.done(); }
});

const yml = (name) => readFileSync(path.join(ROOT, '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n');

test('relay-deploy.yml: the commits come from the inputs on a dispatch, from the event on a push', () => {
  const y = yml('relay-deploy.yml');
  assert.match(y, /\n {2}push:\n {4}branches: \[main\]\n {4}paths: \['multiplayer_server\/\*\*'\]\n {2}workflow_dispatch:\n {4}inputs:\n {6}before:\n/);
  assert.match(y, /\n {10}ref: \$\{\{ inputs\.after \|\| github\.sha \}\}/);
  assert.match(y, /\n {10}SHA: \$\{\{ inputs\.after \|\| github\.sha \}\}\n {10}BEFORE: \$\{\{ inputs\.before \|\| github\.event\.before \}\}\n/);
  assert.match(y, /\n {10}BY_HAND: \$\{\{ github\.event_name == 'workflow_dispatch' && !inputs\.before && !inputs\.after && '--by-hand' \|\| '' \}\}\n/);
  assert.match(y, /relay-deploy\.mjs --sha "\$SHA" --before "\$BEFORE" \$BY_HAND --run-url/);
  assert.doesNotMatch(y, /run:.*\$\{\{/);
});

test('dev-ci.yml: main is remembered right after the checkout, and the start step is the last of the promote job', () => {
  const job = yml('dev-ci.yml').split('\n  promote:\n')[1].split(/\n {2}[\w-]+:\n/)[0];
  const steps = job.split(/\n {6}- /).slice(1);
  assert.match(steps[0], /^uses: actions\/checkout@/);
  assert.match(steps[1], /id: before\n.*main=\$\(git rev-parse --verify -q "origin\/main\^\{commit\}"\)/);
  const last = steps.at(-1);
  assert.match(last, /if: \$\{\{ !cancelled\(\) && steps\.before\.outputs\.main != '' \}\}/);
  assert.match(last, /SCANNED: \$\{\{ needs\.security-gate\.outputs\.sha \}\}\n\s+JOB: \$\{\{ job\.status \}\}/);
  assert.match(last, /git merge-base --is-ancestor "\$SCANNED" origin\/main && ! git merge-base --is-ancestor "\$SCANNED" "\$BEFORE"; then\n/);
  assert.match(last, /node scripts\/team\/release-workflows\.mjs --before "\$BEFORE" --after "\$\(git rev-parse HEAD\)" \|\|\n/);
});
