// What only the live match check (MP-LIVE-01, specs/live/match.spec.mjs) needs: its allow-list for guardLive, its named
// stages, its two players and its failure screenshots. The match itself is played by lib/mp.mjs and lib/mp-play.mjs.
//
// Everything this file writes goes to LIVE_MATCH_OUT (default <repo>/live-match-out): stage.json, the stage the run is in
// or failed at (scripts/live-match/run.mjs reads it, also after a killed run), and one screenshot per player on a
// failure. That directory is published by a public workflow run, so nothing here may hold a password, a token or an
// email: inputs are emptied and masked in the shots, and run.mjs sanitizes the message before anyone reads it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createAudit, guardLive } from './fixtures.mjs';
import { capture } from './capture.mjs';
import { VIEWPORTS, contextOptions } from './viewports.mjs';
import { REPO_ROOT } from './run-id.mjs';

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** The writes a player's own sign-in and sign-out make (src/components/LogInSignUp.tsx, src/utils/Api.tsx, src/hooks/useLogout.ts). */
const ALLOWED_POSTS = ['/api/login/', '/api/token/refresh/', '/api/logout/'];
/** Writes that would count the test players in the activity and answer statistics: stopped, and expected. */
const QUIET_POSTS = ['/api/activity/', '/trivia/log-guesses/'];

/** Ad networks (src/configurations/ads.ts loads AdSense): even their reads are stopped, so the check's visits are no ad traffic. */
const AD_HOSTS = /(^|\.)(googlesyndication\.com|doubleclick\.net|googleadservices\.com|googletagservices\.com|2mdn\.net|adtrafficquality\.google|adservice\.google\.com|fundingchoicesmessages\.google\.com)$/i;

/** ws(s) → http(s), so a socket and its polling fallback have the same origin. */
const originOf = (url) => { const u = new URL(url); return `${u.protocol.replace(/^ws/, 'http')}//${u.host}`; };

/**
 * guardLive's `policy` for MP-LIVE-01. `site`, `api`, `relay`: origins of the app under test; `forbidden`: origins no
 * request may reach at all (the production ones, when the app under test is the local copy). Every http(s) and ws(s)
 * request is guarded, localhost included, so the local copy is held to the same list as production. Matched on origin +
 * path only.
 */
export function liveMatchPolicy({ site, api, relay, forbidden = [] }) {
  const own = new Set([site, api, relay].map(originOf));
  const never = new Set(forbidden.map(originOf));
  const [siteOrigin, apiOrigin, relayOrigin] = [site, api, relay].map(originOf);
  const localSite = new URL(site).hostname === 'localhost';
  return {
    isGuarded: (url) => /^(https?|wss?):/i.test(url),
    classify(method, url) {
      const origin = originOf(url);
      const { hostname, pathname } = new URL(url);
      if (never.has(origin)) return 'block';
      if (AD_HOSTS.test(hostname)) return 'note';
      if (origin === relayOrigin && pathname === '/socket.io/' && ['POST', 'WEBSOCKET'].includes(method)) return 'allow';
      if (READS.has(method)) return 'read';
      // `next dev` only: a page of the local copy does not start without its reload socket. No such socket in production.
      if (method === 'WEBSOCKET' && localSite && origin === siteOrigin && pathname.startsWith('/_next/')) return 'allow';
      if (origin === apiOrigin && method === 'POST') {
        if (ALLOWED_POSTS.includes(pathname)) return 'allow';
        if (QUIET_POSTS.includes(pathname)) return 'quiet';
      }
      return own.has(origin) ? 'block' : 'note';
    },
  };
}

/**
 * Keep the site's own page-view counter (Vercel Web Analytics, src/app/layout.tsx; on in production only) from loading,
 * so the test players' visits are in no statistic. Its script and its endpoints may have per-deployment names on the
 * site's origin, so it is recognised by the SDK's own mark on the script tag, not by a path.
 */
export const dropPageViewCounter = (context) => context.addInitScript(() => {
  const append = Node.prototype.appendChild;
  Node.prototype.appendChild = function appendChild(node) {
    return node instanceof HTMLScriptElement && /^@vercel\//.test(node.dataset.sdkn || '') ? node : append.call(this, node);
  };
});

export const outDir = () => path.resolve(process.env.LIVE_MATCH_OUT || path.join(REPO_ROOT, 'live-match-out'));
const writeStage = (o) => { mkdirSync(outDir(), { recursive: true }); writeFileSync(path.join(outDir(), 'stage.json'), JSON.stringify(o)); };

/** The accounts file `manage.py live_test_accounts open` wrote (LIVE_MATCH_ACCOUNTS) → { host, joiner }. */
export function liveAccounts() {
  const file = process.env.LIVE_MATCH_ACCOUNTS;
  if (!file) throw new Error('LIVE_MATCH_ACCOUNTS is not set: run through scripts/live-match/run.mjs');
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  const [host, joiner] = ['A', 'B'].map((label) => rows.find((r) => r.label === label));
  if (!host?.public_id || !joiner?.public_id) throw new Error('the accounts file must hold the accounts A and B with their public ids');
  return { host, joiner };
}

/**
 * Named stages with one shared deadline, so a hang ends as a named failure while there is still time to leave the room.
 * stage(name, fn, seconds): stage.json says `name` while it runs; a throw or a timeout leaves { ok: false, step, message } there.
 * `after` runs at the end of every stage and fails that stage when it throws.
 */
export function stages(totalMs, after = () => {}) {
  const end = Date.now() + totalMs;
  return async function stage(name, fn, seconds = 30) {
    writeStage({ ok: false, step: name, message: 'the run was stopped during this step' });
    const ms = Math.max(1000, Math.min(seconds * 1000, end - Date.now()));
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`not done within ${Math.round(ms / 1000)} s`)), ms); });
    try {
      return await Promise.race([Promise.resolve(fn()).then((r) => { after(); return r; }), late]);
    } catch (e) {
      writeStage({ ok: false, step: name, message: String((e && e.message) || e).slice(0, 1500) });
      throw new Error(`step "${name}": ${(e && e.message) || e}`);
    } finally { clearTimeout(timer); }
  };
}
export const passed = () => writeStage({ ok: true, step: null, message: '' });

/** The two players in the shape lib/mp.mjs and lib/mp-play.mjs drive: fresh signed-out contexts, guarded before anything loads. */
export async function openPlayers(browser, testInfo, { policy, baseURL, userAgent, accounts }) {
  const player = async (label, vpId) => {
    const context = await browser.newContext({ ...contextOptions(vpId), baseURL, userAgent, serviceWorkers: 'block' });
    await guardLive(context, { policy });
    await dropPageViewCounter(context);
    const page = await context.newPage();
    const vp = VIEWPORTS[vpId];
    const audit = await createAudit(page, testInfo, { project: testInfo.project.name, vp, label });
    return { page, audit, cap: capture(page), context, vp, username: accounts[label].username, label };
  };
  return { host: await player('host', 'desktop-1366'), joiner: await player('joiner', 'phone-390'), type: 'friend' };
}

/** The audit rules that say the match or the allow-list is broken. How a screen looks or moves is UI check's, on its 7 viewports. */
const MATCH_RULES = new Set(['live-write', 'results', 'waiting', 'never-ended', 'masking']);

/** Throw when either player's audit holds a violation of MATCH_RULES. */
export function assertClean(pair) {
  const bad = [pair.host, pair.joiner].flatMap((p) => p.audit.violations.filter((v) => MATCH_RULES.has(v.rule)).map((v) => `${p.label}: ${v.rule} ${v.selector}: ${v.measured} (expected ${v.expected})`));
  if (bad.length) throw new Error(bad.slice(0, 5).join('\n'));
}

/** One screenshot per player into live-match-out/. Failures only. Inputs are emptied, then masked: a mask alone can sit beside a field that is still moving. */
export async function failureShots(pair) {
  mkdirSync(outDir(), { recursive: true });
  for (const p of [pair.host, pair.joiner]) {
    await p.page.evaluate(() => document.querySelectorAll('input, textarea').forEach((el) => { el.value = ''; })).catch(() => {});
    await p.page.screenshot({ path: path.join(outDir(), `${p.label}.png`), mask: [p.page.locator('input, textarea')], timeout: 8000 }).catch(() => {});
  }
}

/** Take the players' tokens out of the pages (src/utils/Api.tsx keeps them in localStorage), so a page that closes after a failure can send nothing signed in. */
export const clearTokens = (pair) => Promise.all([pair.host, pair.joiner].map((p) => p.page.evaluate(() => {
  for (const k of ['accessToken', 'refreshToken']) localStorage.removeItem(k);
}).catch(() => {})));
