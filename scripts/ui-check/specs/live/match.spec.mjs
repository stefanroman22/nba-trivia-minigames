// The live match check: two hidden test players (Django `is_test`, manage.py live_test_accounts) sign in on the real form,
// play one private-room match, start a second one and sign out. It proves the three deployments (site, API, relay) work
// together, which no read-only probe can. Started by scripts/live-match/run.mjs; docs/testers/README.md.
//
// It never plays a random 1v1: a stranger could be on the other side (and the relay refuses findMatch to a test account).
// The game is Series Winner: two seats, and the relay deals it from the API, as MP-RESULT-01.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { drawerMode, expectSignedIn, navState, openDrawer } from '../../lib/account.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { openLogin } from '../../lib/guest.mjs';
import { both, checkResults, createRoom, ensureIdle, joinRoom, sleep, startRoom, waitIdentified, waitNotice, waitState } from '../../lib/mp.mjs';
import { playBoth } from '../../lib/mp-play.mjs';
import { adapterFor } from '../../games/index.mjs';
import { assertClean, clearTokens, failureShots, liveAccounts, liveMatchPolicy, openPlayers, passed, stages } from '../../lib/live-match.mjs';

test.use({ userAgent: realUserAgent });

const GAME = '/series-winner';
/** Between two answers: the relay refuses a round finished faster than a person can (5 × 2.05 s). */
const PACE_MS = 700;
const SEAT_NAMES = '.fp-seat:not(.is-empty) .fp-seat-name';

/** Together, unlike mp.mjs `both`: two sign-ins and two page loads fit the time cap. */
const atOnce = (pair, fn) => Promise.all([fn(pair.host), fn(pair.joiner)]);

async function logIn(p, account) {
  const { page, vp } = p;
  await openLogin(page, vp);
  await L(page, 'account.loginId').fill(account.email);
  await L(page, 'account.password').fill(account.password);
  await L(page, 'account.submit').click();
  const chip = L(page, 'common.navUserChip').first(), refused = L(page, 'account.authError').first();
  await expect(chip.or(refused).first()).toBeVisible({ timeout: 20_000 });
  if (await refused.isVisible().catch(() => false)) throw new Error(`the sign-in form refused the ${p.label}: "${(await refused.innerText()).trim()}"`);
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

test('[MP-LIVE-01] two hidden test players sign in, play a private-room match, start a second one that one of them leaves halfway, and sign out', async ({ browser, baseURL, userAgent }, testInfo) => {
  const { LIVE_MATCH_API: api, LIVE_MATCH_RELAY: relay } = process.env;
  if (!api || !relay) throw new Error('LIVE_MATCH_API and LIVE_MATCH_RELAY are not set: start this with scripts/live-match/run.mjs');
  const policy = liveMatchPolicy({
    site: baseURL,
    api,
    relay,
    forbidden: (process.env.LIVE_MATCH_FORBIDDEN || '').split(',').filter(Boolean),
  });
  const accounts = liveAccounts();
  const ids = [accounts.host.public_id, accounts.joiner.public_id].sort();
  const pair = await openPlayers(browser, testInfo, { policy, baseURL, userAgent, accounts });
  const { host, joiner } = pair;
  const series = adapterFor('series-winner');
  const paced = { ...series, answer: async (...args) => { await sleep(PACE_MS); return series.answer(...args); } };
  // The per-step limits are generous; the whole run stays under this, so a hang still leaves the room before the timeout.
  // After every step: no write outside the allow-list and no broken match rule so far.
  const stage = stages(110_000, () => assertClean(pair));
  let code = null;

  try {
    await stage('open the site', () => atOnce(pair, (p) => p.audit.goto('/', { waitFor: '#games-grid .gtile' })), 40);
    await stage('log in', () => atOnce(pair, (p) => logIn(p, accounts[p.label])), 40);
    await stage('stay signed in after a reload', () => atOnce(pair, async (p) => {
      await p.page.reload();
      await expectSignedIn(p.page, p.username);
    }));
    await stage('connect to online play', async () => {
      await atOnce(pair, async (p) => {
        p.cap.clear();
        await p.audit.goto(GAME, { waitFor: '.stage-col' });
        await waitIdentified(p);
        const [refused] = p.cap.frames('identifyError', { dir: 'in' });
        if (refused) throw new Error(`the relay refused the ${p.label}: ${refused.code}`);
      });
      await both(pair, (p) => waitState(p, 'idle'));
    });
    await stage('create a private room', async () => { code = await createRoom(host); });
    await stage('join the room with the code', async () => {
      await joinRoom(joiner, code);
      await both(pair, async (p) => {
        await expect(L(p.page, 'multiplayer.seats')).toHaveCount(2);
        const seated = await L(p.page, 'multiplayer.seatsBox').locator(SEAT_NAMES).evaluateAll((els) => els.map((e) => (/ #(\S+)$/.exec(e.title || '') || [])[1] || '?')); // title: "name #id"
        if (seated.sort().join() !== ids.join()) throw new Error(`someone other than the two test players is in the room (${seated.length} seats taken)`);
      });
    });
    await stage('start the game', () => startRoom(pair), 45);
    let scores;
    await stage('play one round', async () => {
      const { h, j } = await playBoth(pair, paced, { host: 'perfect', joiner: 'wrong' });
      if (!(h.expected > j.expected)) throw new Error(`the host's right answers must outscore the joiner's (${h.expected} against ${j.expected})`);
      scores = { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } };
    }, 70);
    await stage('see the right result', () => checkResults(pair, scores), 40);
    await stage('start a second game', async () => {
      await L(host.page, 'multiplayer.playAgain').click();
      await both(pair, (p) => waitState(p, 'playing', 25_000));
    });
    await stage('tell the player who stays that the other one left', async () => {
      if (!(await ensureIdle(joiner))) throw new Error('the joiner could not leave the room');
      await waitState(host, 'lobby', 10_000);
      if (!(await waitNotice(host, /left, so the match ended/, { where: 'card' }))) throw new Error('the host was not told that the joiner left');
    });
    await stage('leave the room', async () => {
      for (const p of [joiner, host]) if (!(await ensureIdle(p))) throw new Error(`the ${p.label} could not leave the room`);
    });
    await stage('log out', () => atOnce(pair, logOut));
    passed();
  } catch (e) {
    await failureShots(pair);
    await Promise.race([Promise.all([ensureIdle(joiner), ensureIdle(host)]).catch(() => {}), sleep(8000)]);
    await clearTokens(pair);
    throw e;
  } finally {
    for (const p of [host, joiner]) {
      await p.audit.finalize().catch(() => {});
      await p.context.close().catch(() => {});
    }
  }
});
