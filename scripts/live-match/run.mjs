#!/usr/bin/env node
// The live match check: two hidden test players sign in on the live site and play one private-room match (MP-LIVE-01,
// scripts/ui-check/specs/live/match.spec.mjs). .github/workflows/live-match.yml runs it after every release and relay
// deploy and once a day; docs/testers/README.md, "The live match check".
//   node scripts/live-match/run.mjs --url <site> --api <api origin> --relay <relay origin>
//        [--trigger release|relay|daily|manual] [--release <sha>] [--run-url <url>] [--no-notify]
//   node scripts/live-match/run.mjs --decide [--trigger …] [--wait-live <sha>] [--run-url <url>] [--no-notify]
//        before any account is opened: waits for the site of that commit, and says whether to play at all (`run=true` or
//        `run=false` in $GITHUB_OUTPUT, and a `skipped` run record). Needs no npm install.
//   node scripts/live-match/run.mjs --no-accounts [--run-url <url>] [--no-notify]
//        the accounts could not be opened: the inbox item and a `failed` run record.
// Without --url/--api/--relay: production, from .env.production. Env:
//   LIVE_MATCH_ACCOUNTS       the file `manage.py live_test_accounts open --out <file>` wrote
//   LIVE_MATCH_PRODUCTION=1   required for any site that is not localhost; only the workflow sets it. A localhost run
//                             needs a localhost API and relay, and fails on any request to a production origin.
// Exit 0: passed (first or second try), decided or told; 1: failed twice; 2: could not run. Writes live-match-out/result.json
// and, on a failure, one masked screenshot per player. Everything printed or written is sanitized: the logs are public.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendOrigin, prodEnv } from '../logic-check/lib/app.mjs';
import { allItems } from '../lib/board-model.mjs';
import { openStore } from '../lib/board-store.mjs';
import { frontendState } from '../team/relay-deploy.mjs';
import { KEY, accountsItem, check, sanitize, summary } from './lib/outcome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'live-match-out');
const SITE = 'https://swishquest.com';
const TRIGGERS = ['release', 'relay', 'daily', 'manual'];
/** The spec stops itself at 110 s and Playwright at 130 s; this ends a process that hangs all the same. Two tries stay under 5 minutes. */
const ATTEMPT_MS = 140_000;
const WAIT_LIVE_MS = 10 * 60_000;
/** Never handed to the browser process: it needs none of them. */
const NOT_FOR_THE_BROWSER = ['GH_TOKEN', 'GITHUB_TOKEN', 'TEAM_STATE_TOKEN', 'DATABASE_URL', 'DJANGO_SECRET_KEY'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const o = { trigger: 'manual', notify: true };
  const value = { '--url': 'url', '--api': 'api', '--relay': 'relay', '--trigger': 'trigger', '--release': 'release', '--run-url': 'runUrl', '--wait-live': 'waitLive' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--no-notify') { o.notify = false; continue; }
    if (argv[i] === '--decide' || argv[i] === '--no-accounts') { o.mode = argv[i].slice(2); continue; }
    if (!value[argv[i]] || argv[i + 1] === undefined) throw new Error(`unknown or incomplete argument ${argv[i]}`);
    o[value[argv[i]]] = argv[++i];
  }
  if (o.waitLive && o.mode !== 'decide') throw new Error('--wait-live goes with --decide');
  if (!TRIGGERS.includes(o.trigger)) throw new Error(`--trigger must be one of ${TRIGGERS.join(', ')}`);
  return o;
}

const isLocal = (url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);

/** The origins to test and the ones no request may reach, or an error: a run is all production (opted in) or all localhost. */
export function targets(o, env = process.env, live = prodEnv(ROOT)) {
  const prod = { site: SITE, api: backendOrigin(live.VITE_BACKEND_URL), relay: live.VITE_SOCKET_URL };
  const t = { site: o.url || prod.site, api: o.api || prod.api, relay: o.relay || prod.relay };
  for (const k of Object.keys(t)) t[k] = new URL(t[k]).origin;
  if (!isLocal(t.site)) {
    if (env.LIVE_MATCH_PRODUCTION !== '1') throw new Error(`${t.site} is not localhost: only the "Live match check" workflow may run against it (LIVE_MATCH_PRODUCTION=1)`);
    return { ...t, forbidden: [] };
  }
  if (!isLocal(t.api) || !isLocal(t.relay)) throw new Error('a localhost --url needs a localhost --api and --relay');
  return { ...t, forbidden: Object.values(prod) };
}

const gh = (...args) => {
  const r = spawnSync('gh', args, { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
  if (r.status !== 0) throw new Error(`gh ${args[0]}: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
  return JSON.parse(r.stdout || 'null');
};

/** A reason to leave this run to a later one, or null. */
async function skipReason(o, log) {
  if (o.waitLive) {
    const end = Date.now() + WAIT_LIVE_MS;
    let state = null;
    while (state !== 'success') {
      try { state = frontendState(gh('api', `repos/${process.env.GITHUB_REPOSITORY || '{owner}/{repo}'}/commits/${o.waitLive}/statuses?per_page=100`)); } catch (e) { log(e.message); }
      if (state === 'failure') return 'the site of this commit failed to deploy';
      if (state !== 'success' && Date.now() > end) return 'the site of this commit was not live after 10 minutes';
      if (state !== 'success') { log(`waiting for the site of ${o.waitLive.slice(0, 7)} (${state || 'no status yet'})`); await sleep(20_000); }
    }
  }
  if (o.trigger === 'release') {
    // New site, old relay: a mismatch that ends with the deploy in flight, which starts its own run of this check.
    try {
      if (gh('run', 'list', '--workflow', 'relay-deploy.yml', '--limit', '10', '--json', 'status').some((r) => r.status !== 'completed')) return 'a relay deploy is in progress; the run after it checks this release';
    } catch (e) { log(`relay deploys not read (${e.message}): checking now`); }
  }
  return null;
}

/** "abc1234 (subject)" of the release a run follows; null for the daily and the manual run. */
function releaseText(o) {
  if (!['release', 'relay'].includes(o.trigger)) return null;
  const r = spawnSync('git', ['log', '-1', '--format=%h (%s)', o.release || 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : (o.release || '').slice(0, 7) || null;
}

function kill(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

/** One Playwright process running MP-LIVE-01. → { ok, step, message, ms } */
function playOnce(t, clean) {
  const stageFile = path.join(OUT, 'stage.json');
  rmSync(stageFile, { force: true });
  const env = { ...process.env, UI_CHECK_MODE: 'prod', UI_CHECK_ENV: 'live', UI_CHECK_LIVE_URL: t.site, LIVE_MATCH_API: t.api, LIVE_MATCH_RELAY: t.relay, LIVE_MATCH_FORBIDDEN: t.forbidden.join(','), LIVE_MATCH_OUT: OUT,
    UI_CHECK_REPO: ROOT, UI_CHECK_RUN: `../live-match/${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}` }; // its own folder: never a UI check run
  for (const k of NOT_FOR_THE_BROWSER) delete env[k];
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', 'scripts/ui-check', '--project', 'mp-live', '--workers', '1'],
      { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    let tail = '';
    const print = (chunk) => {
      const lines = (tail + chunk).split('\n');
      tail = lines.pop();
      for (const l of lines) console.log(clean(l));
    };
    child.stdout.on('data', print);
    child.stderr.on('data', print);
    const timer = setTimeout(() => kill(child), ATTEMPT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (tail) console.log(clean(tail));
      let stage = null;
      try { stage = JSON.parse(readFileSync(stageFile, 'utf8')); } catch { /* it never reached the first step */ }
      rmSync(stageFile, { force: true });
      const ok = code === 0 && !!stage?.ok;
      const step = ok || !stage ? null : stage.step || 'finish the check';
      // eslint-disable-next-line no-control-regex
      const message = ok ? '' : clean((stage?.message || `the browser process ended with ${code} before the first step`).replace(/\x1b\[[0-9;]*m/g, ''));
      resolve({ ok, step, message, ms: Date.now() - t0 });
    });
  });
}

const notify = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'notify.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  for (const l of `${r.stdout}${r.stderr}`.trim().split('\n').filter(Boolean)) console.log(`notify ${args[0]}: ${l}`);
};

/** The team board's inbox through scripts/notify.mjs. */
export const boardInbox = {
  find: () => { try { return allItems(openStore().read()).find((i) => i.state === 'open' && i.key === KEY) || null; } catch (e) { console.log(`live-match: the inbox could not be read (${e.message})`); return null; } },
  open: (item) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'live-match-'));
    writeFileSync(path.join(dir, 'item.json'), JSON.stringify(item));
    notify('fail', path.join(dir, 'item.json'));
    rmSync(dir, { recursive: true, force: true });
  },
  close: () => notify('resolve', '--key', KEY, '--note', 'the live match check passes again'),
};

function record(o, status, text, startedAt) {
  if (!o.notify) return;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'live-match-'));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ startedAt, url: o.runUrl || null }));
  notify('run', '--division', 'testers', '--name', 'live-match', '--status', status, '--summary', text, '--record', path.join(dir, 'run.json'));
  rmSync(dir, { recursive: true, force: true });
}

async function decideRun(o, startedAt) {
  const log = (m) => console.log(`live-match: ${sanitize(m)}`);
  const skip = await skipReason(o, log);
  log(skip ? `skipped: ${skip}` : 'the check can run');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${!skip}\n`);
  if (skip) record(o, 'skipped', `The live match check was skipped: ${skip}.`, startedAt);
  return 0;
}

/** One item while it lasts: an open item of this check, whatever opened it, is enough. */
export function tellNoAccounts(o, startedAt, inbox = boardInbox) {
  if (o.notify && !inbox.find()) inbox.open(accountsItem(o));
  record(o, 'failed', 'The live match check could not open its two test players, so the live site was not checked.', startedAt);
  return 0;
}

export async function main(argv) {
  const startedAt = new Date().toISOString();
  let o, t, secrets;
  try {
    o = parseArgs(argv);
    if (o.mode === 'decide') return await decideRun(o, startedAt);
    if (o.mode === 'no-accounts') return tellNoAccounts(o, startedAt);
    t = targets(o);
    const file = process.env.LIVE_MATCH_ACCOUNTS;
    if (!file || !existsSync(file)) throw new Error('LIVE_MATCH_ACCOUNTS must name the file `manage.py live_test_accounts open` wrote');
    secrets = JSON.parse(readFileSync(file, 'utf8')).flatMap((a) => [a.password, a.email]);
  } catch (e) { console.error(`live-match: ${e.message}`); return 2; }
  const clean = (s) => sanitize(s, secrets);
  const log = (m) => console.log(`live-match: ${clean(m)}`);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const release = releaseText(o);
  const result = (r) => writeFileSync(path.join(OUT, 'result.json'), `${JSON.stringify({ ...r, release, trigger: o.trigger }, null, 2)}\n`);

  log(`${t.site} · api ${t.api} · relay ${t.relay} · ${o.trigger}${release ? ` · ${release}` : ''}`);
  const attempt = async (n) => {
    const a = await playOnce(t, clean);
    log(`try ${n}: ${a.ok ? 'passed' : `failed at "${a.step || 'starting the check'}"`} in ${Math.round(a.ms / 1000)} s`);
    return a;
  };
  const r = await check({ attempt, inbox: o.notify ? boardInbox : null, about: { release, runUrl: o.runUrl, trigger: o.trigger } });
  result({ ok: r.status === 'ok', attempts: r.attempts });
  record(o, r.status, summary(r.attempts), startedAt);
  if (r.status === 'ok') return 0;
  return r.attempts[r.attempts.length - 1].step ? 1 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(`live-match: ${sanitize(e.message)}`); process.exitCode = 2; });
}
