// Which three versions the upgrade check mixes, and their checkouts: git worktrees keyed by commit, installed and built.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../check-core/lib/home.mjs';
import { SetupError, childEnv, sh } from './procs.mjs';

const PRODUCT = ['backend', 'src', 'multiplayer_server', 'public', 'package.json', 'package-lock.json', 'next.config.ts'];

function git(...args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

export function commitOf(ref) {
  const r = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  if (!r.ok) throw new SetupError(`unknown version: ${ref} is not a commit in this clone`);
  return r.out;
}

/** The newest successful relay deploy on main. Its headSha is what runs: scripts/team/relay-deploy.mjs ends green only
 *  after `railway up` of that commit and a /health answer from the new instance. Not seen here: a deploy dispatched from
 *  another branch, and a rollback in the Railway dashboard. */
export function lastRelayDeploy() {
  const r = spawnSync('gh', ['run', 'list', '--workflow', 'relay-deploy.yml', '--branch', 'main', '--status', 'success', '--limit', '1', '--json', 'headSha,databaseId,createdAt'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `gh exited ${r.status}`).trim());
  return JSON.parse(r.stdout)[0] || null;
}

/** The relay production runs: the last successful deploy, else the given ref, else a setup error. Never main by default. */
export function resolveOldRelay({ lastDeploy = lastRelayDeploy, input = null } = {}) {
  let run = null, why = 'no successful relay deploy recorded';
  try { run = lastDeploy(); } catch (e) { why = `the relay deploys could not be read (${String(e.message).split('\n')[0]})`; }
  if (run) return { ref: run.headSha, source: `relay-deploy run ${run.databaseId} (${run.createdAt})` };
  if (input) return { ref: input, source: 'input' };
  throw new SetupError(`old relay version unknown: ${why} and no --old-relay given`);
}

export function headerLines({ old, candidate, dev, sameAsDev, relay, relaySource }) {
  return [
    `old (main)      ${old}`,
    `candidate       ${candidate}   product tree equals origin/dev ${dev}: ${sameAsDev ? 'yes' : 'no'}`,
    `old relay       ${relay}   source: ${relaySource}`,
  ];
}

export function resolveVersions({ old, candidate, oldRelay }) {
  const relay = resolveOldRelay({ input: oldRelay });
  const v = { old: commitOf(old), candidate: commitOf(candidate), dev: commitOf('origin/dev'), relay: commitOf(relay.ref), relaySource: relay.source };
  v.sameAsDev = git('diff', '--quiet', v.dev, v.candidate, '--', ...PRODUCT).ok;
  return v;
}

/** One directory per role, not per commit: on `main` the old and the candidate commit are the same, and each builds its own site. */
export const checkoutDir = (work, role, sha) => path.join(work, `${role}-${sha.slice(0, 12)}`);

/** A detached worktree of `sha` for `role`, reused when a --keep run left it. */
export function checkout(work, role, sha) {
  const dir = checkoutDir(work, role, sha);
  if (!existsSync(path.join(dir, '.git'))) {
    git('worktree', 'prune');
    const r = git('worktree', 'add', '--detach', '--force', dir, sha);
    if (!r.ok) throw new SetupError(`could not check out ${sha}: ${r.err}`);
  }
  return dir;
}

export const removeCheckout = (dir) => git('worktree', 'remove', '--force', dir);

/** Run `fn` unless `file` already holds `stamp` (a --keep run did it). */
async function once(file, stamp, fn) {
  if (existsSync(file) && readFileSync(file, 'utf8') === stamp) return;
  await fn();
  writeFileSync(file, stamp);
}

const npmCi = (name, cwd, logDir) => once(path.join(cwd, 'node_modules', '.upgrade-check'), 'installed', () => sh(name, 'npm', ['ci', '--no-audit', '--no-fund', '--prefer-offline'], { cwd, logDir }));

export const installRelay = (dir, name, logDir) => npmCi(`npm-ci-relay-${name}`, path.join(dir, 'multiplayer_server'), logDir);

/** Install and build one version's site with its own `npm run build`; `site` is the browser-side env it inlines. */
export async function buildSite(dir, name, site, logDir) {
  await npmCi(`npm-ci-${name}`, dir, logDir);
  await once(path.join(dir, '.next', 'UPGRADE_CHECK'), JSON.stringify(site), () => sh(`build-${name}`, 'npm', ['run', 'build'], { cwd: dir, env: childEnv(site), logDir }));
}

/** A venv with the version's backend/requirements.txt; versions with the same file share one. → its python. */
export async function venvFor(work, dir, logDir) {
  const requirements = path.join(dir, 'backend', 'requirements.txt');
  const key = createHash('sha256').update(readFileSync(requirements)).digest('hex').slice(0, 8);
  const venv = path.join(work, `venv-${key}`), python = path.join(venv, 'bin', 'python');
  await once(path.join(venv, 'installed'), key, async () => {
    await sh(`venv-${key}`, 'python3', ['-m', 'venv', '--clear', venv], { cwd: work, logDir });
    await sh(`pip-${key}`, python, ['-m', 'pip', 'install', '-q', '-r', requirements], { cwd: work, logDir });
  });
  return python;
}
