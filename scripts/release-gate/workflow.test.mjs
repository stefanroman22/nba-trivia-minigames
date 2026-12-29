// node --test scripts/release-gate/*.test.mjs — what the workflow files must keep true: a test run can never promote, the
// promotion needs the gate, the gate itself can change nothing, and only the owner can leave it out. Text checks per job,
// plus the two shell steps that decide something (the skip, the push to main), run for real against a throwaway repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STATUS_CONTEXT } from './lib/gate.mjs';

const read = (f) => readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const code = (yml) => yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const DEV = code(read('dev-ci.yml')), GATE = code(read('release-gate.yml')), RUN = code(read('checks-parallel.yml')), PLAYERS = code(read('test-site.yml')), AUTO = code(read('auto-promote.yml'));

/** { job id: its text }, and what comes before `jobs:`. */
function split(yml) {
  const [head, body] = yml.split(/^jobs:\n/m);
  const jobs = {};
  let id = null;
  for (const l of body.split('\n')) {
    const m = /^ {2}([\w-]+):$/.exec(l);
    if (m) jobs[id = m[1]] = '';
    else if (id) jobs[id] += `${l}\n`;
  }
  return { head, jobs };
}
/** A job-level key's text, a folded value joined to one line. */
function key(job, name) {
  const lines = job.split('\n');
  const i = lines.findIndex((l) => l.startsWith(`    ${name}:`));
  if (i < 0) return '';
  const out = [lines[i].slice(name.length + 5)];
  for (let j = i + 1; j < lines.length && /^ {5,}\S/.test(lines[j]); j++) out.push(lines[j].trim());
  return out.join(' ').replace(/^\s*>-/, '').trim();
}
/** The `run: |` script of the step whose text contains `marker`. */
function script(job, marker) {
  const step = job.split(/^ {6}- /m).find((s) => s.includes(marker));
  const lines = step.slice(step.indexOf('run: |\n') + 7).split('\n');
  const end = lines.findIndex((l) => l.trim() && !l.startsWith('          '));
  return lines.slice(0, end < 0 ? undefined : end).map((l) => l.slice(10)).join('\n');
}
const dev = split(DEV), gate = split(GATE), run = split(RUN);
const writes = (t) => /:\s*write\b|write-all/.test(t);

test('the checks: read-only, no secret, on the commit they are given, and not on a push to dev', () => {
  assert.ok(!writes(RUN) && !writes(PLAYERS), 'a check workflow asks for a write permission');
  for (const y of [RUN, GATE]) assert.ok(!/secrets/.test(y), 'a gate workflow uses a secret');
  assert.match(run.head, /^ {2}workflow_call:/m);
  assert.match(run.head, /push:\n {4}branches: \["ci-test\/checks-parallel\*\*"\]/);
  assert.ok(!/^ {2}(push|schedule|pull_request):/m.test(split(PLAYERS).head));
  // every checkout: the tested commit, and no token left in the checkout the app runs in
  const checkouts = RUN.split(/- uses: actions\/checkout@/).slice(1);
  assert.equal(checkouts.length, 4);
  for (const c of checkouts) assert.match(c.slice(0, 160), /ref: \$\{\{ inputs\.sha \|\| github\.sha \}\}\n\s+persist-credentials: false/);
  assert.match(run.jobs.lanes, /fail-fast: false/);
  assert.match(run.jobs.plan, /head_repository_id == \.workflow_run\.repository_id/); // a fork's artifact is never built on
});

test('release-gate.yml: hotfix branches and PRs to main; writes one commit status and nothing else', () => {
  assert.match(gate.head, /push:\n {4}branches: \["security-gate\/\*\*"\]/);
  assert.match(gate.head, /pull_request:\n {4}branches: \[main\]/);
  assert.ok(!/pull_request_target|workflow_dispatch/.test(GATE));
  for (const [id, j] of Object.entries(gate.jobs)) assert.ok(!/(contents|actions|pull-requests|deployments): write/.test(j), id);
  assert.equal(key(gate.jobs.gate, 'permissions'), 'contents: read actions: read');
  for (const id of ['pending', 'status']) assert.ok(gate.jobs[id].includes(`context=${STATUS_CONTEXT}`), id);
  assert.match(gate.jobs.status, /needs\.gate\.result == 'success' && needs\.gate\.outputs\.result == 'pass' && 'success' \|\| 'failure'/);
});

test('dev-ci.yml: every job that can write runs on a dispatch only', () => {
  assert.match(dev.head, /push:\n {4}branches: \[dev, "ci-test\/release-gate\*\*"\]/);
  assert.match(dev.head, /^permissions:\n {2}contents: read$/m);
  const dispatchOnly = (id, seen = []) => {
    if (seen.includes(id)) return false;
    const cond = key(dev.jobs[id], 'if');
    if (/^github\.event_name == 'workflow_dispatch'/.test(cond) && !/^[^(]*\|\|/.test(cond)) return true;
    // without its own condition a job is skipped when any job it needs is
    return !cond && key(dev.jobs[id], 'needs').replace(/[[\],]/g, ' ').split(/\s+/).filter(Boolean).some((n) => dispatchOnly(n, [...seen, id]));
  };
  const writers = Object.keys(dev.jobs).filter((id) => writes(dev.jobs[id]));
  assert.deepEqual(writers.sort(), ['gate-report', 'gate-skip', 'promote', 'promote-pr', 'security-gate']);
  for (const id of writers) assert.ok(dispatchOnly(id), `${id} can run on a push`);
  for (const [id, j] of Object.entries(dev.jobs)) if (/git push|gh workflow run|gh pr (create|merge)|secrets/.test(j)) assert.ok(dispatchOnly(id), `${id} pushes, dispatches or uses a secret on a push`);
});

test('dev-ci.yml: the test run calls the gate read-only and only prints', () => {
  const t = dev.jobs['functional-gate-test'];
  assert.equal(key(t, 'permissions'), 'contents: read actions: read');
  assert.match(key(t, 'if'), /^github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/heads\/ci-test\/release-gate'\)$/);
  assert.equal(key(dev.jobs['promote-dry'], 'permissions'), '{}');
  assert.equal((dev.jobs['promote-dry'].match(/run:/g) || []).length, 1);
  assert.match(dev.jobs['promote-dry'], /- run: echo "/);
});

test('dev-ci.yml: these tests run in the lint job, which the promotion needs', () => {
  assert.match(dev.jobs.lint, /^ {6}- run: node --test scripts\/release-gate\/\*\.test\.mjs$/m);
  assert.equal(key(dev.jobs.lint, 'if'), '');
  assert.match(key(dev.jobs.promote, 'needs'), /\[lint,/);
});

test('dev-ci.yml: the SEO check never runs on dev, and stops a promotion before its PR (owner, 2026-12-28)', () => {
  assert.equal(key(dev.jobs['seo-pages'], 'if'), "github.event_name == 'workflow_dispatch'");
  assert.match(key(dev.jobs['promote-pr'], 'needs'), /[ []seo-pages[\],]/);
  assert.equal(key(dev.jobs['promote-pr'], 'if'), "github.event_name == 'workflow_dispatch'"); // no always(): a failed need stops it
});

test('dev-ci.yml: the promotion needs the gate\'s pass on the scanned commit, or the owner\'s skip', () => {
  const p = dev.jobs.promote;
  for (const n of ['lint', 'security', 'security-gate', 'same-ui', 'functional-gate', 'test-site', 'gate-report', 'gate-skip']) assert.match(key(p, 'needs'), new RegExp(`[\\[ ]${n}[\\],]`), n);
  assert.match(dev.jobs['functional-gate'], /sha: \$\{\{ needs\.security-gate\.outputs\.sha \}\}/);
  assert.match(dev.jobs['test-site'], /sha: \$\{\{ needs\.security-gate\.outputs\.sha \}\}/);

  // The condition itself, for every way the needed jobs can end.
  const cond = key(p, 'if');
  const allowed = (o = {}) => {
    const s = { event: 'workflow_dispatch', cancelled: false, lint: 'success', security: 'success', sg: 'success', sgOut: 'pass', ui: 'success', players: 'success', fg: 'success', fgOut: 'pass', report: 'success', skip: 'skipped', skipped: '', ...o };
    const github = { event_name: s.event };
    const needs = { lint: { result: s.lint }, security: { result: s.security }, 'security-gate': { result: s.sg, outputs: { result: s.sgOut } }, 'same-ui': { result: s.ui }, 'test-site': { result: s.players }, 'functional-gate': { result: s.fg, outputs: { result: s.fgOut } }, 'gate-report': { result: s.report }, 'gate-skip': { result: s.skip, outputs: { skipped: s.skipped } } };
    const js = cond.replace(/needs\.([\w-]+)/g, "needs['$1']").replace(/==/g, '===');
    return new Function('github', 'needs', 'cancelled', `return (${js});`)(github, needs, () => s.cancelled);
  };
  assert.equal(allowed(), true);
  const skip = { fg: 'skipped', fgOut: '', players: 'skipped', report: 'skipped', skip: 'success', skipped: 'true' };
  assert.equal(allowed(skip), true);
  for (const bad of [{ event: 'push' }, { cancelled: true }, { lint: 'failure' }, { security: 'failure' }, { sg: 'failure' }, { sgOut: 'fail' }, { sgOut: '' },
    { fg: 'failure', fgOut: 'fail' }, { fg: 'failure' }, { fg: 'cancelled', fgOut: '' }, { fg: 'skipped', fgOut: '' }, { fgOut: '' }, { report: 'failure' }, { ui: 'failure' }, { players: 'failure' }, { players: 'skipped' }, { ...skip, ui: 'failure' },
    { ...skip, skip: 'failure' }, { ...skip, skipped: '' }, { ...skip, lint: 'failure' }, { ...skip, sgOut: 'fail' }]) assert.equal(allowed(bad), false, JSON.stringify(bad));
});

test('auto-promote.yml cannot skip the gate, and no ci-test branch starts it or a relay deploy', () => {
  assert.ok(!/skip_functional_gate|skip_reason/.test(read('auto-promote.yml')));
  assert.match(AUTO, /workflow_run:\n {4}workflows: \["Dev CI and Promote"\]\n {4}types: \[completed\]\n {4}branches: \[dev\]/);
  assert.match(code(read('relay-deploy.yml')), /push:\n {4}branches: \[main\]/);
});

// --- the steps that decide ---------------------------------------------------------------------------------------
const posix = { skip: process.platform === 'win32' && 'the steps run on GitHub\'s Linux runner' };
const bash = (text, env, cwd) => spawnSync('bash', ['-e', '-c', text], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });

test('the skip: the owner, by hand, with a reason; anyone or anything else fails', posix, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-gate-'));
  const out = path.join(dir, 'out');
  const text = script(dev.jobs['gate-skip'], 'id: allowed');
  const go = (o = {}) => {
    writeFileSync(out, '');
    const r = bash(text, { ACTOR: 'owner', TRIGGERED_BY: 'owner', OWNER: 'owner', AUTO_SHA: '', REASON: 'the relay is down', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: path.join(dir, 'sum'), ...o });
    return [r.status, readFileSync(out, 'utf8').trim()];
  };
  assert.deepEqual(go(), [0, 'skipped=true']);
  assert.deepEqual(go({ REASON: '$(touch pwned) "; exit 0 #' }), [0, 'skipped=true']); // text, never run
  for (const bad of [{ REASON: '' }, { REASON: '            ' }, { REASON: 'hotfix' }, { ACTOR: 'github-actions[bot]' }, { TRIGGERED_BY: 'someone' }, { AUTO_SHA: 'abc' }]) assert.deepEqual(go(bad), [1, ''], JSON.stringify(bad));
});

test('something visible that came in after the start stops the release', posix, () => {
  const text = script(dev.jobs['same-ui'], 'name: Compare with the commit');
  const work = mkdtempSync(path.join(os.tmpdir(), 'release-gate-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: work, encoding: 'utf8' }).trim();
  const commit = (f) => { mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); writeFileSync(path.join(work, f), f); git('add', '-A'); git('commit', '-qm', f); return git('rev-parse', 'HEAD'); };
  git('init', '-q');
  const start = commit('src/a.tsx'), backend = commit('backend/a.py'), ui = commit('src/b.tsx');
  const go = (to) => bash(text, { GITHUB_SHA: start, SCANNED: to }, work).status;
  assert.deepEqual([go(start), go(backend), go(ui)], [0, 0, 1]);
});

test('the push to main: only what the gate tested', posix, () => {
  const text = script(dev.jobs.promote, 'name: Merge dev into main and push');
  /** dev one commit ahead of main; `hotfix` = main has a commit dev lacks. */
  const setup = (hotfix) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'release-gate-')), origin = path.join(dir, 'origin.git'), work = path.join(dir, 'work'), bin = path.join(dir, 'bin');
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    execFileSync('git', ['init', '-q', '--bare', origin]);
    mkdirSync(work); mkdirSync(bin);
    writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$@" >> "${dir}/gh.log"\n`); chmodSync(path.join(bin, 'gh'), 0o755);
    writeFileSync(path.join(dir, 'gh.log'), '');
    git('init', '-q', '-b', 'main'); git('remote', 'add', 'origin', origin);
    git('config', 'user.name', 't'); git('config', 'user.email', 't@t'); git('config', 'commit.gpgsign', 'false');
    const commit = (f) => { writeFileSync(path.join(work, f), f); git('add', '-A'); git('commit', '-qm', f); return git('rev-parse', 'HEAD'); };
    commit('base');
    git('checkout', '-qb', 'dev'); const scanned = commit('feature');
    git('checkout', '-q', 'main'); if (hotfix) commit('hotfix');
    git('push', '-q', 'origin', 'main', 'dev');
    const before = git('rev-parse', 'origin/main');
    return (tested) => {
      const r = bash(text, { SCANNED: scanned, TESTED: tested, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'o/r', PATH: `${bin}:${process.env.PATH}` }, work);
      return { code: r.status, scanned, before, main: git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0], gh: readFileSync(path.join(dir, 'gh.log'), 'utf8') };
    };
  };
  const ff = setup(false)('pass');
  assert.deepEqual([ff.code, ff.main, ff.gh], [0, ff.scanned, '']);
  // main holds a hotfix dev lacks: the merge was never tested, so nothing is pushed
  const ahead = setup(true)('pass');
  assert.deepEqual([ahead.code, ahead.main, ahead.gh], [1, ahead.before, '']);
  // with the owner's skip it merges as before, and claims no functional pass
  const skipped = setup(true)('');
  assert.equal(skipped.code, 0);
  assert.notEqual(skipped.main, skipped.before);
  assert.match(skipped.gh, /security\/pr-scan/);
  assert.ok(!skipped.gh.includes(STATUS_CONTEXT));
});
