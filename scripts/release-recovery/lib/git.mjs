// The git side of the release recovery: plumbing only, so no working tree or index is touched, and no push is ever
// forced. The fetch and the push are the state store's (check-core/lib/state-store.mjs storeGit). `remote`: a name or a path.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { storeGit } from '../../check-core/lib/state-store.mjs';

const WHO = { NAME: 'nba-release-recovery', EMAIL: 'nba-release-recovery@users.noreply.github.com' };

function git(cwd, args, { ok = [0], env = {} } = {}) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env }, encoding: 'utf8', maxBuffer: 256 << 20, windowsHide: true });
  if (r.error || !ok.includes(r.status)) throw new Error(`git ${args[0]}: ${r.error?.message || String(r.stderr).trim().split('\n').slice(-2).join(' ') || `exit ${r.status}`}`);
  return r;
}

const short = (sha) => sha.slice(0, 7);

/** The branch's head on the remote, fetched; throws when the branch is not there. */
export function remoteSha(cwd, remote, branch) {
  const sha = storeGit({ cwd, remote, branch }).fetch();
  if (!sha) throw new Error(`${remote} has no branch ${branch}`);
  return sha;
}

/** A sha or ref → its full commit sha; throws when this clone does not have it. */
export const commitOf = (cwd, ref) => git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).stdout.trim();

/** base..head → { commits: [{ sha, subject }], files: [{ status, path }] } (a rename is one D and one A) */
export function range(cwd, base, head) {
  const commits = git(cwd, ['log', '--format=%H%x00%s', `${base}..${head}`]).stdout.split('\n').filter(Boolean).map((l) => { const [sha, subject] = l.split('\0'); return { sha, subject }; });
  const parts = git(cwd, ['diff', '--name-status', '--no-renames', '-z', base, head]).stdout.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i += 2) files.push({ status: parts[i], path: parts[i + 1] });
  return { commits, files };
}

export const mergeBase = (cwd, a, b) => git(cwd, ['merge-base', a, b]).stdout.trim();
export const isAncestor = (cwd, a, b) => git(cwd, ['merge-base', '--is-ancestor', a, b], { ok: [0, 1] }).status === 0;
export const readAt = (cwd, sha, file) => git(cwd, ['show', `${sha}:${file}`]).stdout;

function commitTree(cwd, { tree, parents, message, date = null }) {
  const env = {};
  for (const who of ['AUTHOR', 'COMMITTER']) {
    env[`GIT_${who}_NAME`] = WHO.NAME; env[`GIT_${who}_EMAIL`] = WHO.EMAIL;
    if (date) env[`GIT_${who}_DATE`] = date;
  }
  return git(cwd, ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', message], { env }).stdout.trim();
}

/** One commit on `head` with the last good release's files: main's history stays as it is. */
export const restoreCommit = (cwd, { base, head, lastGood, id }) => commitTree(cwd, {
  tree: `${lastGood}^{tree}`, parents: [head],
  message: `revert: restore main to ${short(lastGood)}, release ${short(base)}..${short(head)} taken off (emergency ${id})`,
});

/**
 * The commit that puts the release back, on the restore commit. The same input gives the same sha everywhere (author,
 * date and message are fixed): the keep-merge makes it a parent of dev, and `run.mjs reapply` starts the fix on it.
 */
export function reapplyCommit(cwd, { restore, base, id }) {
  const head = commitOf(cwd, `${restore}^`);
  const date = git(cwd, ['show', '-s', '--format=%cd', '--date=raw', restore]).stdout.trim();
  return commitTree(cwd, { tree: `${head}^{tree}`, parents: [restore], date, message: `reapply: release ${short(base)}..${short(head)} (emergency ${id})` });
}

/**
 * Two merges on dev that keep dev's own files: the restore, then the reapply. → the second one's sha.
 * The first one drops what the restore did, so team/promote-gate.mjs never clears it: the next promotion is the owner's.
 * The second one makes the released files the merge base of the fix's back-merge. Without it the base would be the
 * restore, and git would keep the broken lines of dev without a conflict when the fix only takes them away again.
 * A release that dev does not hold yet (a hotfix before its back-merge) is merged in, or it would count as merged and
 * be missing.
 */
export function keepMerge(cwd, { devHead, head, restore, reapply, id }) {
  let tree = `${devHead}^{tree}`;
  if (!isAncestor(cwd, head, devHead)) {
    const r = git(cwd, ['merge-tree', '--write-tree', devHead, head], { ok: [0, 1] });
    if (r.status) throw new Error(`dev does not hold the release ${short(head)} yet and merging it conflicts`);
    tree = r.stdout.split('\n')[0].trim();
  }
  const kept = (parent, sha, what) => commitTree(cwd, { tree, parents: [parent, sha], message: `chore: back-merge ${what} ${short(sha)} into dev, dev's files kept (emergency ${id})` });
  return kept(kept(devHead, restore, 'restore'), reapply, 'reapply');
}

/** Fast-forward push of a commit made on `parent`. → { ok, why } */
export function pushFf(cwd, remote, sha, branch, parent = null) {
  try {
    return storeGit({ cwd, remote, branch }).push(sha, parent) === 'ok' ? { ok: true, why: null } : { ok: false, why: `${branch} moved on ${remote}` };
  } catch (e) { return { ok: false, why: e.message.split('\n')[0] }; }
}

export const deleteBranch = (cwd, remote, branch) => git(cwd, ['push', remote, '--delete', `refs/heads/${branch}`], { ok: [0, 1] }).status === 0;

/** True when the remote is a directory on this machine (a rehearsal or a test), never GitHub. */
export function isLocalRemote(cwd, remote) {
  const r = git(cwd, ['remote', 'get-url', remote], { ok: [0, 2, 128] });
  return existsSync((r.status === 0 ? r.stdout.trim() : remote).replace(/^file:\/\//, ''));
}

/** The fix worktree starts with the release put back: the reapply commit itself, or a merge of it when main moved on. */
export function applyReapply(cwd, { restore, base, id }) {
  if (git(cwd, ['status', '--porcelain', '--untracked-files=no']).stdout.trim()) throw new Error('the worktree has uncommitted changes');
  if (!isAncestor(cwd, restore, 'HEAD')) throw new Error(`the worktree is not cut from the restored main (${short(restore)})`);
  const reapply = reapplyCommit(cwd, { restore, base, id });
  git(cwd, ['merge', '--no-edit', reapply]);
  return reapply;
}

/** Lets a script that reads another clone (release-select reads its own checkout) see this clone's commits too. */
export const objectsOf = (cwd) => path.resolve(cwd, git(cwd, ['rev-parse', '--git-path', 'objects']).stdout.trim());
