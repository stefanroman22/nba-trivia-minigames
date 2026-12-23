// node --test scripts/check-core/relay-version.test.mjs — the relay's reported commit against a checkout, in a small
// repository of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { relayVersion } from './lib/relay-version.mjs';

test('current, behind, unknown and not reported', () => {
  const repo = mkdtempSync(path.join(os.tmpdir(), 'relay-version-'));
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (file, text) => { writeFileSync(path.join(repo, file), text); git('add', '-A'); git('commit', '-qm', file); return git('rev-parse', 'HEAD'); };
  try {
    git('init', '-q');
    mkdirSync(path.join(repo, 'multiplayer_server'));
    const old = commit('multiplayer_server/index.js', '1');
    const deployed = commit('multiplayer_server/index.js', '2');
    commit('README.md', 'later, and nothing of the relay');
    assert.deepEqual(relayVersion({ ok: true, commit: deployed }, repo), { label: deployed.slice(0, 7), state: 'current' });
    assert.deepEqual(relayVersion({ ok: true, commit: old }, repo), { label: old.slice(0, 7), state: 'behind' });
    assert.deepEqual(relayVersion({ ok: true, commit: '0123456789abcdef0123456789abcdef01234567' }, repo), { label: '0123456', state: 'unknown' });
    for (const h of [null, undefined, 'x', { ok: true }, { commit: 7 }, { commit: '--output=x' }, { commit: 'HEAD' }]) assert.deepEqual(relayVersion(h, repo), { label: 'not reported', state: 'unreported' });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
