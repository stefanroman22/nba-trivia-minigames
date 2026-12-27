// Selftest of the live match check's allow-list (lib/live-match.mjs liveMatchPolicy through lib/fixtures.mjs guardLive):
// which requests of the two test players pass, are dropped silently, are noted, or fail the check. Every origin is a fake
// `.invalid` one answered by page.route: nothing leaves the machine.
import { test, expect } from '@playwright/test';
import { createAudit, guardLive } from '../../lib/fixtures.mjs';
import { dropPageViewCounter, liveMatchPolicy } from '../../lib/live-match.mjs';

const SITE = 'https://site.example.invalid', API = 'https://api.example.invalid', RELAY = 'https://relay.example.invalid';
const ADS = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
const THIRD = 'https://stats.example.invalid', PROD = 'https://prod.example.invalid';
const CORS = { 'access-control-allow-origin': '*' };

test('[ST-LIVEMATCH-GUARD] sign-in and relay traffic pass, statistics are dropped, other writes and forbidden origins fail', async ({ browser }, testInfo) => {
  const policy = liveMatchPolicy({ site: SITE, api: API, relay: RELAY, forbidden: [PROD] });
  // The local copy is guarded like production.
  expect(policy.isGuarded('http://localhost:5273/')).toBe(true);
  expect(policy.isGuarded('ws://localhost:4100/socket.io/')).toBe(true);
  expect(policy.isGuarded('data:text/plain,x')).toBe(false);
  // The reload socket of `next dev` passes on a local site only.
  const local = liveMatchPolicy({ site: 'http://localhost:5273', api: 'http://localhost:8100', relay: 'http://localhost:4100' });
  expect(local.classify('WEBSOCKET', 'ws://localhost:5273/_next/webpack-hmr')).toBe('allow');
  expect(local.classify('WEBSOCKET', 'ws://localhost:8100/_next/webpack-hmr')).toBe('block');
  expect(policy.classify('WEBSOCKET', 'wss://site.example.invalid/_next/webpack-hmr')).toBe('block');

  const prev = process.env.UI_CHECK_ENV;
  process.env.UI_CHECK_ENV = 'live';
  const context = await browser.newContext();
  try {
    const guard = await guardLive(context, { policy });
    await dropPageViewCounter(context);
    // The page's route runs before the guard's: it stands in for the network, so it answers only what the policy passes.
    const reached = [];
    const page = await context.newPage();
    await page.route(/\.example\.invalid\//, (r) => {
      const req = r.request();
      if (!['read', 'allow'].includes(policy.classify(req.method(), req.url()))) return r.fallback();
      reached.push(`${req.method()} ${req.url()}`);
      return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>live</title><p>live</p>', headers: CORS });
    });
    const audit = await createAudit(page, testInfo, { label: 'live' });
    await page.goto(`${SITE}/`);
    // The page-view counter never loads (its script tag carries the SDK's mark); any other script does.
    await page.evaluate(async (site) => {
      for (const [src, sdkn] of [['/a1b2c3/script.js', '@vercel/analytics/next'], ['/app.js', null]]) {
        const s = document.createElement('script');
        s.src = site + src;
        if (sdkn) s.dataset.sdkn = sdkn;
        document.head.appendChild(s);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }, SITE);
    expect(reached).toContain(`GET ${SITE}/app.js`);
    expect(reached).not.toContain(`GET ${SITE}/a1b2c3/script.js`);
    const send = (method, url) => page.evaluate(([m, u]) => fetch(u, { method: m, ...(m === 'GET' ? {} : { body: 'x' }) }).then((r) => r.status, () => 'aborted'), [method, url]);
    const socket = (url) => page.evaluate((u) => new Promise((resolve) => {
      const s = new WebSocket(u);
      s.onclose = (e) => resolve(e.code);
      setTimeout(() => resolve('open'), 5000);
    }), url);
    const rules = () => audit.violations.map((v) => `${v.rule} ${v.selector}`);

    for (const url of [`${API}/api/login/`, `${API}/api/token/refresh/`, `${API}/api/logout/`, `${RELAY}/socket.io/?EIO=4&transport=polling`]) {
      expect(await send('POST', url), url).toBe(200);
    }
    expect(await send('GET', `${API}/api/me/`)).toBe(200);
    expect(policy.classify('WEBSOCKET', 'wss://relay.example.invalid/socket.io/?EIO=4&transport=websocket')).toBe('allow');
    expect(rules()).toEqual([]);

    for (const url of [`${API}/api/activity/`, `${API}/trivia/log-guesses/`]) expect(await send('POST', url), url).toBe('aborted');
    expect(rules(), 'the statistics posts are dropped without a violation').toEqual([]);
    expect(guard.notes).toEqual([]);

    expect(await send('POST', `${THIRD}/collect?email=x`)).toBe('aborted');
    expect(rules(), 'a third-party write is a note').toEqual([]);
    expect(guard.notes.map((n) => `${n.method} ${n.url.split('?')[0]}`)).toEqual([`POST ${THIRD}/collect`]);

    // An ad network's script is not even read (aborted before it leaves the browser), and that is a note too.
    expect(await send('GET', ADS)).toBe('aborted');
    expect(rules()).toEqual([]);
    expect(guard.notes.at(-1)).toMatchObject({ method: 'GET', url: ADS });
    expect(policy.classify('GET', 'https://notdoubleclick.net/')).toBe('read');

    expect(await send('POST', `${API}/api/update-profile/`)).toBe('aborted');
    expect(await send('POST', `${API}/trivia/log-session/`)).toBe('aborted');
    expect(await send('POST', `${SITE}/api/login/`), 'the login path on another origin of ours').toBe('aborted');
    expect(await send('GET', `${PROD}/`), 'a read of a forbidden origin').toBe('aborted');
    expect(await socket('wss://api.example.invalid/socket.io/?EIO=4')).toBe(1008);
    expect(rules()).toEqual([
      `live-write POST ${API}/api/update-profile/`,
      `live-write POST ${API}/trivia/log-session/`,
      `live-write POST ${SITE}/api/login/`,
      `live-write GET ${PROD}/`,
      'live-write WEBSOCKET wss://api.example.invalid/socket.io/',
    ]);
    expect(reached.some((r) => /activity|log-|update-profile|collect|prod\./.test(r))).toBe(false);
    await expect(audit.done()).rejects.toThrow(/live-write/);
  } finally {
    await context.close();
    if (prev === undefined) delete process.env.UI_CHECK_ENV; else process.env.UI_CHECK_ENV = prev;
  }
});
