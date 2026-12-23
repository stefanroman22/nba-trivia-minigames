// node --test scripts/live-match/workflow.test.mjs (npm run test:live-match): .github/workflows/live-match.yml read as
// text. When it starts, that no secret reaches the browser step, and that the accounts are always locked again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (name) => readFileSync(path.join(ROOT, '.github', 'workflows', name), 'utf8').replace(/\r\n/g, '\n');
const text = read('live-match.yml');
const [head, body] = text.split('\n    steps:\n');
/** The steps, each from its `- ` line up to the next. */
const steps = body.split(/\n(?= {6}- )/).filter((s) => /^ {6}- /.test(s));
const step = (name) => { const s = steps.find((x) => x.includes(`- name: ${name}\n`)); assert.ok(s, `no step "${name}"`); return s; };
const nameOf = (file) => /^name: (.+)$/m.exec(read(file))[1].trim();

test('it runs daily, by hand, on a push to main, and after the probes and the relay deploy', () => {
  assert.match(head, /\n {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"\n/);
  assert.match(head, /\n {2}workflow_dispatch:\n/);
  assert.match(head, /\n {2}push:\n {4}branches: \[main\]\n/);
  const listens = JSON.parse(/\n {2}workflow_run:\n {4}workflows: (\[.*\])\n {4}types: \[completed\]\n/.exec(head)[1]);
  assert.deepEqual(listens, [nameOf('logic-live.yml'), nameOf('relay-deploy.yml')], 'the exact names of the two workflows');
  // Only the probes run a promotion starts; every completed relay deploy (a failed one may have replaced the relay too).
  assert.ok(head.includes(`workflow_run.name == '${listens[0]}' && github.event.workflow_run.event == 'workflow_dispatch'`));
  assert.ok(head.includes(`|| github.event.workflow_run.name == '${listens[1]}'\n`));
  assert.doesNotMatch(head, /conclusion/);
  assert.match(head, /\n {4}if: >-\n {6}github\.repository == 'stefanroman22\/nba-trivia-minigames'\n {6}&& \(/, 'never in a fork');
});

test('the promote job still starts the probes this listens to, after the new version is live', () => {
  assert.match(read('dev-ci.yml'), /gh workflow run logic-live\.yml/);
});

test('two runs never overlap: they share the two accounts', () => {
  assert.match(head, /concurrency:\n +group: live-match\n +cancel-in-progress: false\n/);
});

test('the database and Django secrets are in the open and lock steps only', () => {
  for (const secret of ['DATABASE_URL', 'DJANGO_SECRET_KEY']) {
    assert.ok(!head.includes(secret), `${secret} outside a step`);
    assert.deepEqual(steps.filter((s) => s.includes(secret)).map((s) => /- name: (.+)/.exec(s)?.[1]), ['Open the test accounts', 'Lock the test accounts'], secret);
  }
  assert.doesNotMatch(step('Play the live match'), /secrets\./);
  assert.deepEqual([...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort(), ['DATABASE_URL', 'DATABASE_URL', 'DJANGO_SECRET_KEY', 'DJANGO_SECRET_KEY'], 'no new secret');
});

test('decide, open the accounts, only then npm, play, and lock whenever the open step ran', () => {
  const npm = steps.findIndex((s) => /run: npm ci/.test(s));
  const at = ['Decide whether to play', 'Open the test accounts', 'Play the live match', 'Lock the test accounts'].map((n) => steps.indexOf(step(n)));
  assert.ok(at[0] < at[1] && at[1] < npm && npm < at[2] && at[2] < at[3], `${at} npm ${npm}`);
  assert.match(step('Decide whether to play'), /run\.mjs --decide /);
  assert.match(step('Lock the test accounts'), /\n {8}if: always\(\) && steps\.open\.outcome != 'skipped' && steps\.open\.outcome != ''\n/);
  // A skipped run opens nothing and plays nothing.
  for (const s of steps.slice(at[0] + 1, at[3])) assert.match(s, /\n {8}if: steps\.decide\.outputs\.run == 'true'/, s);
});

test('accounts that could not be opened reach the inbox, whichever step before that failed', () => {
  const s = step('Tell the owner the accounts could not be opened');
  assert.match(s, /if: failure\(\) && steps\.decide\.outputs\.run == 'true' && steps\.open\.outcome != 'success'\n/);
  assert.match(s, /run\.mjs --no-accounts /);
});

test('only the masked screenshots and the result leave the runner, and only on a failure', () => {
  const uploads = steps.filter((s) => s.includes('upload-artifact'));
  assert.equal(uploads.length, 1);
  assert.match(uploads[0], /if: failure\(\)/);
  assert.match(uploads[0], /\n {10}path: live-match-out\/\n/);
});

test('dev-ci.yml and relay-deploy.yml are as they are on dev', (t) => {
  const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' });
  if (git('rev-parse', '--verify', '--quiet', 'origin/dev').status !== 0) { t.skip('no origin/dev in this checkout'); return; }
  const base = git('merge-base', 'HEAD', 'origin/dev').stdout.trim();
  assert.equal(git('diff', base, '--', '.github/workflows/dev-ci.yml', '.github/workflows/relay-deploy.yml').stdout, '');
});
