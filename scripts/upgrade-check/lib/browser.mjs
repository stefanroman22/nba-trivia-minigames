// The two players of the upgrade check in headless Chromium. Selectors, capture and the friend-room steps are UI check's
// (they import without its fixtures); this file adds the signed-in verdict after a reload and the matches.
import { chromium, expect } from '@playwright/test';
import { L } from '../../ui-check/lib/pagemap.mjs';
import { capture } from '../../ui-check/lib/capture.mjs';
import { contextOptions } from '../../ui-check/lib/viewports.mjs';
import { expectSignedIn, navState } from '../../ui-check/lib/account.mjs';
import { openLogin } from '../../ui-check/lib/guest.mjs';
import { newCtx, startGame } from '../../ui-check/lib/game-driver.mjs';
import { fiberReader } from '../../ui-check/lib/fiber.mjs';
import { ensureIdle, roomWithBoth, settledResults, sleep, startMatch, startRoom } from '../../ui-check/lib/mp.mjs';
import { onlineCtx, waitDone } from '../../ui-check/lib/mp-play.mjs';
import wordle from '../../ui-check/games/wordle.mjs';
import { pickChannel } from '../../ui-check/lib/browser-channel.mjs';

const VP = 'desktop-1366';
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)[:/]|^(data|blob):/;

// run.mjs handles the signals: Playwright's own handlers would end the process before its cleanup.
export const launch = () => chromium.launch({ channel: pickChannel(), handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });

/** A player with a browser profile of their own. Every request and WebSocket that is not to this machine is refused, so no page can
 *  reach a real service; the refused hosts are collected in `blocked`. */
export async function openPlayer(browser, { label, username, email, blocked }) {
  const context = await browser.newContext(contextOptions(VP));
  await context.route((url) => !LOCAL.test(url.href), (route) => { blocked.add(new URL(route.request().url()).hostname); return route.abort(); });
  await context.routeWebSocket((url) => !LOCAL.test(url.href), (ws) => { blocked.add(new URL(ws.url()).hostname); return ws.close(); });
  const page = await context.newPage();
  const p = { label, username, email, context, page, cap: capture(page), vp: { id: VP, cls: 'desktop', ...contextOptions(VP).viewport }, audit: null, sockets: [] };
  page.on('websocket', (ws) => p.sockets.push(new URL(ws.url()).host));
  return p;
}

/** Log in through the form on `site`, until the header shows the player. */
export async function login(p, site, password) {
  await p.page.goto(site, { waitUntil: 'domcontentloaded' });
  await p.page.locator('#games-grid .gtile').first().waitFor({ timeout: 30_000 });
  await openLogin(p.page, p.vp);
  await L(p.page, 'account.loginId').fill(p.email);
  await L(p.page, 'account.password').fill(password);
  await L(p.page, 'account.submit').click();
  await expectSignedIn(p.page, p.username);
}

export const tokens = (p) => p.page.evaluate(() => ({ access: localStorage.getItem('accessToken'), refresh: localStorage.getItem('refreshToken') }));
export const tokenExpiry = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp * 1000;
export const setAccessToken = (p, jwt) => p.page.evaluate((t) => localStorage.setItem('accessToken', t), jwt);

/**
 * Reload and wait for the server's verdict on the session (AUTH-5: until then the header shows a cached player, which
 * proves nothing). → the /api/me/ and /api/token/refresh/ answers, e.g. ['me 200']. Throws when the player is signed out.
 */
export async function reload(p, publicId) {
  p.cap.clear();
  await p.page.reload({ waitUntil: 'domcontentloaded' });
  const answers = async () => (await p.cap.entries(/\/api\/(me|token\/refresh)\/$/)).map((e) => ({ what: e.url.endsWith('/me/') ? 'me' : 'refresh', ...e }));
  let seen = [], user = null;
  for (const until = Date.now() + 30_000; Date.now() < until && !user;) {
    await sleep(200);
    seen = await answers();
    const ok = seen.findLast((e) => e.status === 200);
    user = ok?.body.user;
    if (!user && seen.length && !(await tokens(p)).refresh) break;
  }
  await sleep(500); // the page has handled the answer
  const said = seen.map((e) => `${e.what} ${e.status}`);
  const { chip, login: loginButton } = await navState(p.page);
  if (!user || !chip || loginButton || !(await tokens(p)).refresh) throw new Error(`${p.label} is signed out after the reload (API answers: ${said.join(', ') || 'none'}; header: ${chip || (loginButton ? 'Log in' : 'nothing')})`);
  if (user.id !== publicId) throw new Error(`${p.label} is another player after the reload: ${publicId} → ${user.id}`);
  await expectSignedIn(p.page, p.username);
  return said;
}

/** Open the daily Wordle and enter one wrong guess; the board must grade it. */
export async function startDaily(p, site) {
  await p.page.goto(`${site}${wordle.path}`, { waitUntil: 'domcontentloaded' });
  await startGame(p.page);
  const ctx = newCtx({ cap: p.cap, fiber: fiberReader(p.page), vp: p.vp, audit: null }, 'partial');
  const turn = await wordle.answer(p.page, ctx, { correct: false });
  if (turn.over) throw new Error('the daily Wordle ended after one guess');
}

/** Both players' pages on the game page of `site`, each connected and identified to the relay at `relay` (host:port). */
async function openOnline(pair, site, relay) {
  const both = [pair.host, pair.joiner];
  for (const p of both) {
    p.cap.clear();
    p.sockets.length = 0;
    await p.page.goto(`${site}${wordle.path}`, { waitUntil: 'domcontentloaded' });
    await L(p.page, 'multiplayer.friendBtn').waitFor({ timeout: 30_000 });
  }
  for (const p of both) {
    for (const until = Date.now() + 20_000; !p.cap.frames('identify', { dir: 'out' }).length;) {
      if (Date.now() > until) throw new Error(`${p.label}: the page never identified to the relay (sockets: ${p.sockets.join(', ') || 'none'})`);
      await sleep(150);
    }
    if (p.sockets.some((s) => s !== relay)) throw new Error(`${p.label} is connected to ${p.sockets.join(', ')}, expected ${relay}`);
  }
}

/** Play the started Wordle round to the results on both screens: the host solves at once, the joiner on the second try. → scores */
async function playRound(pair) {
  const want = {};
  for (const [role, misses] of [['host', 0], ['joiner', 1]]) {
    const p = pair[role], { pg, ctx } = onlineCtx(p, 'perfect');
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: 30_000 });
    await sleep(900); // the playing screen's entrance, as in UI check's playOnline
    // The clicked Play 1v1 button keeps the focus, and Wordle leaves Enter to a focused button: click the board first.
    await pg.locator('.playing-wrap .wordle-board').click();
    const turns = [];
    for (let i = 0; i <= misses; i++) { await wordle.answer(pg, ctx, { correct: i === misses }); turns.push({ correct: i === misses }); }
    await waitDone(p);
    want[role] = wordle.expectedScore(turns, ctx);
  }
  for (const [role, other, headline] of [['host', 'joiner', 'You win!'], ['joiner', 'host', 'You lost']]) {
    const r = await settledResults(pair[role]);
    const got = `${r.headline} ${r.cards.map((c) => c.score).join('-')}`, expected = `${headline} ${want[role]}-${want[other]}`;
    if (got !== expected) throw new Error(`${pair[role].label}'s results read "${got}", expected "${expected}"`);
  }
  return want;
}

/**
 * Two full Wordle matches on `site` through the relay at `relay`: a friend room (create, join, start, both finish, results
 * on both), then, after leaving it, a 1v1. The 1v1 is there for the credit: a friend room pays nothing and the relay does
 * not report it (AUTH-7), so only a 1v1 shows that this relay and the API still understand each other. → the 1v1's scores
 */
export async function playMatches({ host, joiner, site, relay }) {
  const pair = { host, joiner };
  await openOnline(pair, site, relay);
  await roomWithBoth(pair);
  await startRoom(pair);
  await playRound(pair);
  for (const p of [host, joiner]) if (!(await ensureIdle(p, { path: `${site}${wordle.path}` }))) throw new Error(`${p.label} could not leave the finished friend room`);
  for (const p of [host, joiner]) p.cap.clear();
  await startMatch(pair);
  return playRound(pair);
}
