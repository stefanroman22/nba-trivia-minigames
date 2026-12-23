#!/usr/bin/env node
// Start what a release needs after main moved, when nothing else does: the promote job (dev-ci.yml) pushes main with
// GITHUB_TOKEN, which fires no push workflow, but `gh workflow run` works with that token. Only that job calls this: a
// push of main with any other token fires the push triggers itself.
//   seo-audit.yml, smoke-daily.yml   always
//   relay-deploy.yml                 only when before..after changes multiplayer_server/ (its own push paths filter)
// A workflow that cannot be started is a warning and the rest still start: main is already pushed, so nothing here fails
// the promotion (exit 0). When it is the relay deploy, or when it cannot work out what to start, the owner gets the inbox
// item of a relay deploy that failed.
//   node scripts/team/release-workflows.mjs --before <sha> --after <sha> --dry-run    print, start nothing
// Outside GitHub Actions it starts nothing without --start. RELEASE_GH: the gh to run (tests pass a stub's full path).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openFailedItem } from './relay-deploy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RELAY = 'relay-deploy.yml';

/** The workflows a release of before..after starts, with their inputs: [{ file, inputs }]. */
export function workflowsToStart(changedFiles, { before, after }) {
  if (before === after) return [];
  const list = [{ file: 'seo-audit.yml', inputs: {} }, { file: 'smoke-daily.yml', inputs: {} }];
  if (changedFiles.some((f) => f.startsWith('multiplayer_server/'))) list.push({ file: RELAY, inputs: { before, after } });
  return list;
}

/** The `gh` arguments that start one of them on main. */
export function ghArgs({ file, inputs }, repo = process.env.GITHUB_REPOSITORY) {
  return ['workflow', 'run', file, '--ref', 'main', ...(repo ? ['-R', repo] : []), ...Object.entries(inputs).flatMap(([k, v]) => ['-f', `${k}=${v}`])];
}

/** Start each; a failure is logged and the next one still starts. run(args) → { ok, error }; relayFailed(error). */
export function startAll(list, { run, relayFailed, log = console.log }) {
  for (const w of list) {
    const r = run(ghArgs(w));
    if (r.ok) { log(`started ${w.file}`); continue; }
    log(`::warning::could not start ${w.file}: ${r.error}`);
    if (w.file === RELAY) relayFailed(r.error);
  }
}

function git(...a) {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a[0]}: ${(r.stderr || '').trim().split('\n')[0]}`);
  return r.stdout;
}

function gh(args) {
  const r = spawnSync(process.env.RELEASE_GH || 'gh', args, { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
  return { ok: r.status === 0, error: r.error?.message || (r.stderr || '').trim().split('\n').pop() || `gh exited ${r.status}` };
}

/** The workflows for a range, read from git. */
function plan(beforeRef, afterRef) {
  if (!beforeRef || !afterRef) throw new Error('--before <commit> and --after <commit> required');
  const [before, after] = [beforeRef, afterRef].map((c) => git('rev-parse', '--verify', `${c}^{commit}`).trim());
  // exact names: a rename out of multiplayer_server/ counts, a non-ASCII name is not quoted
  const files = git('diff', '--name-only', '--no-renames', '-z', before, after).split('\0').filter(Boolean);
  const list = workflowsToStart(files, { before, after });
  console.log(`release ${before.slice(0, 7)}..${after.slice(0, 7)}: ${files.length} changed file(s), ${list.length} workflow(s) to start`);
  return list;
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const after = arg('--after');
  if (argv.includes('--dry-run')) { for (const w of plan(arg('--before'), after)) console.log(`would run: gh ${ghArgs(w).join(' ')}`); return 0; }
  if (process.env.GITHUB_ACTIONS !== 'true' && !argv.includes('--start')) { console.error('release-workflows: not on GitHub Actions: nothing started (--dry-run prints the plan, --start starts it)'); return 2; }
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env;
  const relayFailed = (error) => openFailedItem({ sha: after || 'unknown', error, runUrl: run ? `${server}/${repo}/actions/runs/${run}` : null });
  try {
    startAll(plan(arg('--before'), after), { run: gh, relayFailed: (error) => relayFailed(`its deploy could not be started (${error})`) });
  } catch (e) {
    console.log(`::warning::could not work out what to start: ${e.message}`);
    relayFailed(`the release job could not work out what to start (${e.message})`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
