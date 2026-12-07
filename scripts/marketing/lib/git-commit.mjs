// Commit the run's public docs (docs/marketing/…) and push them to dev, as the SEO run commits
// docs/seo/owner-actions.md (scripts/seo/run.mjs commitOwnerActions), for a list of paths under one directory: when dev
// moved during the run, HEAD is fast-forwarded first (the run's files kept in memory, reset, ff, written back). Only
// from a checkout whose HEAD is then origin/dev (the workflow's fresh dev checkout); never a force push.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const DOCS_DIR = 'docs/marketing';

/** git in `root`; the token (CI) as an http extraheader through git's env, as state-store.mjs storeGit. */
export function toolingGit({ root, token = null, ci = process.env.GITHUB_ACTIONS === 'true' }) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const k of ['DATABASE_URL', 'MARKETING_DATABASE_URL', 'DJANGO_SECRET_KEY']) delete env[k];
  if (token) {
    Object.assign(env, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    });
  }
  if (ci) Object.assign(env, { GIT_AUTHOR_NAME: 'nba-checks', GIT_AUTHOR_EMAIL: 'nba-checks@users.noreply.github.com', GIT_COMMITTER_NAME: 'nba-checks', GIT_COMMITTER_EMAIL: 'nba-checks@users.noreply.github.com' });
  return (args) => spawnSync('git', args, { cwd: root, env, encoding: 'utf8', windowsHide: true });
}

/** The paths under `dir` that differ from HEAD (modified, added, deleted, untracked). */
export function changedPaths(git, dir = DOCS_DIR) {
  const out = String(git(['status', '--porcelain', '--untracked-files=all', '--', dir]).stdout || '');
  return out.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop());
}

/** → { status: 'nothing'|'pushed'|'rejected'|'skipped', why?, files? } */
export function commitDocs({ git, root, runId, dir = DOCS_DIR, toLog = () => {} }) {
  const files = changedPaths(git, dir);
  if (!files.length) return { status: 'nothing' };
  if (git(['fetch', '--quiet', 'origin', 'dev']).status !== 0) return { status: 'skipped', why: 'git fetch origin dev failed' };
  const rev = (ref) => String(git(['rev-parse', ref]).stdout || '').trim();
  const head = rev('HEAD');
  if (!head) return { status: 'skipped', why: 'no HEAD' };
  if (head !== rev('FETCH_HEAD')) {
    const keep = new Map(files.map((f) => [f, existsSync(path.join(root, f)) ? readFileSync(path.join(root, f)) : null]));
    for (const f of files) rmSync(path.join(root, f), { force: true });
    git(['checkout', '--quiet', 'HEAD', '--', dir]);
    const ff = git(['merge', '--ff-only', '--quiet', 'FETCH_HEAD']);
    for (const [f, c] of keep) {
      const p = path.join(root, f);
      if (c === null) rmSync(p, { force: true });
      else { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, c); }
    }
    if (ff.status !== 0) { toLog(`${ff.stdout || ''}${ff.stderr || ''}`.trim()); return { status: 'skipped', why: 'the fast-forward to origin/dev failed' }; }
  }
  if (git(['merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD']).status !== 0) return { status: 'skipped', why: 'the checkout is not at origin/dev' };
  for (const args of [['add', '--all', '--', dir], ['commit', '--quiet', '-m', `marketing: weekly run ${runId}`, '--', dir]]) {
    const r = git(args);
    if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr || r.stdout).trim().split('\n').pop()}`);
  }
  const p = git(['push', '--porcelain', 'origin', 'HEAD:dev']);
  toLog(`${p.stdout || ''}${p.stderr || ''}`.trim());
  return { status: p.status === 0 ? 'pushed' : 'rejected', files };
}
