// What only the test-site checks (TS-*, specs/test-site/site.spec.mjs) need: their allow-list for guardLive, named stages,
// the made-up players and failure screenshots. The match itself is played by lib/mp.mjs and lib/mp-play.mjs.
//
// Everything this file writes goes to TEST_SITE_OUT (default <repo>/test-site-out): stage-<check>.json, the stage a check
// is in or failed at (scripts/test-site/run.mjs reads it, also after a killed run), and screenshots on a failure. A
// public workflow run publishes that folder, so nothing here may hold a password or a token: inputs are emptied and
// masked in the shots, and run.mjs sanitizes the message before anyone reads it.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createAudit, guardLive } from './fixtures.mjs';
import { capture } from './capture.mjs';
import { VIEWPORTS, contextOptions } from './viewports.mjs';
import { REPO_ROOT } from './run-id.mjs';

/** Ad networks (src/configurations/ads.ts loads AdSense): even their reads are stopped, so the check's visits are no ad traffic. */
const AD_HOSTS = /(^|\.)(googlesyndication\.com|doubleclick\.net|googleadservices\.com|googletagservices\.com|2mdn\.net|adtrafficquality\.google|adservice\.google\.com|fundingchoicesmessages\.google\.com)$/i;

/** ws(s) → http(s), so a socket and its polling fallback have the same origin. */
const originOf = (url) => { const u = new URL(url); return `${u.protocol.replace(/^ws/, 'http')}//${u.host}`; };

/**
 * guardLive's `policy`: writes and sockets only to the test site's own three origins (`site`, `api`, `relay`), and not one
 * request, a read included, to `forbidden`: the production ones. So a wrong setting can never put a test player, a game or
 * a score on the live site. Localhost is guarded too. Matched on origin only.
 */
export function testSitePolicy({ site, api, relay, forbidden }) {
  const own = new Set([site, api, relay].map(originOf));
  const never = new Set(forbidden.map(originOf));
  return {
    isGuarded: (url) => /^(https?|wss?):/i.test(url),
    classify(method, url) {
      const origin = originOf(url);
      if (never.has(origin)) return 'block';
      if (AD_HOSTS.test(new URL(url).hostname)) return 'note';
      if (own.has(origin)) return 'allow';
      return ['GET', 'HEAD', 'OPTIONS'].includes(method) ? 'read' : 'note';
    },
  };
}

export const outDir = () => path.resolve(process.env.TEST_SITE_OUT || path.join(REPO_ROOT, 'test-site-out'));
const writeStage = (check, o) => { mkdirSync(outDir(), { recursive: true }); writeFileSync(path.join(outDir(), `stage-${check}.json`), JSON.stringify(o)); };

const EMAIL_DOMAIN = 'swishquest.test'; // reserved ending: no such address can exist
const player = (username) => ({ username, email: `${username.toLowerCase()}@${EMAIL_DOMAIN}` });
/** The players `manage.py seed_test_site` makes on the test site, the same few in every run. */
export const PLAYERS = { host: player('TestPlayerTwo'), joiner: player('TestPlayerOne') };
/** A sign-up of its own: the check deletes it, and the next seed deletes one a broken run left behind. */
export const throwaway = () => player(`SignupCheck${Date.now().toString(36).slice(-6)}`);
export function password() {
  const p = process.env.TEST_PLAYER_PASSWORD;
  if (!p) throw new Error('TEST_PLAYER_PASSWORD is not set: run through scripts/test-site/run.mjs');
  return p;
}

/**
 * Named stages with one shared deadline, so a hang ends as a named failure while there is still time to leave the room.
 * stage(name, fn, seconds): stage-<check>.json says `name` while it runs; a throw or a timeout leaves { ok: false, step, message } there.
 * `after` runs at the end of every stage and fails that stage when it throws.
 */
export function stages(check, totalMs, after = () => {}) {
  const end = Date.now() + totalMs;
  return async function stage(name, fn, seconds = 30) {
    writeStage(check, { ok: false, step: name, message: 'the run was stopped during this step' });
    const ms = Math.max(1000, Math.min(seconds * 1000, end - Date.now()));
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`not done within ${Math.round(ms / 1000)} s`)), ms); });
    try {
      return await Promise.race([Promise.resolve(fn()).then((r) => { after(); return r; }), late]);
    } catch (e) {
      writeStage(check, { ok: false, step: name, message: String((e && e.message) || e).slice(0, 1500) });
      throw new Error(`step "${name}": ${(e && e.message) || e}`);
    } finally { clearTimeout(timer); }
  };
}
export const passed = (check) => writeStage(check, { ok: true, step: null, message: '' });

/** One player in the shape lib/mp.mjs and lib/mp-play.mjs drive: a fresh signed-out context, guarded before anything loads. */
export async function openPlayer(browser, testInfo, { policy, baseURL, userAgent, label, vpId, username }) {
  const context = await browser.newContext({ ...contextOptions(vpId), baseURL, userAgent, serviceWorkers: 'block' });
  await guardLive(context, { policy });
  const page = await context.newPage();
  const vp = VIEWPORTS[vpId];
  const audit = await createAudit(page, testInfo, { project: testInfo.project.name, vp, label });
  return { page, audit, cap: capture(page), context, vp, username, label };
}

/** The audit rules that say the match or the allow-list is broken. How a screen looks or moves is UI check's, on its 7 viewports. */
const MATCH_RULES = new Set(['live-write', 'results', 'waiting', 'never-ended', 'masking']);

/** Throw when a player's audit holds a violation of MATCH_RULES. */
export function assertClean(players) {
  const bad = players.flatMap((p) => p.audit.violations.filter((v) => MATCH_RULES.has(v.rule)).map((v) => `${p.label}: ${v.rule} ${v.selector}: ${v.measured} (expected ${v.expected})`));
  if (bad.length) throw new Error(bad.slice(0, 5).join('\n'));
}

/** One screenshot per player into test-site-out/. Failures only. Inputs are emptied, then masked: a mask alone can sit beside a field that is still moving. */
export async function failureShots(check, players) {
  mkdirSync(outDir(), { recursive: true });
  for (const p of players) {
    await p.page.evaluate(() => document.querySelectorAll('input, textarea').forEach((el) => { el.value = ''; })).catch(() => {});
    await p.page.screenshot({ path: path.join(outDir(), `${check}-${p.label}.png`), mask: [p.page.locator('input, textarea')], timeout: 8000 }).catch(() => {});
  }
}
