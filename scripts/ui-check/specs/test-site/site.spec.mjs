// The test site's checks (docs/TEST_SITE.md): the made-up players log in on the real form, play alone, play each other
// online, and now and then somebody signs up and is deleted again. Against the real test backend, its Postgres and its
// game server, which the checks on a local copy never touch. Started by scripts/test-site/run.mjs; docs/testers/README.md.
// Production is on the block list of every page here (lib/test-site.mjs).
import { test, expect, L } from '../../lib/fixtures.mjs';
import { drawerMode, expectSignedIn, fillSignup, navState, openDrawer, openSignupTab } from '../../lib/account.mjs';
import { closeRankUp, newCtx, planFor, playTurns, realUserAgent, startGame, waitOver, watchLogSession } from '../../lib/game-driver.mjs';
import { fiberReader } from '../../lib/fiber.mjs';
import { openLogin } from '../../lib/guest.mjs';
import { both, checkResults, createRoom, ensureIdle, joinRoom, sleep, startRoom, waitIdentified, waitNotice, waitState } from '../../lib/mp.mjs';
import { playBoth } from '../../lib/mp-play.mjs';
import { adapterFor } from '../../games/index.mjs';
import { PLAYERS, assertClean, failureShots, openPlayer, passed, password, stages, testSitePolicy, throwaway } from '../../lib/test-site.mjs';

test.use({ userAgent: realUserAgent });

/** Between two answers online: the game server refuses a round finished faster than a person can (5 × 2.05 s). */
const PACE_MS = 700;
const series = adapterFor('series-winner');

const target = (baseURL) => {
  const { TEST_SITE_API: api, TEST_SITE_RELAY: relay, TEST_SITE_FORBIDDEN: forbidden } = process.env;
  if (!api || !relay || !forbidden) throw new Error('TEST_SITE_API, TEST_SITE_RELAY and TEST_SITE_FORBIDDEN are not set: start this with scripts/test-site/run.mjs');
  return { api, policy: testSitePolicy({ site: baseURL, api, relay, forbidden: forbidden.split(',') }) };
};

const openSite = (p) => p.audit.goto('/', { waitFor: '#games-grid .gtile' });

const made = new Map();
async function logIn(p, account) {
  if (/^TestPlayer/.test(account.username)) { // ONE-OFF PROOF, reverted: a sign-up that is deleted plays instead
    let me = made.get(p);
    if (!me) {
      me = throwaway(); me.username += p.label[0]; me.email = `${me.username.toLowerCase()}@swishquest.test`;
      made.set(p, me); account.username = me.username; account.email = me.email; p.username = me.username;
      await openLogin(p.page, p.vp); await openSignupTab(p.page);
      await fillSignup(p.page, { ...me, password: password() });
      await L(p.page, 'account.submit').click();
      await expectSignedIn(p.page, me.username);
      await expect(L(p.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 15_000 });
      return;
    }
  }
  const { page, vp } = p;
  await openLogin(page, vp);
  await L(page, 'account.loginId').fill(account.email);
  await L(page, 'account.password').fill(password());
  await L(page, 'account.submit').click();
  const chip = L(page, 'common.navUserChip').first(), refused = L(page, 'account.authError').first();
  await expect(chip.or(refused).first()).toBeVisible({ timeout: 20_000 });
  if (await refused.isVisible().catch(() => false)) throw new Error(`the log-in form refused ${account.username}: "${(await refused.innerText()).trim()}"`);
  await expectSignedIn(page, account.username);
  await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 10_000 });
}

async function logOut(p) {
  const { page, vp } = p;
  if (vp.width <= 500) {
    await openDrawer(page);
    await L(page, 'common.drawerLogout').click();
  } else {
    await L(page, 'common.navUserChip').click();
    await L(page, 'common.profileMenuLogout').click();
  }
  await L(page, 'common.logoutConfirm').click();
  await expect.poll(() => navState(page).then((s) => s.chip), { timeout: 10_000 }).toBeNull();
  if (!drawerMode(vp)) await expect(L(page, 'common.navLogin')).toBeVisible();
}

/** Run `steps(stage)`; on a failure keep a screenshot per player and let `leave` tidy up; always close the browsers. */
async function run(check, players, totalMs, steps, leave = async () => {}) {
  try {
    await steps(stages(check, totalMs, () => assertClean(players)));
    passed(check);
  } catch (e) {
    await failureShots(check, players);
    await Promise.race([leave().catch(() => {}), sleep(8000)]);
    throw e;
  } finally {
    for (const p of players) {
      const me = made.get(p), api = process.env.TEST_SITE_API;
      if (me) {
        const r = await p.context.request.post(`${api}/api/login/`, { data: { id: me.email, password: password() }, failOnStatusCode: false });
        const { access } = await r.json().catch(() => ({}));
        const d = await p.context.request.post(`${api}/api/account/delete/`, { headers: { Authorization: `Bearer ${access}` }, data: { confirm_username: me.username, confirm_text: 'delete' }, failOnStatusCode: false });
        console.log(`throwaway ${p.label}: login ${r.status()}, delete ${d.status()}`);
      }
      await p.audit.finalize().catch(() => {});
      await p.context.close().catch(() => {});
    }
  }
}

test('[TS-SOLO-01] a test player logs in, plays a game alone to the end, the score is saved, and logs out', async ({ browser, baseURL, userAgent }, testInfo) => {
  const { policy } = target(baseURL);
  const me = PLAYERS.joiner;
  const p = await openPlayer(browser, testInfo, { policy, baseURL, userAgent, label: 'solo', vpId: 'phone-390', username: me.username });
  await run('TS-SOLO-01', [p], 150_000, async (stage) => {
    await stage('open the site', () => openSite(p), 40);
    await stage('log in', () => logIn(p, me), 40);
    await stage('stay logged in after a reload', async () => { await p.page.reload(); await expectSignedIn(p.page, me.username); });
    const log = watchLogSession(p.page);
    const ctx = newCtx({ cap: p.cap, fiber: fiberReader(p.page), vp: p.vp, audit: p.audit }, 'perfect');
    let turns;
    await stage('start a game', async () => { await p.audit.goto(series.path, { waitFor: '.stage-col .idle' }); await startGame(p.page); });
    await stage('play it to the end', async () => {
      const r = await playTurns(p.page, series, ctx, { plan: planFor(series, 'perfect') });
      turns = r.turns;
      if (!r.over && !(await waitOver(p.page, series))) throw new Error('the game never ended');
    }, 70);
    await stage('save the score', async () => {
      const [sent] = await log.settled(1, 15_000);
      if (!sent) throw new Error('the site never sent the score');
      if (sent.status !== 200 && sent.status !== 201) throw new Error(`the backend answered ${sent.status} to the score`);
      expect(sent.body.score, 'the score that was sent').toBe(series.expectedScore(turns, ctx));
    });
    await stage('log out', async () => { await closeRankUp(p.audit, { timeout: 4000 }); await logOut(p); });
  });
});

test('[TS-ONLINE-01] two test players log in, play a private-room match to the end, start a second one that one of them leaves halfway, and log out', async ({ browser, baseURL, userAgent }, testInfo) => {
  const { policy } = target(baseURL);
  const open = (label, vpId) => openPlayer(browser, testInfo, { policy, baseURL, userAgent, label, vpId, username: PLAYERS[label].username });
  const host = await open('host', 'desktop-1366'), joiner = await open('joiner', 'phone-390');
  const pair = { host, joiner, type: 'friend' };
  /** Together, unlike mp.mjs `both`: two log-ins and two page loads fit the time cap. */
  const atOnce = (fn) => Promise.all([fn(host), fn(joiner)]);
  const paced = { ...series, answer: async (...args) => { await sleep(PACE_MS); return series.answer(...args); } };
  await run('TS-ONLINE-01', [host, joiner], 200_000, async (stage) => {
    await stage('open the site', () => atOnce(openSite), 40);
    await stage('log in', () => atOnce((p) => logIn(p, PLAYERS[p.label])), 40);
    await stage('connect to online play', async () => {
      await atOnce(async (p) => {
        p.cap.clear();
        await p.audit.goto(series.path, { waitFor: '.stage-col' });
        await waitIdentified(p);
        const [refused] = p.cap.frames('identifyError', { dir: 'in' });
        if (refused) throw new Error(`the game server refused the ${p.label}: ${refused.code}`);
      });
      // A run that was killed can leave a player in a room: leave it first.
      for (const p of [joiner, host]) if (!(await ensureIdle(p))) throw new Error(`the ${p.label} could not leave an old room`);
    }, 60);
    let code, scores;
    await stage('create a private room', async () => { code = await createRoom(host); });
    await stage('join the room with the code', async () => {
      await joinRoom(joiner, code);
      await both(pair, (p) => expect(L(p.page, 'multiplayer.seats')).toHaveCount(2));
    });
    await stage('start the game', () => startRoom(pair), 45);
    await stage('play a match to the end', async () => {
      const { h, j } = await playBoth(pair, paced, { host: 'perfect', joiner: 'wrong' });
      if (!(h.expected > j.expected)) throw new Error(`the host's right answers must outscore the joiner's (${h.expected} against ${j.expected})`);
      scores = { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } };
    }, 80);
    await stage('see the same result on both screens', () => checkResults(pair, scores), 40);
    await stage('start a second game', async () => {
      await L(host.page, 'multiplayer.playAgain').click();
      await both(pair, (p) => waitState(p, 'playing', 25_000));
    });
    await stage('tell the player who stays that the other one left', async () => {
      if (!(await ensureIdle(joiner))) throw new Error('the joiner could not leave the room');
      await waitState(host, 'lobby', 10_000);
      if (!(await waitNotice(host, /left, so the match ended/, { where: 'card' }))) throw new Error('the host was not told that the joiner left');
    });
    await stage('leave the room and log out', async () => {
      if (!(await ensureIdle(host))) throw new Error('the host could not leave the room');
      await atOnce(logOut);
    }, 40);
  }, () => Promise.all([ensureIdle(joiner), ensureIdle(host)]));
});

test('[TS-SIGNUP-01] somebody signs up, logs out, logs in again, and the account is deleted', async ({ browser, baseURL, userAgent }, testInfo) => {
  const { api, policy } = target(baseURL);
  const me = throwaway();
  const p = await openPlayer(browser, testInfo, { policy, baseURL, userAgent, label: 'signup', vpId: 'phone-390', username: me.username });
  const login = () => p.context.request.post(`${api}/api/login/`, { data: { id: me.email, password: password() }, failOnStatusCode: false });
  const remove = async () => {
    const r = await login();
    if (r.status() !== 200) return;
    const { access } = await r.json();
    await p.context.request.post(`${api}/api/account/delete/`, { headers: { Authorization: `Bearer ${access}` }, data: { confirm_username: me.username, confirm_text: 'delete' } });
  };
  await run('TS-SIGNUP-01', [p], 120_000, async (stage) => {
    await stage('open the site', () => openSite(p), 40);
    await stage('sign up', async () => {
      await openLogin(p.page, p.vp);
      await openSignupTab(p.page);
      await fillSignup(p.page, { ...me, password: password() });
      await L(p.page, 'account.submit').click();
      await expectSignedIn(p.page, me.username);
      await expect(L(p.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 15_000 });
    }, 40);
    await stage('log out', () => logOut(p));
    await stage('log in again', () => logIn(p, me), 40);
    await stage('delete the account again', async () => {
      await remove();
      const after = (await login()).status();
      if (after === 200) throw new Error('the account still exists after deleting it');
    });
  }, remove);
});
