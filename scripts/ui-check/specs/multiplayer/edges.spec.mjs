// Multiplayer: the ways a real match goes wrong. A dropped connection that comes back or stays gone (with an access
// token that expired meanwhile), a third player who meets a full / started / closed room and leaves twice, double
// clicks on Join and Start, and the host's account open on a second device. Pair A only (playwright.config.mjs); the
// extra browsers open inside the test (lib/mp.mjs openExtra). Series Winner throughout: the relay deals it from the
// local Django when no data host answers. The relay-only side of these cases is LC-ROOMS-11..13 (scripts/logic-check).
import { test, expect, L } from '../../lib/fixtures.mjs';
import { realUserAgent, expectedScore, playTurns } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { readStack } from '../../lib/stack.mjs';
import {
  CUT_NETWORK, MP_LOCAL_LOAD, NOTICE, TOAST, both, checkResults, checkWaiting, createRoom, creditsEnabled, finishBoth, joinRoom, layoutBoth, leaveBy, lobbyCode, mpState,
  networkSwitch, noticeMovesNothing, noticeText, onlineWith, openCodeEntry, openExtra, optionsShown, resultStays, openPair, readStateLog, recordClasses, recordTexts, releasePair, resumedChip, roomWithBoth, shotBoth, shownName, sleep,
  startMatch, startRoom, startStateLog, stateTrail, waitNotice, waitState,
} from '../../lib/mp.mjs';
import { onlineCtx, playBoth, playOnline, waitDone } from '../../lib/mp-play.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const SW = gameById('series-winner');
const adapter = adapterFor('series-winner');
const THIRD = 'testuser3w90'; // a solo-worker name no parallel worker ever reaches (never testuser3 itself)
const CHIP = '.stage-inner .om-stage .om-playbar .om-chip';
const text = (loc) => loc.first().innerText({ timeout: 3000 }).then((t) => t.replace(/\s+/g, ' ').trim(), () => null);

/** The account's points as the API answers them now, with the token the page itself holds. */
async function points(p) {
  const token = await p.page.evaluate(() => localStorage.getItem('accessToken'));
  const r = await fetch(`${readStack().api}/me/`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${p.label}: GET /me/ answered ${r.status}`);
  const body = await r.json();
  return (body.user || body).points;
}

/** The round on screen: its "ROUND n/5" label, the series line and both team names. */
const roundOnScreen = (p) => p.page.evaluate(() => {
  const root = document.querySelector('.stage-inner .om-stage--play');
  const t = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : null);
  return root && { round: (/ROUND\s*(\d+)\s*\/\s*(\d+)/i.exec(t(root)) || [])[1] || null, series: t(root.querySelector('.gf-eyebrow')), teams: [...root.querySelectorAll('.gf-board button span.font-display')].map(t).join(' / ') };
});

/** Type `code` under Join room (the last digit joins) → the inline refusal the player reads (null when none within 8 s). */
async function refusedJoin(p, code) {
  const { page } = p;
  await openCodeEntry(p); // emptied: that clears an earlier refusal, so the one read below is this join's
  await expect(L(page, 'multiplayer.joinError')).toHaveCount(0);
  await L(page, 'multiplayer.codeInput').fill(code);
  await expect(L(page, 'multiplayer.joinError')).toBeVisible({ timeout: 8000 }).catch(() => {});
  return text(L(page, 'multiplayer.joinError'));
}

/** A message at the top of the screen (MP-18) leaves by itself after 3.2 s: it must leave, and the layout is scanned after it. */
const noticeGone = (pair) => both(pair, (p) => expect(L(p.page, 'multiplayer.notice'), `${p.label}: the notice leaves by itself`).toHaveCount(0, { timeout: 6000 }));

const seats = (players, n) => Promise.all(players.map((p) => expect(L(p.page, 'multiplayer.seats'), `${p.label} sees ${n} seats`).toHaveCount(n)));
const framesIn = (p, name) => p.cap.frames(name, { dir: 'in' }).length;

test('[MP-NET-01] a 1v1 player\'s connection drops for a few seconds mid-round with an expired access token: the host is told, the player is back on the same question without a reload, the match finishes right, points are added once and the leaderboard agrees', async ({ mp }) => {
  test.setTimeout(300_000);
  let net;
  const pair = await openPair(mp, onlineWith(SW), { prepare: async ({ joiner }) => { net = await networkSwitch(joiner); } });
  const { host, joiner } = pair;
  const before = await both(pair, points);
  await startMatch(pair);

  // The joiner answers 2 of 5 right, then its access token expires and its connection is cut.
  const { pg, ctx } = onlineCtx(joiner, 'partial');
  await expect(L(joiner.page, 'multiplayer.gameRoot')).toBeVisible();
  const first = await playTurns(pg, adapter, ctx, { plan: () => true, stopAfter: 2 });
  const asked = await roundOnScreen(joiner);
  expect(asked.round, 'the joiner is on question 3 before the drop').toBe('3');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const expired = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ token_type: 'access', exp: 1_600_000_000, user_id: 1 })}.invalidsignature`;
  await joiner.page.evaluate((t) => { localStorage.setItem('accessToken', t); window.__sameDocument = true; }, expired);
  await startStateLog(joiner.page);

  const jName = shownName(joiner, 'match');
  let chip, awayMs;
  const notices = await recordTexts(host.page, NOTICE, async () => {
    chip = await recordClasses(host.page, CHIP, async () => {
      const t0 = Date.now();
      const said = await noticeMovesNothing(host, ['.stage-title h1', '.stage-shell', '.stage-inner .om-stage--play > .om-board > .gf'], async () => {
        await net.down();
        expect(await waitNotice(host, /disconnected/), 'the host is told about the drop').toBe(`${jName} disconnected. Trying to reconnect...`);
      });
      expect(said.role, 'read out without interrupting').toBe('status');
      await host.audit.shot('opponent-away');
      await sleep(Math.max(0, 4000 - (Date.now() - t0)));
      await net.up();
      expect(await waitNotice(host, /reconnected\.$/, { timeout: 20_000 }), 'the host is told about the return').toBe(`${jName} reconnected.`);
      awayMs = Date.now() - t0;
    }, { tail: 300 });
  }, { tail: 300 });
  joiner.audit.metrics.push({ kind: 'timing', label: 'connection cut → opponent told "reconnected."', value: awayMs, unit: 'ms', budget: 30_000, route: joiner.audit.route });
  if (!resumedChip(chip.states)) host.audit.violation('resume', { selector: '.om-chip', measured: `opponent chip states ${chip.states.join(' → ') || '(none)'}; notices ${JSON.stringify(notices.texts)}`, expected: 'is-offline while the joiner is away, then is-playing again' });

  // Same page, same question, nothing restarted, and the token renewed on the way back.
  expect(await joiner.page.evaluate(() => window.__sameDocument === true), 'the page did not reload').toBe(true);
  expect(await roundOnScreen(joiner), 'the joiner is on the same question as before the drop').toEqual(asked);
  expect(stateTrail(await readStateLog(joiner.page)), 'the joiner never left the playing screen').toBe('playing');
  expect((await joiner.cap.entries(/\/api\/token\/refresh\/$/)).map((r) => r.status), 'the expired token was refreshed').toEqual([200]);
  expect(await joiner.page.evaluate(() => localStorage.getItem('accessToken'))).not.toBe(expired);
  await shotBoth(pair, 'reconnected');
  await noticeGone(pair);
  await layoutBoth(pair);

  // The match ends normally: the host all right, the joiner 2 right (before the drop) and 3 wrong (after it).
  let h, jScore;
  const toasts = {};
  toasts.host = await recordTexts(host.page, TOAST, async () => {
    toasts.joiner = await recordTexts(joiner.page, TOAST, async () => {
      h = await playOnline(host, adapter, 'perfect', { tag: 'finish-' });
      await waitDone(host);
      await checkWaiting(pair, h.expected);
      const rest = await playTurns(pg, adapter, ctx, { plan: () => false });
      expect(rest.over, 'the joiner\'s round ends').toBe(true);
      jScore = expectedScore(adapter, [...first.turns, ...rest.turns], ctx);
      await both(pair, (p) => waitState(p, 'results', 30_000));
      await sleep(2000); // the toast is on screen for 1.5 s once Django has credited the match
    }, { tail: 200 });
  }, { tail: 200 });
  expect(jScore, 'two right answers before the drop still count').toBeGreaterThan(0);
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: jScore }, timeTie: false });
  await shotBoth(pair, 'results');

  if (creditsEnabled()) {
    // Each player's toast amount is what /me/ rose by, once, and what the leaderboard shows.
    const after = await both(pair, points);
    for (const [i, p] of [host, joiner].entries()) {
      const seen = toasts[p.label].texts.map((t) => /^\+(\d+) pts/.exec(t)).filter(Boolean).map((m) => Number(m[1]));
      expect([...new Set(seen)], `${p.label}: one "+N pts" amount on the results (${JSON.stringify(toasts[p.label].texts)})`).toHaveLength(1);
      expect(framesIn(p, 'pointsAwarded'), `${p.label}: credited once`).toBe(1);
      expect(after[i] - before[i], `${p.label}: /me/ rose by the toast amount`).toBe(seen[0]);
    }
    await optionsShown(host);
    await L(host.page, 'multiplayer.exitGameLink').click();
    await resultStays(joiner, host.username);
    await L(joiner.page, 'multiplayer.exitGameLink').click();
    await both(pair, (p) => waitState(p, 'idle'));
    await both(pair, async (p) => {
      await p.audit.goto('/leaderboard', { waitFor: '.lb-page [data-player-id]' });
      const viewAll = L(p.page, 'guest.leaderboardViewAll'); // only with more than ten players
      if (await viewAll.count()) { await viewAll.scrollIntoViewIfNeeded(); await viewAll.click(); }
      const list = L(p.page, 'multiplayer.leaderboardList').first(); // your own place outside the top ten is a second list
      await expect(list).toBeVisible();
      // Both players from this player's list; one outside the top 100 is only in their own "You" bar.
      for (const [i, q] of [host, joiner].entries()) {
        const row = L(p.page, 'multiplayer.leaderboardRows').and(p.page.locator(`[data-player-id="${q.user.id}"]`));
        const shown = (await row.count()) ? row : q === p ? L(p.page, 'multiplayer.leaderboardSelf') : null;
        if (!shown) { p.audit.metrics.push({ kind: 'note', label: `${q.username} is outside the top 100: read from their own board only`, value: after[i], unit: 'pts', route: '/leaderboard' }); continue; }
        expect(Number((await text(shown.locator('.lb-pts'))).replace(/\D/g, '')), `${p.label}'s leaderboard shows ${q.username}'s total`).toBe(after[i]);
      }
      await sleep(500); // the list's opening, for a readable shot
      await p.audit.shot('leaderboard');
      expect(await points(p), `${p.label}: nothing was added a second time`).toBe(after[p === host ? 0 : 1]);
      await p.page.goto(SW.path); // back on a page where releasePair() can check that nothing runs
      await waitState(p, 'idle');
    });
  } else {
    host.audit.metrics.push({ kind: 'note', label: 'points not checked: the relay or Django was not started by ui-check (no shared relay key)', value: 0, unit: '', route: host.audit.route });
  }
  await finishBoth(pair, { allow: [...MP_LOCAL_LOAD, CUT_NETWORK] });
});

test('[MP-NET-02] @slow a 1v1 player\'s connection stays gone past the 30 s grace: the host sees "Match ended", the player who comes back too late is told why, and nobody gets points', async ({ mp }) => {
  test.setTimeout(240_000);
  let net;
  const pair = await openPair(mp, onlineWith(SW), { prepare: async ({ joiner }) => { net = await networkSwitch(joiner); } });
  const { host, joiner } = pair;
  const before = await both(pair, points);
  await startMatch(pair);
  const t0 = Date.now();
  await net.down();
  expect(await waitNotice(host, /disconnected/)).toBe(`${shownName(joiner, 'match')} disconnected. Trying to reconnect...`);
  await waitState(host, 'ended', 45_000);
  const graceMs = Date.now() - t0;
  host.audit.metrics.push({ kind: 'timing', label: 'connection cut → "Match ended" (30 s grace)', value: graceMs, unit: 'ms', budget: 30_000, route: host.audit.route });
  expect(graceMs, 'the seat is held for the whole grace window').toBeGreaterThan(28_500);
  expect(await text(L(host.page, 'multiplayer.endedTitle'))).toBe('Match ended');
  expect(await text(L(host.page, 'multiplayer.endedMsg'))).toBe('Your opponent left the match.');

  // Back online after the seat is gone: the round on screen gives way to the reason, with a way out.
  await net.up();
  await waitState(joiner, 'ended', 25_000);
  expect(await text(L(joiner.page, 'multiplayer.endedTitle'))).toBe('Match ended');
  expect(await text(L(joiner.page, 'multiplayer.endedMsg'))).toBe('You were away too long and left the room.');
  await expect(L(joiner.page, 'multiplayer.findNew')).toBeVisible();
  // For the shot: the headline centred. A new stage is brought into view by itself (MP-17), unless the player's input stopped it.
  await L(joiner.page, 'multiplayer.endedTitle').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await shotBoth(pair, 'ended');
  await layoutBoth(pair);
  await both(pair, async (p) => { await L(p.page, 'multiplayer.endedExit').click(); await waitState(p, 'idle'); });
  expect(await both(pair, points), 'an unfinished match adds no points').toEqual(before);
  await finishBoth(pair, { allow: [...MP_LOCAL_LOAD, CUT_NETWORK] });
});

test('[MP-ROOM-04] three and more players: a full room (four seats), a room that already started and a closed room each refuse the code with their own reason; one player leaving the lobby frees the seat, one leaving mid-round does not stop the others', async ({ mp }) => {
  test.setTimeout(420_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  const third = await openExtra(mp, { username: THIRD, vpId: 'tablet-768', label: 'third' });
  const all = [host, joiner, third];

  // Full: four seats, all taken. The fifth is refused, and nobody can be added any more.
  const code = await roomWithBoth(pair, SW);
  await expect(L(host.page, 'multiplayer.addFriend')).toBeVisible();
  const fourth = await openExtra(mp, { username: 'testuser3w91', vpId: 'phone-360', label: 'fourth' });
  const fifth = await openExtra(mp, { username: 'testuser3w92', vpId: 'phone-414', label: 'fifth' });
  await joinRoom(third, code);
  await seats(all, 3);
  await third.audit.shot('joined');
  await joinRoom(fourth, code);
  await seats([...all, fourth], 4);
  await expect(L(host.page, 'multiplayer.addFriend')).toHaveCount(0);
  await layoutBoth(pair);
  await fourth.audit.layout({ scope: 'section.stage-col' });
  await shotBoth(pair, 'four-seats');
  expect(await refusedJoin(fifth, code)).toBe('That room is already full.');
  await fifth.audit.layout({ scope: 'section.stage-col' });
  await fifth.audit.shot('full');
  await L(fourth.page, 'multiplayer.leaveRoom').click();
  await waitState(fourth, 'idle');
  await seats(all, 3);

  // The third leaves the lobby too, and joins again.
  await L(third.page, 'multiplayer.leaveRoom').click();
  await waitState(third, 'idle');
  await seats([host, joiner], 2);
  await both(pair, (p) => expect(L(p.page, 'multiplayer.seats').filter({ hasText: `#${third.user.id}` })).toHaveCount(0));
  await expect(L(host.page, 'multiplayer.roomStart'), 'the two who stayed can still start').not.toHaveAttribute('aria-disabled', 'true');
  await shotBoth(pair, 'third-left-lobby');
  await joinRoom(third, code);
  await seats(all, 3);

  // Mid-round the third leaves: the others are told and keep their round.
  await startRoom(pair);
  await waitState(third, 'playing', 20_000);
  await both(pair, (p) => expect(L(p.page, 'multiplayer.playbarChip')).toHaveCount(2));
  const rounds = await both(pair, roundOnScreen);
  await leaveBy(third, 'multiplayer.leaveRoomLink', 'Leave the room?');
  const told = await Promise.all([host, joiner].map((p) => waitNotice(p, /left the match/)));
  expect(told).toEqual([`${THIRD} left the match.`, `${THIRD} left the match.`]);
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.playbarChip')).toHaveCount(1);
    expect(await mpState(p.page)).toBe('playing');
  });
  expect(await both(pair, roundOnScreen), 'both keep the question they were on').toEqual(rounds);
  await shotBoth(pair, 'third-left-round');
  await noticeGone(pair);

  // Started: the code no longer lets anyone in.
  await waitState(third, 'idle');
  expect(await refusedJoin(third, code)).toBe('That match has already started.');
  await third.audit.shot('started');

  // The two who stayed finish with a normal two-player result.
  const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: 'wrong', tag: 'two-' });
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected }, timeTie: false });
  await layoutBoth(pair);
  await shotBoth(pair, 'results');

  // Closed: the host closes the room, and the code is dead.
  await optionsShown(host);
  await leaveBy(host, 'multiplayer.closeRoomLink', 'Close your room?');
  await waitState(joiner, 'ended', 10_000);
  expect(await text(L(joiner.page, 'multiplayer.endedMsg'))).toBe('The host closed the room.');
  expect(await refusedJoin(third, code)).toBe('No room found for that code.');
  await third.audit.shot('closed');
  await finishBoth(pair);
});

test('[MP-ROOM-05] a double click on Join room (a game\'s page) and on Start acts once: two seats, no error, one match and one round for each player', async ({ mp }) => {
  test.setTimeout(180_000);
  const pair = await openPair(mp, SW.path);
  const { host, joiner } = pair;
  const code = await createRoom(host);
  await L(joiner.page, 'multiplayer.friendBtn').click();
  await L(joiner.page, 'multiplayer.enterCodeBtn').click();
  await L(joiner.page, 'multiplayer.codeInput').fill(code);
  await expect(L(joiner.page, 'multiplayer.joinBtn')).toBeEnabled();
  const errors = await recordTexts(joiner.page, 'p.fp-err', async () => {
    await L(joiner.page, 'multiplayer.joinBtn').dblclick();
    await waitState(joiner, 'lobby');
    await seats([host, joiner], 2);
  }, { tail: 1000 }); // a refusal of the second click would land after the lobby
  expect(errors.texts, 'no join error at any moment').toEqual([]);
  expect(String(joiner.cap.frames('friendLobbyUpdate', { dir: 'in' }).pop()?.code ?? joiner.cap.frames('friendRoomJoined', { dir: 'in' }).pop()?.code), 'the room of that code').toBe(code);
  await shotBoth(pair, 'joined-once');

  await L(host.page, 'multiplayer.roomStart').dblclick();
  await both(pair, (p) => waitState(p, 'playing', 30_000));
  await sleep(1500); // a second start would deal a second round by now
  await both(pair, async (p) => {
    expect(framesIn(p, 'matchFound'), `${p.label}: one matchFound`).toBe(1);
    expect(framesIn(p, 'roundData'), `${p.label}: one round`).toBe(1);
    expect(framesIn(p, 'friendError') + framesIn(p, 'friendJoinError'), `${p.label}: no refusal from the relay`).toBe(0);
    await expect(L(p.page, 'multiplayer.playing')).toHaveCount(1);
    await expect(L(p.page, 'multiplayer.playbarChip')).toHaveCount(1);
    expect((await roundOnScreen(p)).round).toBe('1');
    await expect(L(p.page, 'multiplayer.notice')).toHaveCount(0);
  });
  await layoutBoth(pair);
  await shotBoth(pair, 'started-once');
  await finishBoth(pair);
});

/** The host's room with the joiner seated, then the host's account opened on a second device. → { code, second } */
async function secondDevice(mp, pair) {
  const code = await roomWithBoth(pair, SW);
  const second = await openExtra(mp, { username: pair.host.username, vpId: 'tablet-768', label: 'second', idle: false });
  await waitState(second, 'lobby', 15_000);
  expect(await lobbyCode(second), 'the second device shows the same room').toBe(code);
  await seats([second, pair.joiner], 2);
  await expect(L(second.page, 'multiplayer.roomStart')).not.toHaveAttribute('aria-disabled', 'true');
  return { code, second };
}

test('[MP-TABS-01] the host opens the same account on a second device: the lobby is there with both seats, Start works from it, the joiner\'s match is not disturbed and each player gets one result', async ({ mp }) => {
  test.setTimeout(240_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { joiner } = pair;
  const { second } = await secondDevice(mp, pair);
  await second.audit.layout({ scope: 'section.stage-col' });
  await second.audit.shot('same-lobby');

  await startStateLog(joiner.page);
  const live = { ...pair, host: second };
  await startRoom(live);
  const { h, j } = await playBoth(live, adapter, { host: 'perfect', joiner: 'wrong' });
  await checkResults(live, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected }, timeTie: false });
  const trail = stateTrail(await readStateLog(joiner.page));
  expect(trail, 'the joiner never sees "Match ended"').not.toContain('ended');
  await both(live, async (p) => expect(framesIn(p, 'matchResult'), `${p.label}: one result`).toBe(1));
  await shotBoth(live, 'results');
  await finishBoth(pair);
});

test('[MP-TABS-02] the device the host left behind: pressing Start there starts the match or says why it cannot', async ({ mp }) => {
  test.setTimeout(180_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host } = pair;
  await secondDevice(mp, pair);
  // The first device still shows the room with a ready Start button.
  expect(await mpState(host.page)).toBe('lobby');
  await expect(L(host.page, 'multiplayer.roomStart')).not.toHaveAttribute('aria-disabled', 'true');
  const said = async () => [await text(L(host.page, 'multiplayer.lobby')), await noticeText(host.page)].join(' | ');
  const cardBefore = await said();
  await L(host.page, 'multiplayer.roomStart').click();
  let after = cardBefore, state = 'lobby';
  for (const until = Date.now() + 8000; Date.now() < until && state === 'lobby' && after === cardBefore; await sleep(200)) {
    state = await mpState(host.page);
    after = await said();
  }
  await shotBoth(pair, 'start-on-first-device');
  await finishBoth(pair);
  test.fail(true, 'known bug: once a second device takes the seat, Start on the first device does nothing and says nothing (relay uidOf() is null for the replaced socket)');
  expect({ state, changed: after !== cardBefore }, 'within 8 s of Start the match starts or the page says why not').not.toEqual({ state: 'lobby', changed: false });
});
