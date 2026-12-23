// node --test scripts/team/relay-deploy.test.mjs — the pure parts of relay-deploy.mjs (which Vercel status gates the
// relay, how a new instance is told from the old one, the report line, the commit file), the guard against an older
// relay in a small repository, and the whole script without a RAILWAY_TOKEN against a plain directory as the board
// (BOARD_DIR). No network, nothing deployed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { failedItem, frontendState, isNewInstance, newerRelay, reportLine, switchTo, withCommitFile } from './relay-deploy.mjs';

const SCRIPT = fileURLToPath(new URL('./relay-deploy.mjs', import.meta.url));
const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..');
const HEAD = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

test('frontendState reads the newest nba-minigames Vercel status only', () => {
  assert.equal(frontendState([]), null);
  assert.equal(frontendState([{ context: 'Vercel – backend', state: 'success' }]), null);
  assert.equal(frontendState([{ context: 'Vercel – nba-minigames', state: 'pending' }, { context: 'Vercel – nba-minigames', state: 'success' }]), 'pending');
  assert.equal(frontendState([{ context: 'Vercel – nba-minigames', state: 'success' }]), 'success');
  assert.equal(frontendState([{ context: 'Vercel - nba-minigames', state: 'error' }]), 'failure');
});

test('isNewInstance: only an instance younger than the deploy counts', () => {
  const since = 1_000_000, now = since + 120_000;
  assert.equal(isNewInstance({ ok: true, uptimeS: 30 }, since, now), true);
  assert.equal(isNewInstance({ ok: true, uptimeS: 403394 }, since, now), false);
  assert.equal(isNewInstance({ ok: false, uptimeS: 3 }, since, now), false);
  assert.equal(isNewInstance(null, since, now), false);
});

test('reportLine names the commit, the run and what happened', () => {
  assert.equal(reportLine({ ok: true, sha: 'abcdef1234', runUrl: 'https://x/run/1', uptimeS: 41 }), '🚀 relay deployed (abcdef1 · https://x/run/1): new instance up, uptime 41s');
  assert.match(reportLine({ ok: true, sha: 'abcdef1234', liveRooms: 2 }), /deployed with 2 live room\(s\) after the idle wait/);
  assert.equal(reportLine({ ok: false, sha: 'abcdef1234', error: 'the RAILWAY_TOKEN secret is not set' }), '❌ relay NOT deployed (abcdef1): the RAILWAY_TOKEN secret is not set');
  assert.equal(reportLine({ ok: true, sha: 'abcdef1234', uptimeS: 4, confirmed: true }), '🚀 relay deployed (abcdef1): new instance up, uptime 4s · commit confirmed');
  assert.match(reportLine({ ok: true, sha: 'abcdef1234', uptimeS: 4, confirmed: false }), / · \/health does not report the commit$/);
  assert.equal(reportLine({ ok: true, sha: '1234567890', instead: 'abcdef1234', runUrl: 'https://x/run/1' }), '🚀 relay deployed (1234567, the newer main instead of abcdef1 · https://x/run/1): new instance up');
});

test('failedItem says what players get, why, and what to do', () => {
  const item = failedItem({ sha: 'abcdef1234', error: 'railway up exited 1', runUrl: 'https://x/run/1' }, 't-1');
  assert.deepEqual([item.kind, item.division, item.ticket, item.look], ['failed', 'team', 't-1', 'https://x/run/1']);
  assert.equal(item.title, 'Online play still runs the old version (relay deploy of abcdef1 failed)');
  assert.equal(item.why, 'Online play still runs the old version: railway up exited 1. What to do: fix that, then run "gh workflow run relay-deploy.yml --ref main" (or Actions → Relay deploy → Run workflow).');
});

test('without RAILWAY_TOKEN: exit 1 and one inbox item, still one after a second run', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'relay-deploy-test-'));
  try {
    const env = { ...process.env, BOARD_DIR: path.join(dir, 'board'), TEAM_ATTACH_DIR: path.join(dir, 'att') };
    delete env.RAILWAY_TOKEN;
    for (const run of [1, 2]) {
      const r = spawnSync(process.execPath, [SCRIPT, '--sha', HEAD], { encoding: 'utf8', env });
      assert.equal(r.status, 1, r.stderr);
      const { items } = JSON.parse(readFileSync(path.join(env.BOARD_DIR, 'inbox/index.json'), 'utf8'));
      assert.equal(items.length, 1, `run ${run}`);
      assert.deepEqual([items[0].kind, items[0].state], ['failed', 'open']);
      assert.match(items[0].title, /still runs the old version/);
      assert.match(items[0].why, /still runs the old version: the RAILWAY_TOKEN secret is not set/);
      assert.match(items[0].why, /gh workflow run relay-deploy\.yml --ref main/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('withCommitFile: the file is there during the upload and gone after it, also when the upload throws', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'relay-commit-'));
  const file = path.join(dir, 'commit.txt');
  try {
    assert.equal(withCommitFile(dir, HEAD, () => readFileSync(file, 'utf8')), `${HEAD}\n`);
    assert.equal(existsSync(file), false);
    assert.throws(() => withCommitFile(dir, HEAD, () => { throw new Error('upload'); }), /upload/);
    assert.equal(existsSync(file), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the commit file is not ignored: railway up skips ignored files', () => {
  assert.equal(spawnSync('git', ['check-ignore', '-q', 'multiplayer_server/commit.txt'], { cwd: ROOT }).status, 1);
  assert.doesNotMatch(readFileSync(path.join(ROOT, 'multiplayer_server/.railwayignore'), 'utf8'), /commit|\.txt/);
});

/** A repository with an origin: main holds relay 1 → docs → relay 2, and relay 2 reached origin after the clone. */
function repoWithNewerRelay() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'relay-guard-'));
  const git = (cwd, ...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: path.join(dir, cwd), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (file, text) => {
    mkdirSync(path.dirname(path.join(dir, 'dev', file)), { recursive: true });
    writeFileSync(path.join(dir, 'dev', file), text);
    git('dev', 'add', '-A'); git('dev', 'commit', '-qm', file); return git('dev', 'rev-parse', 'HEAD');
  };
  git('.', 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git('.', 'init', '-q', '-b', 'main', 'dev');
  git('dev', 'remote', 'add', 'origin', path.join(dir, 'origin.git'));
  const relay1 = commit('multiplayer_server/index.js', '1');
  const docs = commit('README.md', 'x');
  git('dev', 'push', '-q', 'origin', 'main');
  git('.', 'clone', '-q', 'origin.git', 'runner');
  const pushNewer = () => { const c = commit('multiplayer_server/index.js', '2'); git('dev', 'push', '-q', 'origin', 'main'); return c; };
  return { runner: path.join(dir, 'runner'), git, relay1, docs, pushNewer, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('newerRelay: only a relay change that main got after the commit counts', () => {
  const t = repoWithNewerRelay();
  try {
    assert.equal(newerRelay(t.docs, t.runner), null, 'the tip of main');
    assert.equal(newerRelay(t.relay1, t.runner), null, 'main moved on, the relay did not');
    const relay2 = t.pushNewer();
    assert.equal(newerRelay(t.relay1, t.runner), relay2, 'pushed after the checkout: main is fetched');
    assert.equal(newerRelay(relay2, t.runner), null);
    switchTo(relay2, t.runner);
    assert.equal(t.git('runner', 'rev-parse', 'HEAD'), relay2, 'what is uploaded and written to commit.txt');
    assert.equal(readFileSync(path.join(t.runner, 'multiplayer_server/index.js'), 'utf8'), '2');
    assert.throws(() => switchTo('0'.repeat(40), t.runner), /could not switch to the newer main 0000000/);
    const aside = t.git('runner', 'commit-tree', '-m', 'aside', `${t.relay1}^{tree}`);
    assert.equal(newerRelay(aside, t.runner), null, 'not on main');
  } finally { t.done(); }
});

test('an older commit: the newer main is deployed instead; the same commit run by hand (a rollback) is deployed itself', () => {
  const t = repoWithNewerRelay();
  try {
    const relay2 = t.pushNewer();
    // a copy of the script, so that its repository is this one; every request it makes is answered here
    const script = path.join(t.runner, 'scripts/team/relay-deploy.mjs');
    mkdirSync(path.dirname(script), { recursive: true });
    copyFileSync(SCRIPT, script);
    const stub = path.join(t.runner, 'fetch-stub.mjs');
    writeFileSync(stub, `globalThis.fetch = async (url) => {
      if (String(url).includes('/statuses')) return Response.json([{ context: 'Vercel – nba-minigames', state: 'success' }]);
      if (String(url).endsWith('/health')) return Response.json({ ok: true, rooms: 0, uptimeS: 9 });
      throw new Error('unexpected request ' + url);
    };`);
    const env = { ...process.env, RAILWAY_TOKEN: 'not-a-token', RAILWAY_SERVICE: 'svc', RELAY_URL: 'http://relay.invalid', BOARD_DIR: path.join(t.runner, 'board') };
    const run = (...a) => spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, script, '--sha', t.relay1, '--dry-run', ...a], { encoding: 'utf8', env });
    const [older, newer] = [t.relay1.slice(0, 7), relay2.slice(0, 7)];
    const instead = run();
    assert.equal(instead.status, 0, instead.stderr);
    assert.match(instead.stdout, new RegExp(`deploying ${newer} instead of ${older}\n[^]*frontend: production deploy of ${newer} is live\n[^]*dry run: would run npx[^]*relay deployed \\(${newer}, the newer main instead of ${older}\\)`));
    assert.doesNotMatch(instead.stdout, new RegExp(`frontend: production deploy of ${older}`));
    const rollback = run('--by-hand');
    assert.equal(rollback.status, 0, rollback.stderr);
    assert.match(rollback.stdout, new RegExp(`frontend: production deploy of ${older} is live\n[^]*dry run: would run npx[^]*relay deployed \\(${older}\\)`));
  } finally { t.done(); }
});
