import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { changedPaths, commitDocs, toolingGit } from './git-commit.mjs';

const sh = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

function repos() {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mkt-git-'));
  const remote = path.join(base, 'remote.git');
  sh(base, 'init', '--quiet', '--bare', '-b', 'dev', remote);
  const seed = path.join(base, 'seed');
  sh(base, 'clone', '--quiet', remote, seed);
  mkdirSync(path.join(seed, 'docs', 'marketing'), { recursive: true });
  writeFileSync(path.join(seed, 'docs', 'marketing', 'decisions.json'), '{}\n');
  writeFileSync(path.join(seed, 'app.txt'), 'app\n');
  sh(seed, 'add', '.');
  sh(seed, 'commit', '--quiet', '-m', 'seed');
  sh(seed, 'push', '--quiet', 'origin', 'HEAD:dev');
  const work = path.join(base, 'work');
  sh(base, 'clone', '--quiet', '-b', 'dev', remote, work);
  return { remote, seed, work };
}

const gitFor = (root) => {
  const g = toolingGit({ root, ci: false });
  return (args) => (['commit'].includes(args[0]) ? spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' }) : g(args));
};

test('commits only docs/marketing and pushes to dev; nothing to do when unchanged', () => {
  const { remote, work } = repos();
  const git = gitFor(work);
  assert.deepEqual(commitDocs({ git, root: work, runId: 'r0' }), { status: 'nothing' });
  writeFileSync(path.join(work, 'docs', 'marketing', 'owner-decisions.md'), '# list\n');
  writeFileSync(path.join(work, 'app.txt'), 'changed by an agent\n');
  assert.deepEqual(changedPaths(git), ['docs/marketing/owner-decisions.md']);
  const r = commitDocs({ git, root: work, runId: 'r1' });
  assert.equal(r.status, 'pushed');
  assert.equal(sh(remote, 'log', '-1', '--format=%s', 'dev'), 'marketing: weekly run r1');
  assert.equal(sh(remote, 'show', 'dev:app.txt'), 'app', 'files outside docs/marketing are never committed');
});

test('dev moved during the run: fast-forward first, keep the run\'s files, then push', () => {
  const { remote, seed, work } = repos();
  writeFileSync(path.join(seed, 'other.txt'), 'pipeline\n');
  sh(seed, 'add', '.');
  sh(seed, 'commit', '--quiet', '-m', 'pipeline ship');
  sh(seed, 'push', '--quiet', 'origin', 'HEAD:dev');
  writeFileSync(path.join(work, 'docs', 'marketing', 'decisions.json'), '{"decisions":[]}\n');
  const r = commitDocs({ git: gitFor(work), root: work, runId: 'r2' });
  assert.equal(r.status, 'pushed');
  assert.equal(sh(remote, 'log', '-2', '--format=%s', 'dev'), 'marketing: weekly run r2\npipeline ship');
  assert.equal(sh(remote, 'show', 'dev:docs/marketing/decisions.json'), '{"decisions":[]}');
});
