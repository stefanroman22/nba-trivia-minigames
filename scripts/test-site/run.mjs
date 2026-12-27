#!/usr/bin/env node
// The test-site checks (TS-*, scripts/ui-check/specs/test-site/site.spec.mjs): the made-up players of the test site log in,
// play alone and play each other online, against the real test backend and its game server. docs/testers/README.md, "The
// test-site checks". .github/workflows/test-site.yml runs it after every push to dev.
//   node scripts/test-site/run.mjs [--signup] [--only TS-SOLO-01,…] [--wait <sha>] [--api <origin>] [--relay <origin>]
//        [--site <origin>] [--run-url <url>] [--no-notify]
//   --signup   also TS-SIGNUP-01, which makes one account and deletes it
//   --wait     first wait until the test backend and game server run that commit of dev (15 minutes at most)
//   --site     a site that is already running; without it this checkout is built and served on localhost:5173, because
//              dev.swishquest.com asks for the owner's Vercel log-in
// Env: TEST_PLAYER_PASSWORD, or VERCEL_TOKEN and VERCEL_ORG_ID to read it from the Vercel project `backend-test`.
// It refuses production, and no page can reach it (lib/test-site.mjs). A failed check runs once more; failed twice opens
// one inbox item, the next pass closes it. Exit 0 passed, 1 failed twice, 2 could not run.
// Writes test-site-out/: result.json and, on a failure, masked screenshots. The logs are public: everything is sanitized.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendOrigin, prodEnv } from '../logic-check/lib/app.mjs';
import { allItems } from '../lib/board-model.mjs';
import { openStore } from '../lib/board-store.mjs';
import { KEY, inboxItem, sanitize, summary } from './lib/outcome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'test-site-out');
const API = 'https://api-dev.swishquest.com';
const RELAY = 'https://relay-test-git-dev-stefanromanpers-5412s-projects.vercel.app';
const LOCAL_SITE = 'http://localhost:5173'; // one of the two addresses the test backend and game server accept
export const CHECKS = ['TS-SOLO-01', 'TS-ONLINE-01'];
export const SIGNUP = 'TS-SIGNUP-01';
const CHECK_MS = 240_000;
const WAIT_MS = 15 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const o = { notify: true, signup: false, api: API, relay: RELAY, site: null, only: null };
  const value = { '--api': 'api', '--relay': 'relay', '--site': 'site', '--only': 'only', '--wait': 'wait', '--run-url': 'runUrl' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--no-notify') { o.notify = false; continue; }
    if (argv[i] === '--signup') { o.signup = true; continue; }
    if (!value[argv[i]] || argv[i + 1] === undefined) throw new Error(`unknown or incomplete argument ${argv[i]}`);
    o[value[argv[i]]] = argv[++i];
  }
  const all = [...CHECKS, SIGNUP];
  o.checks = o.only ? o.only.split(',') : o.signup ? all : CHECKS;
  for (const c of o.checks) if (!all.includes(c)) throw new Error(`unknown check ${c} (${all.join(', ')})`);
  return o;
}

/** The three origins under test and the production ones no page may reach. Production as a target is refused. */
export function targets(o, live = prodEnv(ROOT)) {
  const forbidden = ['https://swishquest.com', 'https://www.swishquest.com', 'https://api.swishquest.com', backendOrigin(live.VITE_BACKEND_URL), new URL(live.VITE_SOCKET_URL).origin];
  const t = { site: new URL(o.site || LOCAL_SITE).origin, api: new URL(o.api).origin, relay: new URL(o.relay).origin };
  for (const [k, v] of Object.entries(t)) if (forbidden.includes(v)) throw new Error(`--${k} ${v} is production: test players never go there`);
  return { ...t, forbidden };
}

async function vercel(p) {
  const { VERCEL_TOKEN: token, VERCEL_ORG_ID: team } = process.env;
  if (!token) throw new Error('VERCEL_TOKEN is needed');
  const url = new URL(p, 'https://api.vercel.com');
  if (team?.startsWith('team_')) url.searchParams.set('teamId', team); // a personal account id is not a team
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Vercel answered ${res.status} to ${url.pathname} (${url.searchParams.has('teamId') ? 'as the team' : 'as the account of the token'})`);
  return res.json();
}

async function readPassword() {
  if (process.env.TEST_PLAYER_PASSWORD) return process.env.TEST_PLAYER_PASSWORD;
  const { envs } = await vercel('/v10/projects/backend-test/env');
  const row = envs.find((e) => e.key === 'TEST_PLAYER_PASSWORD');
  if (!row) throw new Error('the Vercel project backend-test has no TEST_PLAYER_PASSWORD');
  const { value } = await vercel(`/v1/projects/backend-test/env/${row.id}`);
  if (!value) throw new Error('TEST_PLAYER_PASSWORD cannot be read (a "sensitive" variable never can: store it as a plain encrypted one)');
  return value;
}

/** Until both test deployments of `sha` serve. */
async function waitForDeploys(sha, log) {
  const end = Date.now() + WAIT_MS;
  for (const project of ['backend-test', 'relay-test']) {
    for (;;) {
      const { deployments: [d] } = await vercel(`/v6/deployments?app=${project}&sha=${sha}&limit=1`);
      const state = d?.state || 'not there yet';
      if (state === 'READY') break;
      if (['ERROR', 'CANCELED'].includes(state)) throw new Error(`${project} of ${sha.slice(0, 7)} did not deploy (${state})`);
      if (Date.now() > end) throw new Error(`${project} of ${sha.slice(0, 7)} was not live after 15 minutes (${state})`);
      log(`waiting for ${project} (${state})`);
      await sleep(15_000);
    }
  }
}

const kill = (child) => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
};

/** Build this checkout for the test site and serve it. → the server process */
async function serveSite(t, log) {
  const next = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (await fetch(t.site).then(() => true, () => false)) throw new Error(`something already runs on ${t.site}: stop it, or pass it as --site`);
  const env = { ...process.env, NBA_DEV_ENV_SKIP: '1', VITE_BACKEND_URL: `${t.api}/api`, VITE_SOCKET_URL: t.relay };
  for (const k of ['TEST_PLAYER_PASSWORD', 'VERCEL_TOKEN']) delete env[k];
  log('building the site for the test backend and game server');
  const built = spawnSync('npm', ['run', 'build'], { cwd: ROOT, env, encoding: 'utf8', shell: process.platform === 'win32' });
  if (built.status !== 0) throw new Error(`the site did not build:\n${`${built.stdout}${built.stderr}`.split('\n').slice(-15).join('\n')}`);
  const server = spawn(process.execPath, [next, 'start', '-p', new URL(t.site).port], { cwd: ROOT, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  for (let i = 0; i < 60; i++) {
    if (await fetch(t.site).then((r) => r.ok, () => false)) return server;
    await sleep(1000);
  }
  kill(server);
  throw new Error('the site did not start within a minute');
}

/** One check in a browser process of its own. → { ok, step (null: it never started), message, ms } */
function play(check, t, password, clean) {
  const stageFile = path.join(OUT, `stage-${check}.json`);
  rmSync(stageFile, { force: true });
  const env = { ...process.env, UI_CHECK_MODE: 'prod', UI_CHECK_BASE: t.site, UI_CHECK_REPO: ROOT, UI_CHECK_RUN: `../test-site/${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`,
    TEST_SITE_API: t.api, TEST_SITE_RELAY: t.relay, TEST_SITE_FORBIDDEN: t.forbidden.join(','), TEST_SITE_OUT: OUT, TEST_PLAYER_PASSWORD: password };
  for (const k of ['VERCEL_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'TEAM_STATE_TOKEN']) delete env[k];
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', 'scripts/ui-check', '--project', 'test-site', '--workers', '1', '--grep', `\\[${check}\\]`],
      { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    let tail = '';
    const print = (chunk) => { const lines = (tail + chunk).split('\n'); tail = lines.pop(); for (const l of lines) console.log(clean(l)); };
    child.stdout.on('data', print);
    child.stderr.on('data', print);
    const timer = setTimeout(() => kill(child), CHECK_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (tail) console.log(clean(tail));
      let stage = null;
      try { stage = JSON.parse(readFileSync(stageFile, 'utf8')); } catch { /* it never reached the first step */ }
      rmSync(stageFile, { force: true });
      const ok = code === 0 && !!stage?.ok;
      // eslint-disable-next-line no-control-regex
      const message = ok ? '' : clean((stage?.message || `the browser process ended with ${code} before the first step`).replace(/\x1b\[[0-9;]*m/g, ''));
      resolve({ ok, step: ok || !stage ? null : stage.step || 'finish the check', message, ms: Date.now() - t0 });
    });
  });
}

const notify = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'notify.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  for (const l of `${r.stdout}${r.stderr}`.trim().split('\n').filter(Boolean)) console.log(`notify ${args[0]}: ${l}`);
};
const withJson = (data, fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'test-site-'));
  const file = path.join(dir, 'data.json');
  writeFileSync(file, JSON.stringify(data));
  try { fn(file); } finally { rmSync(dir, { recursive: true, force: true }); }
};

/** The board: one run record, and one inbox item while a check keeps failing. */
export function tell(results, { runUrl = null, startedAt }) {
  const failed = results.filter((r) => !r.ok);
  withJson({ startedAt, url: runUrl }, (f) => notify('run', '--division', 'testers', '--name', 'test-site', '--status', failed.length ? 'failed' : 'ok', '--summary', summary(results), '--record', f));
  if (!failed.length) { notify('resolve', '--key', KEY, '--note', 'the test-site checks pass again'); return; }
  let open = false;
  try { open = allItems(openStore().read()).some((i) => i.state === 'open' && i.key === KEY); } catch (e) { console.log(`test-site: the inbox could not be read (${e.message})`); }
  if (!open) withJson(inboxItem(failed, runUrl), (f) => notify('fail', f));
}

export async function main(argv) {
  const startedAt = new Date().toISOString();
  let o, t, password, server = null;
  const log = (m) => console.log(`test-site: ${sanitize(m, [password])}`);
  try {
    o = parseArgs(argv);
    t = targets(o);
    password = await readPassword();
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${password}`);
    if (o.wait) await waitForDeploys(o.wait, log);
    if (!o.site) server = await serveSite(t, log);
  } catch (e) { console.error(`test-site: could not run: ${sanitize(e.message, [password])}`); return 2; }
  try {
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(OUT, { recursive: true });
    log(`${t.site} · api ${t.api} · game server ${t.relay} · ${o.checks.join(', ')}`);
    const results = [];
    for (const check of o.checks) {
      let r;
      for (const n of [1, 2]) {
        r = { check, tries: n, ...await play(check, t, password, (s) => sanitize(s, [password])) };
        log(`${check} try ${n}: ${r.ok ? 'passed' : `failed at "${r.step || 'starting the check'}": ${r.message}`} (${Math.round(r.ms / 1000)} s)`);
        if (r.ok) break;
      }
      results.push(r);
    }
    writeFileSync(path.join(OUT, 'result.json'), `${JSON.stringify(results, null, 2)}\n`);
    log(summary(results));
    if (o.notify) tell(results, { runUrl: o.runUrl, startedAt });
    return results.every((r) => r.ok) ? 0 : 1;
  } finally { if (server) kill(server); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
