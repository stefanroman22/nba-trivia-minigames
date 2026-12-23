#!/usr/bin/env node
// The rehearsal of the release recovery: a release that breaks login, on a bare repository and a local stack in one work
// directory. No production access: every git remote is that bare repository, and so are the board and the emergency record.
//   node scripts/release-recovery/rehearse.mjs --work <new dir> --venv <python venv with backend/requirements.txt>
//        [--ports django=8130,socket=4130,web=5303] [--from <repo with refs/remotes/origin/main and dev>]
// Stand-ins, named in the record: the security gate (--gate none), the Vercel deploy (the stack runs the checkout of the
// bare main), the team run and the owner's OK (a scripted fix), the neighbours (--neighbours, not the full selection).
// Prints one line per step and a markdown table. Exit 0: every step went as expected, 1: one did not.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../check-core/lib/home.mjs';
import { isLocalRemote } from './lib/git.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const die = (m) => { console.error(`rehearse: ${m}`); process.exit(1); };
if (!arg('work') || !arg('venv')) die('--work and --venv are required');
const work = path.resolve(arg('work')), venv = path.resolve(arg('venv')), from = path.resolve(arg('from', ROOT));
if (existsSync(work)) die(`${work} exists already; name a new directory`);
mkdirSync(work, { recursive: true });
const bare = path.join(work, 'remote.git'), app = path.join(work, 'app');
const CHECK = 'LC-AUTH-01', NEAR = 'LC-AUTH-02,LC-AUTH-04';
const VIEWS = 'backend/users/views.py', WORK_FILE = 'docs/rehearsal-released-work.md';
const env = { ...process.env, DJANGO_DEBUG: 'True', UI_CHECK_HOME: path.join(work, 'home'), UI_CHECK_PORTS: arg('ports', 'django=8130,socket=4130,web=5303'),
  TEAM_STATE_REMOTE: bare, TEAM_ATTACH_DIR: path.join(work, 'attachments') };
for (const k of ['BOARD_DIR', 'CHECKS_STATE_TOKEN', 'TEAM_STATE_BRANCH', 'CHECKS_STATE_BRANCH', 'UI_CHECK_RUN']) delete env[k];

const spawn = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, env, encoding: 'utf8', maxBuffer: 256 << 20, windowsHide: true });
const git = (cwd, ...a) => { const r = spawn('git', a, cwd); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}${r.stdout}`); return r.stdout.trim(); };
const steps = [];
/** Runs one step, times it, and stops the rehearsal when the result is not the expected one. */
function step(name, expected, fn) {
  const t = Date.now();
  let got;
  try { got = fn(); } catch (e) { got = e.message.trim().split('\n').slice(-3).join(' '); }
  const s = { name, expected, got, seconds: Math.round((Date.now() - t) / 1000) };
  steps.push(s);
  console.log(`rehearse: ${s.got === expected ? 'ok ' : 'NOT AS EXPECTED '} ${name}: ${s.got} (${s.seconds} s)`);
  if (s.got !== expected) { table(); process.exit(1); }
}
const table = () => {
  console.log('\n| Step | Result | Time |\n|---|---|---|');
  for (const s of steps) console.log(`| ${s.name} | ${s.got}${s.got === s.expected ? '' : ` (expected: ${s.expected})`} | ${s.seconds} s |`);
};
const log = (name, r) => writeFileSync(path.join(work, `${name}.log`), `${r.stdout}\n${r.stderr}`);
const WORD = { 0: 'passed', 1: 'failed' };
/** The check on what the clone has checked out, with a fresh stack. */
const check = (name) => { const r = spawn(process.execPath, [path.join(ROOT, 'scripts/logic-check/run.mjs'), '--only', CHECK, '--mode', 'dev', '--repo', app], ROOT); log(name, r); return `${CHECK} ${WORD[r.status] ?? `could not run (exit ${r.status})`}`; };
const cli = (name, ...a) => {
  const r = spawn(process.execPath, [path.join(ROOT, 'scripts/release-recovery/run.mjs'), ...a, '--cwd', app], ROOT);
  log(name, r);
  console.log(r.stdout.split('\n').filter((l) => l.startsWith('release-recovery:')).map((l) => `    ${l}`).join('\n') + r.stderr.split('\n').filter((l) => l.startsWith('release-recovery:')).join('\n'));
  return `exit ${r.status}`;
};
const APPLY = ['--stack', 'local', '--repo', app, '--gate', 'none', '--apply-board', '--apply-restore'];
const main = () => git(bare, 'rev-parse', 'main');
const toMain = () => { git(app, 'fetch', '-q', 'origin'); git(app, 'checkout', '-q', '-B', 'main', 'origin/main'); };
const commit = (message) => { git(app, 'commit', '-q', '-am', message); return git(app, 'rev-parse', 'HEAD'); };
const GOOD_LINE = '    if authenticated_user is None:', BAD_LINE = '    if authenticated_user is not None:';
/** The one line inside login_view, and only there. */
function swapLine(a, b) {
  const f = path.join(app, VIEWS), src = readFileSync(f, 'utf8');
  const at = src.indexOf(a, src.indexOf('def login_view('));
  if (at < 0) throw new Error(`login_view has no line "${a.trim()}"`);
  writeFileSync(f, src.slice(0, at) + b + src.slice(at + a.length));
}

let base, head, restored, fix, openId;
step('Set up: bare repository with main and dev, a clone of it', 'ready', () => {
  git(work, 'init', '-q', '--bare', bare);
  git(from, 'push', '-q', bare, 'refs/remotes/origin/main:refs/heads/main', 'refs/remotes/origin/dev:refs/heads/dev');
  git(work, 'clone', '-q', '-b', 'main', bare, app);
  if (!isLocalRemote(app, 'origin')) throw new Error('the remote is not on this machine');
  for (const [k, v] of [['user.name', 'rehearsal'], ['user.email', 'rehearsal@localhost']]) git(app, 'config', k, v);
  // hard links: the bundler refuses a node_modules that points outside the app
  for (const d of ['node_modules', 'multiplayer_server/node_modules']) { const r = spawn('cp', ['-aLl', path.join(from, d), path.join(app, d)], work); if (r.status !== 0) throw new Error(r.stderr); }
  symlinkSync(venv, path.join(app, 'backend', '.venv'));
  base = main();
  return 'ready';
});
step('Before the release', `${CHECK} passed`, () => check('1-before'));
writeFileSync(path.join(work, 'before.json'), JSON.stringify({ failing: [] }));
step('The release: one line breaks login, one file is new work; on main and dev', 'pushed', () => {
  swapLine(GOOD_LINE, BAD_LINE);
  writeFileSync(path.join(app, WORK_FILE), 'Released work that the restore must keep on dev.\n');
  git(app, 'add', WORK_FILE);
  head = commit('feat: rehearsal release');
  git(app, 'push', '-q', 'origin', 'HEAD:main');
  git(app, 'checkout', '-q', '-B', 'dev', 'origin/dev'); git(app, 'merge', '-q', '--no-edit', 'main'); git(app, 'push', '-q', 'origin', 'dev');
  toMain();
  return 'pushed';
});
step('Detected: the check after the release', `${CHECK} failed`, () => check('2-after-release'));
step('The path in a dry run', 'exit 0, nothing written', () => {
  const refs = git(bare, 'for-each-ref');
  const code = cli('3-dry-run', 'run', '--failed', CHECK, '--base', base, '--head', head, '--stack', 'local', '--repo', app);
  return `${code}, ${refs === git(bare, 'for-each-ref') ? 'nothing' : 'SOMETHING'} written`;
});
// exit 1: users/views.py is an owner-only surface, so the owner is told at once that the fix waits for him
step('The path: failed again on the retry, restored, ticket filed, owner told', 'exit 1, main has the last good files', () => {
  const code = cli('4-run', 'run', '--failed', CHECK, '--base', base, '--head', head, '--before', path.join(work, 'before.json'), ...APPLY);
  restored = main();
  return `${code}, main has ${git(bare, 'rev-parse', 'main^{tree}') === git(bare, 'rev-parse', `${base}^{tree}`) ? 'the last good files' : 'OTHER files'}`;
});
step('After the restore', `${CHECK} passed`, () => { toMain(); return check('5-after-restore'); });
step('The fix (stand-in for the team run and the owner\'s OK): reapply, one line, push, back-merge', 'on main and dev', () => {
  openId = JSON.parse(git(bare, 'show', 'checks-state:release-recovery.json')).open.id;
  const code = cli('6-reapply', 'reapply', '--emergency', openId);
  if (code !== 'exit 0') throw new Error(`reapply ${code}`);
  swapLine(BAD_LINE, GOOD_LINE);
  fix = commit('fix: rehearsal login');
  git(app, 'push', '-q', 'origin', 'HEAD:main');
  git(app, 'checkout', '-q', '-B', 'dev', 'origin/dev'); git(app, 'merge', '-q', '--no-ff', '-m', 'chore: back-merge main into dev', 'origin/main'); git(app, 'push', '-q', 'origin', 'dev');
  toMain();
  return 'on main and dev';
});
step('Checked again: the failed check and its neighbours', 'exit 0', () => cli('7-recheck', 'recheck', '--emergency', openId, '--fix-base', restored, '--fix-head', fix, '--neighbours', NEAR, ...APPLY));
step('What is left', 'work on main and dev, no break on either, history kept, emergency fixed', () => {
  for (const b of ['main', 'dev']) {
    git(bare, 'cat-file', '-e', `${b}:${WORK_FILE}`);
    if (git(bare, 'show', `${b}:${VIEWS}`).includes(BAD_LINE.trim())) throw new Error(`the break is still on ${b}`);
  }
  for (const [a, b] of [[head, 'main'], ['main', 'dev']]) git(bare, 'merge-base', '--is-ancestor', a, b);
  const { open, history } = JSON.parse(git(bare, 'show', 'checks-state:release-recovery.json'));
  if (open || history[0].outcome !== 'fixed') throw new Error('the emergency is not closed as fixed');
  console.log(`    ticket ${history[0].ticket}: ${spawn(process.execPath, [path.join(ROOT, 'scripts/board.mjs'), 'get-card', history[0].ticket], ROOT).stdout.match(/"status": "([^"]+)"/)?.[1]}`);
  return 'work on main and dev, no break on either, history kept, emergency fixed';
});
table();
