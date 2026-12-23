// node --test scripts/team/lib/deploy-budget.test.mjs — when a release may start (deploy-budget.mjs) and which
// branches the two vercel.json files deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DAILY_LIMIT, RESERVE, verdict } from './deploy-budget.mjs';

const now = Date.parse('2026-12-23T14:30:00Z');
const ago = (hours) => new Date(now - hours * 3_600_000).toISOString();
const status = (o = {}) => ({ context: 'Vercel – backend', state: 'success', description: 'Deployment has completed', created_at: ago(1), target_url: 'https://vercel.com/x/backend/a', ...o });
const limited = (o = {}) => status({ state: 'failure', description: 'Deployment rate limited — retry in 24 hours.', target_url: 'https://vercel.com/x?upgradeToPro=build-rate-limit', ...o });
const many = (n, o = {}, name = 'd') => Array.from({ length: n }, (_, i) => status({ target_url: `https://vercel.com/x/backend/${name}${i}`, ...o }));
const run = (release, pushed = []) => verdict({ pushed, release: { dev: release }, now });

test('a commit Vercel refused stops the release, in plain words', () => {
  const v = run([limited()]);
  assert.equal(v.ok, false);
  assert.match(v.message, /Release stopped: Vercel refused to deploy dev .*rate limited.*Nothing was pushed to main; try again later/);
});

test('one refused project is enough, on any of the commits', () => {
  assert.equal(run([status({ context: 'Vercel – nba-minigames' }), limited()]).ok, false);
  assert.equal(verdict({ pushed: [], release: { dev: [status()], main: [limited()] }, now }).ok, false);
});

test('a refusal older than 24 h, or followed by a newer deployment of the same project on any commit, does not stop it', () => {
  assert.equal(run([limited({ created_at: ago(25) })]).ok, true);
  assert.equal(run([status(), limited({ created_at: ago(2) })]).ok, true);
  assert.equal(run([limited({ created_at: ago(2) })], [status()]).ok, true);
});

test('what does not clear a refusal: the other project, a deployment that only finished later, a full day', () => {
  const refusal = limited({ created_at: ago(2) });
  assert.equal(run([refusal], [status({ context: 'Vercel – nba-minigames' })]).ok, false);
  assert.equal(run([refusal], [status(), status({ state: 'pending', created_at: ago(3) })]).ok, false);
  assert.equal(run([refusal], many(90)).ok, false);
});

test('one freed slot does not clear a refusal when Vercel refused that project again after it', () => {
  const at = (hours, name) => status({ created_at: ago(hours), target_url: `https://vercel.com/x/backend/${name}` });
  const check = (...pushed) => verdict({ pushed, release: { main: [limited({ created_at: ago(5) })] }, now }).ok;
  const again = limited({ created_at: ago(2) });
  assert.equal(check(at(3, 'a'), again), false);
  assert.equal(check(at(3, 'a'), again, at(2, 'tie')), false);
  assert.equal(check(at(3, 'a'), again, at(1, 'b')), true);
  assert.equal(check(at(3, 'a'), limited({ created_at: ago(2), context: 'Vercel – nba-minigames' })), true); // the other project's answer
});

test('a pushed commit that could not be read counts as two deployments', () => {
  const release = { dev: [] };
  assert.equal(verdict({ pushed: many(88), release, unreadable: 1, now }).ok, false);
  assert.equal(verdict({ pushed: many(87), release, unreadable: 1, now }).ok, true);
});

test('the reserve is kept: 89 deployments pass, 90 stop', () => {
  assert.equal(DAILY_LIMIT - RESERVE, 90);
  assert.equal(run([], many(89)).ok, true);
  const v = run([], many(90));
  assert.equal(v.ok, false);
  assert.match(v.message, /90 of 100 Vercel deployments used/);
});

test('one deployment counts once; cancelled ones count, refused, old and non-Vercel ones do not', () => {
  const pushed = [
    ...many(5), ...many(5, { state: 'pending', description: 'Vercel is deploying your app' }),
    status({ target_url: 'https://vercel.com/x/backend/cancelled', description: 'Canceled by Ignored Build Step' }),
    limited(), ...many(200, { created_at: ago(25) }, 'old'), ...many(200, { context: 'security/pr-scan' }),
  ];
  assert.equal(run([], pushed).count, 6);
});

for (const file of ['vercel.json', 'backend/vercel.json']) {
  test(`${file}: only main and dev deploy, and no ignoreCommand can skip main`, () => {
    const config = JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));
    const rules = config.git.deploymentEnabled;
    assert.deepEqual(rules, { '**': false, main: true, dev: true });
    // Vercel: minimatch patterns (Node's matchesGlob is minimatch too), a branch deploys when any matching rule is true, and when no rule matches
    // (https://vercel.com/docs/project-configuration/git-configuration)
    const deploys = (branch) => {
      const hits = Object.keys(rules).filter((p) => path.matchesGlob(branch, p));
      return !hits.length || hits.some((p) => rules[p]);
    };
    assert.deepEqual(['main', 'dev', 'review/x', 'claude/a/b', 'team-state'].map(deploys), [true, true, false, false, false]);
    assert.equal('ignoreCommand' in config, false);
  });
}
