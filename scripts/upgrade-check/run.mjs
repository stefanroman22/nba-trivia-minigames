#!/usr/bin/env node
// Upgrade check: do signed-in players and online matches survive a release? A release replaces the API and the site
// minutes apart from the relay, on one migrated database, under browsers that were already open. This runs those mixes on
// this machine, on a Postgres of its own: old = origin/main, candidate = HEAD, old relay = the last deployed one.
// The steps (LC-UPG-01..06) are described in scripts/logic-check/CHECKS.md, "Upgrade". It never deploys, pushes or calls
// a real service: the database must be on localhost, every URL is localhost and the browsers refuse any other host.
//   node scripts/upgrade-check/run.mjs --pg-bin /usr/lib/postgresql/16/bin      (a throwaway Postgres on :55432)
//   node scripts/upgrade-check/run.mjs --db-url postgres://postgres:postgres@localhost:5432/upgrade   (an empty database)
// Options: --old <ref> (origin/main) · --candidate <ref> (HEAD) · --old-relay <ref> (only when no relay deploy is recorded)
//          · --work <dir> · --keep (leave processes and checkouts). Env: UPGRADE_DATABASE_URL, UPGRADE_OLD_RELAY_REF.
// Exit: 0 pass · 1 a step failed (`UPGRADE CHECK FAILED at <id> <title>`) · 2 setup error.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT } from '../check-core/lib/home.mjs';
import { SetupError, childEnv, requireFreePorts, serve, sh, startPostgres, stop, stopAll } from './lib/procs.mjs';
import { diffSnapshots, snapshotUser } from './lib/snapshot.mjs';
import { buildSite, checkout, headerLines, installRelay, removeCheckout, resolveVersions, venvFor } from './lib/versions.mjs';

const PORT = { api: 8310, oldApi: 8311, site: 5410, oldSite: 5411, oldRelay: 4310, newRelay: 4311, pg: 55432 };
const local = (port) => `http://localhost:${port}`;
const RELAY_KEY = 'upgrade-check-relay-key';
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const STEPS = [
  ['LC-UPG-01', 'two players log in on the old version and one starts the daily Wordle'],
  ['LC-UPG-02', 'after the switch both players are still signed in with the same data'],
  ['LC-UPG-03', 'a session with an expired access token still refreshes'],
  ['LC-UPG-04', 'the old API still works on the migrated database'],
  ['LC-UPG-05', 'online matches work on the new site with the old relay'],
  ['LC-UPG-06', 'online matches work on the old site with the new relay'],
];
export const failureLine = (id) => `UPGRADE CHECK FAILED at ${id} ${STEPS.find(([i]) => i === id)[1]}`;

/** The database must be on this machine: a URL parameter could name another host, so none is accepted. */
export function requireLocalDb(url) {
  let u = null;
  try { u = new URL(url); } catch { /* refused below */ }
  if (!u || !/^postgres(ql)?:$/.test(u.protocol) || !['localhost', '127.0.0.1'].includes(u.hostname) || u.search) throw new SetupError('--db-url must be a postgres:// URL on localhost, without parameters');
  return url;
}

function say(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line.replace(/^/gm, '    ')}\n`);
}

const t0 = Date.now();
let interrupted = false;
let cleanup = async () => {}; // set by run(); safe to call twice
const running = {}; // the API and the site players use, replaced in place by LC-UPG-02
async function timed(name, fn) {
  const t = Date.now();
  const out = await fn();
  console.log(`  ${name}: ${Math.round((Date.now() - t) / 1000)} s`);
  return out;
}

async function run(o) {
  const work = path.resolve(o.work || path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'upgrade-check'));
  const logDir = path.join(work, 'logs');
  rmSync(logDir, { recursive: true, force: true });
  mkdirSync(logDir, { recursive: true });
  const trees = new Set(), players = [], blocked = new Set();
  let browser = null, current = null, cleaned = null;
  cleanup = () => (cleaned ??= (async () => {
    await browser?.close().catch(() => {});
    if (o.keep && !interrupted) return;
    await stopAll();
    if (o.keep) return;
    rmSync(path.join(work, 'pg'), { recursive: true, force: true });
    for (const dir of trees) removeCheckout(dir);
  })());

  try {
    // ---- setup
    if (!!o['pg-bin'] === !!o['db-url']) throw new SetupError('give either --db-url (or UPGRADE_DATABASE_URL) or --pg-bin');
    if (o['db-url']) requireLocalDb(o['db-url']);
    const v = resolveVersions({ old: o.old, candidate: o.candidate, oldRelay: o['old-relay'] });
    headerLines(v).forEach(say);
    const { pg, ...appPorts } = PORT;
    await requireFreePorts([...Object.values(appPorts), ...(o['pg-bin'] ? [pg] : [])]);
    const dbUrl = o['db-url'] || await startPostgres(path.resolve(o['pg-bin']), { workDir: work, logDir, port: pg });
    const tree = Object.fromEntries(['old', 'candidate', 'relay'].map((k) => { const dir = checkout(work, k, v[k]); trees.add(dir); return [k, dir]; }));

    // One version's Django: `manage(...)` runs a command, `api(...)` serves it. The same settings for every version.
    const apiEnv = childEnv({
      DATABASE_URL: dbUrl, REDIS_URL: '', DJANGO_SECRET_KEY: 'upgrade-check-not-a-secret', DJANGO_DEBUG: 'True',
      MULTIPLAYER_SHARED_SECRET: RELAY_KEY, CORS_ALLOWED_ORIGINS: `${local(PORT.site)},${local(PORT.oldSite)}`, NBA_DEV_ENV_SKIP: '1',
      DJANGO_SETTINGS_MODULE: 'upgrade_settings', PYTHONPATH: path.join(HERE, 'djsettings'),
    });
    const python = {};
    const backend = (k) => ({ cwd: path.join(tree[k], 'backend'), logDir });
    const manage = (k, name, args, env = {}) => sh(`${name}-${k}`, python[k], ['manage.py', ...args], { ...backend(k), env: { ...apiEnv, ...env } });
    const migrate = async (k) => { await manage(k, 'migrate', ['migrate', '--noinput']); await manage(k, 'createcachetable', ['createcachetable']); };
    const api = (k, port) => serve(`api-${port}-${k}`, python[k], ['manage.py', 'runserver', String(port), '--noreload'], { ...backend(k), env: apiEnv, port, url: `${local(port)}/api/health/` });
    const site = (k, port) => serve(`site-${port}-${k}`, process.execPath, [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(port)], { cwd: tree[k], env: childEnv(siteEnv[k]), logDir, port, url: local(port) });
    const relay = (k, port) => serve(`relay-${port}-${k}`, process.execPath, ['src/index.js'], {
      cwd: path.join(tree[k], 'multiplayer_server'), logDir, port, url: `${local(port)}/health`,
      env: childEnv({ PORT: String(port), API_BASE_URL: local(PORT.api), MULTIPLAYER_SHARED_SECRET: RELAY_KEY, CORS_ORIGINS: `${local(PORT.site)},${local(PORT.oldSite)}` }),
    });
    // The data hosts and the photo check are empty, not unset: `next build` would read the production ones from .env.production.
    const siteFor = (relayPort) => ({ VITE_BACKEND_URL: `${local(PORT.api)}/api`, VITE_SOCKET_URL: local(relayPort), VITE_DATA_BASE: '', VITE_QUESTIONS_BASE: '', VITE_PHOTO_CHECK_URL: '', NBA_DEV_ENV_SKIP: '1' });
    const siteEnv = { old: siteFor(PORT.newRelay), candidate: siteFor(PORT.oldRelay) };
    const sql = (query, params = []) => {
      const code = 'import json,os,sys,psycopg2\nc=psycopg2.connect(os.environ["DATABASE_URL"]).cursor()\nc.execute(sys.argv[1],json.loads(sys.argv[2]))\nprint(json.dumps(c.fetchall()))';
      const r = spawnSync(python.old, ['-c', code, query, JSON.stringify(params)], { env: apiEnv, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`database query failed: ${r.stderr.trim().split('\n').pop()}`);
      return JSON.parse(r.stdout);
    };

    const password = `Upg-${randomBytes(12).toString('hex')}`;
    const user = (name) => ({ username: `upg_${name}`, email: `upg-${name}@upgrade-check.invalid` });
    const A = user('a'), B = user('b'), PROBE = user('probe');
    const prepare = async (op, users) => {
      const out = await manage('old', `prepare-${op}`, ['shell', '-c', `import runpy; runpy.run_path(r'${path.join(HERE, 'lib', 'prepare_db.py')}')`], { UPG_OP: op, UPG_USERS: JSON.stringify(users), UPG_PASSWORD: password, UPG_CHECK_CORE: path.join(ROOT, 'scripts', 'check-core', 'lib') });
      return JSON.parse(out.split('\n').find((l) => l.startsWith('UPGRADE_JSON:')).slice('UPGRADE_JSON:'.length));
    };
    // A JSON call to an API as a player: → { status, body }.
    const call = async (port, route, { token, body } = {}) => {
      const res = await fetch(`${local(port)}${route}`, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15_000), headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const logIn = (port, u) => call(port, '/api/login/', { body: { id: u.email, password } });
    const logSession = (port, token, game, score) => call(port, '/trivia/log-session/', { token, body: { game, mode: 'single', score, duration_ms: 60_000 } });

    const ids = await timed('installs, both site builds, old database with accounts and played games', async () => {
      const setup = async () => {
        python.old = await venvFor(work, tree.old, logDir);
        python.candidate = await venvFor(work, tree.candidate, logDir);
        if (sql("select count(*) from information_schema.tables where table_schema = 'public'")[0][0]) throw new SetupError('the database is not empty: this check needs one of its own');
        await migrate('old');
        const { ids: made } = await prepare('seed', [A, B, PROBE]);
        running.api = await api('old', PORT.api);
        for (const [u, games] of [[A, [['series-winner', 160], ['name-logo', 40], ['guess-mvps', 80]]], [B, [['series-winner', 120], ['career-path', 100]]]]) {
          const { body } = await logIn(PORT.api, u);
          for (const [game, score] of games) {
            const r = await logSession(PORT.api, body.access, game, score);
            if (!(r.body?.awarded > 0)) throw new Error(`log-session ${game} answered ${r.status} ${JSON.stringify(r.body)}`);
          }
        }
        return made;
      };
      const relays = async () => { for (const [dir, name] of new Map([[tree.relay, 'old'], [tree.candidate, 'candidate']])) await installRelay(dir, name, logDir); };
      const [made] = await Promise.all([setup(), relays(), buildSite(tree.old, 'old', siteEnv.old, logDir), buildSite(tree.candidate, 'candidate', siteEnv.candidate, logDir)]);
      return made;
    });
    running.site = await site('old', PORT.site);
    const ui = await import('./lib/browser.mjs');
    browser = await ui.launch();
    const open = async (label, u) => { const p = await ui.openPlayer(browser, { label, ...u, blocked }); players.push(p); return p; };

    // ---- the steps, in order; the first failure ends the run
    const a = await open('player A', A), b = await open('player B', B);
    const snapshot = async (p) => snapshotUser({ origin: local(PORT.api), token: (await ui.tokens(p)).access, publicId: ids[p.username], sql });
    // Two matches on one mix of site and relay; the relay must get the 1v1 credited by the API (points for both).
    const matches = async (siteUrl, relayPort, host, joiner) => {
      const [[last]] = sql('select max(id) from trivia_gamesession');
      const want = await ui.playMatches({ host, joiner, site: siteUrl, relay: `localhost:${relayPort}` });
      const expected = JSON.stringify([[host.username, want.host, true], [joiner.username, want.joiner, true]]);
      let got = '';
      for (let i = 0; i < 20 && got !== expected; i++) {
        if (i) await new Promise((r) => setTimeout(r, 500));
        got = JSON.stringify(sql("select u.username, s.score, s.awarded >= s.score from trivia_gamesession s join users_customuser u on u.id = s.user_id where s.id > %s and s.mode = 'match' and s.game = 'wordle' order by u.username", [last]));
      }
      if (got !== expected) throw new Error(`the relay's result of the 1v1 was not credited: recorded ${got}, expected ${expected}`);
      return `friend room and 1v1 reached the results on both screens; 1v1 credited ${want.host} and ${want.joiner} points`;
    };
    let before, expired;

    const steps = {
      'LC-UPG-01': async () => {
        await ui.login(a, local(PORT.site), password);
        await ui.login(b, local(PORT.site), password);
        await ui.startDaily(a, local(PORT.site));
        return 'both headers show the player; the daily guess was graded';
      },
      'LC-UPG-02': async () => {
        before = { a: await snapshot(a), b: await snapshot(b) };
        expired = (await prepare('expired', [B])).access;
        await stop(running.site);
        await stop(running.api);
        await migrate('candidate');
        running.api = await api('candidate', PORT.api);
        running.site = await site('candidate', PORT.site);
        for (const p of [a, b]) if (ui.tokenExpiry((await ui.tokens(p)).access) < Date.now() + 60_000) throw new SetupError(`${p.label}'s access token ran out before the switch: the run is too slow to test it`);
        const said = [];
        for (const [p, was] of [[a, before.a], [b, before.b]]) {
          said.push(`${p.label}: ${(await ui.reload(p, ids[p.username])).join(', ')}`);
          const now = await snapshot(p);
          if (now.daily.day !== was.daily.day) throw new SetupError('the Paris day changed during the run: run it again');
          const diff = diffSnapshots(was, now);
          if (diff.length) throw new Error(`${p.label}'s data changed:\n  ${diff.join('\n  ')}`);
        }
        return `${said.join(' · ')} · A ${before.a.me.points} points, ${before.a.db.sessions} games; B ${before.b.me.points} points, ${before.b.db.sessions} games; unchanged`;
      },
      'LC-UPG-03': async () => {
        await ui.setAccessToken(b, expired);
        const said = await ui.reload(b, ids[B.username]);
        if (!said.includes('refresh 200')) throw new Error(`player B's expired access token was not refreshed (API answers: ${said.join(', ')})`);
        return `player B: ${said.join(', ')}`;
      },
      'LC-UPG-04': async () => {
        await api('old', PORT.oldApi);
        const bad = [];
        const probe = (name, r, ok) => { const good = r.status === 200 && ok(r.body || {}); console.log(`    ${good ? 'ok  ' : 'FAIL'} ${name} → ${r.status}`); if (!good) bad.push(`${name} answered ${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`); return r.body || {}; };
        const id = ids[PROBE.username], is = (u) => u?.id === id;
        // Some of these endpoints also answer guests: without a session a call proves nothing, so it is not made and counts as failed.
        const withSession = async (name, token, send, ok) => {
          if (token) return probe(name, await send(token), ok);
          console.log(`    FAIL ${name} → not tried, no session`);
          bad.push(`${name} not tried: the login gave no session`);
          return {};
        };
        const me = (token) => call(PORT.oldApi, '/api/me/', { token });
        const refresh = (token) => call(PORT.oldApi, '/api/token/refresh/', { body: { refresh: token } });
        const s = probe('POST /api/login/', await logIn(PORT.oldApi, PROBE), (r) => r.access && r.refresh && is(r.user));
        await withSession('GET /api/me/', s.access, me, (r) => is(r.user));
        await withSession('POST /api/token/refresh/', s.refresh, refresh, (r) => r.access && is(r.user));
        await withSession('GET /api/get-users/', s.access, (token) => call(PORT.oldApi, '/api/get-users/', { token }), (r) => r.top_100_users?.some((u) => u.id === ids[A.username]));
        await withSession('GET /trivia/wordle/daily-status/', s.access, (token) => call(PORT.oldApi, '/trivia/wordle/daily-status/', { token }), (r) => r.locked === false);
        await withSession('POST /trivia/log-session/', s.access, (token) => logSession(PORT.oldApi, token, 'series-winner', 100), (r) => r.awarded > 0 && r.points > 0);
        const again = probe('POST /api/login/ (player A)', await logIn(PORT.oldApi, A), (r) => r.access);
        await withSession('GET /api/me/ (player A)', again.access, me, (r) => r.user?.id === ids[A.username] && r.user.points === before.a.me.points);
        // A player who logged in on the new version and is then answered by the old one (a rollback, or both live at once).
        const fresh = probe('POST /api/login/ on the candidate', await logIn(PORT.api, PROBE), (r) => r.access && r.refresh && is(r.user));
        await withSession("GET /api/me/ with the candidate's session", fresh.access, me, (r) => is(r.user));
        await withSession("POST /api/token/refresh/ with the candidate's session", fresh.refresh, refresh, (r) => r.access && is(r.user));
        if (bad.length) throw new Error(bad.join('\n'));
        return "11 calls answered, the candidate's session included";
      },
      'LC-UPG-05': async () => {
        await relay('relay', PORT.oldRelay);
        return matches(local(PORT.site), PORT.oldRelay, a, b);
      },
      'LC-UPG-06': async () => {
        await relay('candidate', PORT.newRelay);
        await site('old', PORT.oldSite);
        const oldA = await open('player A (old site)', A), oldB = await open('player B (old site)', B);
        for (const p of [oldA, oldB]) await ui.login(p, local(PORT.oldSite), password);
        return matches(local(PORT.oldSite), PORT.newRelay, oldA, oldB);
      },
    };
    for (const [id, title] of STEPS) {
      current = id;
      const t = Date.now();
      const detail = await steps[id]();
      say(`ok   ${id} ${title} (${Math.round((Date.now() - t) / 1000)} s): ${detail}`);
    }
    if (blocked.size) console.log(`  refused by the browsers (not this machine): ${[...blocked].join(', ')}`);
    say(`UPGRADE CHECK PASSED in ${Math.round((Date.now() - t0) / 1000)} s`);
    return 0;
  } catch (e) {
    if (interrupted) return 2;
    if (e instanceof SetupError || !current) { say(`UPGRADE CHECK SETUP ERROR: ${e.message}`); return 2; }
    for (const [i, p] of players.entries()) await p.page.screenshot({ path: path.join(logDir, `${current}-player-${i + 1}.png`) }).catch(() => {});
    say(failureLine(current));
    say(String(e.message));
    console.log(`  logs and screenshots: ${logDir}`);
    return 1;
  } finally {
    await cleanup();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const str = (value) => ({ type: 'string', ...(value ? { default: value } : {}) });
  let o;
  try {
    o = parseArgs({ options: {
      'db-url': str(process.env.UPGRADE_DATABASE_URL), 'pg-bin': str(), old: str('origin/main'), candidate: str('HEAD'),
      'old-relay': str(process.env.UPGRADE_OLD_RELAY_REF), work: str(), keep: { type: 'boolean', default: false },
    } }).values;
  } catch (e) { console.error(`upgrade-check: ${e.message}`); process.exit(2); }
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => {
    if (!interrupted) console.error(`UPGRADE CHECK INTERRUPTED (${sig}): stopping what it started`);
    interrupted = true;
    cleanup().finally(() => process.exit(2));
  });
  process.exit(await run(o));
}
