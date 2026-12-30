// Multiplayer from the Play online page (/online, OnlineSetup.tsx) and the ways to go on that end up there: a random 1v1, a
// private room, a friend's challenge, a random game and a series after a match. A game or series that starts there stays there
// (docs/constraints/MULTIPLAYER_CONSTRAINTS.md MP-4, MP-19, MP-21, MP-22). MP-ROOM-07 runs on every pair, the rest on pair A.
// The stand-in opponent is off in this stack (check-core/lib/stack.mjs), so two real players always meet each other.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { apiCall, clearFriendship, tokenFor } from '../../lib/account.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import {
  both, checkResults, finishBoth, lobbyCode, openMore, openPair, readIntro, releasePair, shotBoth, startMatch, startStateLog, waitState,
} from '../../lib/mp.mjs';
import { TTT_SCORES, lossScenario, playBoth, playDuel } from '../../lib/mp-play.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const ONLINE = '/online';
const SW = gameById('series-winner');
const pairAOnly = () => test.skip(({ mpPair }) => mpPair !== 'pairA', 'the same rules on every size: pair A only');
const text = async (loc) => ((await loc.first().innerText({ timeout: 5000 })) || '').replace(/\s+/g, ' ').trim();
const title = (p) => p.page.locator('.stage-title h1');
/** Measured with the pointer parked: a click leaves it where the button was, over whatever slides in there. A button under it is
 *  lifted 2 px (Button.tsx whileHover), which no finger does, and its touch area then covers part of the one above it. */
const layout = (pair) => both(pair, async (p) => {
  await p.page.mouse.move(0, 0);
  await p.page.waitForTimeout(300);
  await p.audit.layout({ scope: 'section.stage-col' });
});
const pick = (p, name) => L(p.page, 'multiplayer.onlineSwitch').filter({ hasText: name }).click();
async function pickGame(p, game) {
  await pick(p, 'Pick a game');
  await p.page.locator('.stage-inner .on-game').click();
  await expect(L(p.page, 'multiplayer.pickerGrid')).toBeVisible();
  await L(p.page, 'multiplayer.pickerItems').filter({ has: p.page.locator('.gp-name', { hasText: game.name }) }).click();
  await expect(L(p.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 5000 });
  await expect(p.page.locator('.stage-inner .on-game-name')).toHaveText(game.name);
}
/** The game of the newest match or restart (a Tic-Tac-Toe duel gets no roundData). */
const dealt = (p) => ['matchFound', 'matchRestart'].flatMap((name) => p.cap.events().filter((e) => e.dir === 'in' && e.event === name)).sort((a, b) => a.at - b.at).pop()?.args[0]?.game?.id;

/** Both are on the same game, on Play online, which carries that game's name. → the game */
async function sameGameHere(pair) {
  await both(pair, (p) => waitState(p, 'playing', 40_000));
  const [a, b] = await both(pair, async (p) => dealt(p));
  expect(a, 'a game was dealt').toBeTruthy();
  expect(b, 'both play the same game').toBe(a);
  const game = gameById(a);
  await both(pair, async (p) => {
    expect(new URL(p.page.url()).pathname, `${p.label} stays on Play online`).toBe(ONLINE);
    await expect(title(p)).toHaveText(game.name, { timeout: 10_000 });
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: 30_000 });
  });
  return game;
}

/** The game that was drawn, to its end: the host all right, the joiner not. A Tic-Tac-Toe duel is filled to a draw (no clock to
 *  wait out). → what checkResults expects */
async function playDrawn(pair, game, tag = '') {
  const adapter = adapterFor(game.id);
  if (adapter.online?.turnBased) {
    await playDuel(pair, adapter, { script: 'draw' });
    return { host: { outcome: 'tie', score: TTT_SCORES.draw }, joiner: { outcome: 'tie', score: TTT_SCORES.draw }, times: false };
  }
  const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: lossScenario(adapter), tag });
  expect(h.expected, 'the host outscores the joiner').toBeGreaterThan(j.expected);
  return { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } };
}

test('[MP-ROOM-07] a private room on Play online: create, join with the code, the host picks the game, start, a whole game, the lobby again with a series planned, close', async ({ mp }) => {
  test.setTimeout(420_000);
  const pair = await openPair(mp, ONLINE);
  const { host, joiner } = pair;
  const logo = gameById('name-logo');

  // Two ways in; the host's room starts on a random game and shows only what is needed to get a friend in.
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.roomCreate')).toBeVisible();
    await expect(L(p.page, 'multiplayer.roomJoin')).toBeVisible();
  });
  await layout(pair);
  await shotBoth(pair, 'setup');
  await L(host.page, 'multiplayer.roomCreate').click();
  await waitState(host, 'lobby');
  pair.type = 'friend';
  await expect(host.page.locator('.on-lobby button', { hasText: 'Send link' })).toBeVisible();
  await expect(L(host.page, 'multiplayer.roomStart'), 'nobody to play with yet').toHaveCount(0);
  await expect(L(host.page, 'multiplayer.roomCard'), 'the way in is gone once in a room').toHaveCount(0);
  const code = await lobbyCode(host);
  expect(code).toMatch(/^\d{6}$/);

  // Join room gives way to the code field, and Back brings the two buttons again.
  await L(joiner.page, 'multiplayer.roomJoin').click();
  await expect(L(joiner.page, 'multiplayer.roomCode')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.roomCreate')).toHaveCount(0);
  await joiner.page.locator('.on-room button', { hasText: 'Back' }).click();
  await expect(L(joiner.page, 'multiplayer.roomCreate')).toBeVisible();
  await L(joiner.page, 'multiplayer.roomJoin').click();
  await shotBoth(pair, 'invite');
  await layout(pair);
  await L(joiner.page, 'multiplayer.roomCode').fill(code); // the last digit joins by itself
  await waitState(joiner, 'lobby');
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.seats')).toHaveCount(2);
    await expect(L(p.page, 'multiplayer.roomPlan')).toHaveText('Random game');
  });
  await expect(joiner.page.locator('.on-lobby [role="status"]')).toHaveText('Waiting for the host to start');
  await expect(L(joiner.page, 'multiplayer.roomChange'), 'only the host chooses').toHaveCount(0);
  await layout(pair);
  await shotBoth(pair, 'room');

  // Change shows the choices and Done, nothing else; the friend sees what is chosen.
  await L(host.page, 'multiplayer.roomChange').click();
  await expect(L(host.page, 'multiplayer.roomDone')).toBeVisible();
  await expect(L(host.page, 'multiplayer.closeRoom')).toHaveCount(0);
  await pickGame(host, logo);
  await layout(pair);
  await shotBoth(pair, 'choose');
  await L(host.page, 'multiplayer.roomDone').click();
  await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(logo.name, { timeout: 8000 }));
  await layout(pair);

  await L(host.page, 'multiplayer.roomStart').click();
  expect((await sameGameHere(pair)).id).toBe(logo.id);
  await checkResults(pair, await playDrawn(pair, logo));

  await layout(pair);

  // After the game: the host has the next one, and behind More options the other ways on and out; the friend waits.
  await expect(L(host.page, 'multiplayer.playAgain')).toBeVisible();
  await expect(joiner.page.locator('.om-stage--results .om-prompt-text')).toContainText('Waiting for the host');
  await both(pair, openMore);
  await expect(L(host.page, 'multiplayer.resultsSeries')).toBeVisible();
  await expect(L(host.page, 'multiplayer.closeRoomLink')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.leaveRoomLink')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.resultsSeries')).toHaveCount(0);
  await layout(pair);
  await shotBoth(pair, 'results');

  // Back to the lobby, where a series can be planned too.
  await L(host.page, 'multiplayer.backToLobby').click();
  await both(pair, (p) => waitState(p, 'lobby', 10_000));
  expect(await lobbyCodeOf(host), 'the same room').toBe(code);
  await layout(pair);
  await L(host.page, 'multiplayer.roomChange').click();
  await pick(host, 'Series');
  await expect(host.page.locator('.on-lobby .on-series')).toBeVisible();
  await layout(pair);
  await L(host.page, 'multiplayer.roomDone').click();
  await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(/^Series of 3/, { timeout: 8000 }));

  // Closed: both are back at the two ways in, not at the old code.
  await L(host.page, 'multiplayer.closeRoom').click();
  await both(pair, (p) => waitState(p, 'idle', 10_000));
  await expect(joiner.page.locator('.on-problem')).toHaveText('The host closed the room.');
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.roomCreate')).toBeVisible();
    await expect(L(p.page, 'multiplayer.roomJoin')).toBeVisible();
  });
  await expect(L(joiner.page, 'multiplayer.roomCode')).toHaveCount(0);
  await layout(pair);
  await shotBoth(pair, 'closed');
  await finishBoth(pair);
});

/** The room's code with a friend in it: beside "Add a friend". */
const lobbyCodeOf = async (p) => (await text(p.page.locator('.on-lobby .om-room strong'))).replace(/\D/g, '');

test.describe('pair A', () => {
  pairAOnly();

  test('[MP-MATCH-02] Play 1v1 on Play online, on Random: both get the same drawn game without leaving the page, play it to the end, and Random again draws another', async ({ mp }) => {
    test.setTimeout(420_000);
    const pair = await openPair(mp, ONLINE);
    const { host, joiner } = pair;
    await both(pair, (p) => expect(L(p.page, 'multiplayer.onlineSwitch').filter({ hasText: 'Random' })).toHaveAttribute('aria-checked', 'true'));
    await L(host.page, 'multiplayer.onlinePlay').click();
    await waitState(host, 'searching');
    await expect(L(host.page, 'multiplayer.roomCard'), 'rooms are gone once a search runs').toHaveCount(0);
    await L(joiner.page, 'multiplayer.onlinePlay').click();
    pair.type = 'match';
    const first = await sameGameHere(pair);
    await checkResults(pair, await playDrawn(pair, first));
    const again = L(host.page, 'multiplayer.results').locator('.om-result-actions button', { hasText: 'Random again' });
    await expect(again).toBeVisible();
    await layout(pair);
    await shotBoth(pair, 'results');
    await again.click();
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });
    await both(pair, (p) => waitState(p, ['intro', 'playing'], 15_000));
    expect((await sameGameHere(pair)).id, 'another game than the last one').not.toBe(first.id);
    await shotBoth(pair, 'random-again');
    await finishBoth(pair);
  });

  test('[MP-MATCH-03] challenge a friend: they are shown online, get the challenge at the top of the page they are on, a decline is told to the sender, and an accept starts the chosen game for both on Play online', async ({ mp, request }) => {
    test.setTimeout(240_000);
    const [one, two] = [await tokenFor('testuser1'), await tokenFor('testuser2')];
    await clearFriendship(request, one.access, two.user.id);
    try {
      await apiCall(request, two.access, 'POST', 'send-friend-request/', { public_id: one.user.id });
      const asked = (await apiCall(request, one.access, 'GET', 'friends-overview/')).body.incoming_requests.find((r) => r.id === two.user.id);
      expect((await apiCall(request, one.access, 'POST', 'accept-friend-request/', { request_id: asked?.request_id })).status, 'they are friends').toBe(200);
      const pair = await openPair(mp, ONLINE);
      const { host, joiner } = pair;
      await joiner.audit.goto('/all-games', { waitFor: 'main' }); // the challenge finds a friend on any page

      await L(host.page, 'multiplayer.onlineOpponent').filter({ hasText: 'A friend' }).click();
      const chosen = 'Name the NBA Club';
      await pickGame(host, gameById('name-logo'));
      const row = L(host.page, 'multiplayer.onlineFriend').filter({ hasText: joiner.username });
      await expect(row.locator('.on-friend-state')).toHaveText('Online', { timeout: 25_000 });
      await layout(pair);
      await shotBoth(pair, 'friends');

      const theirs = L(joiner.page, 'multiplayer.challenge').filter({ hasText: 'challenged you' });
      const send = async () => {
        await row.getByRole('button').click();
        await expect(theirs).toContainText(`${host.username} challenged you`, { timeout: 8000 });
        await expect(theirs).toContainText(chosen);
        await expect(L(host.page, 'multiplayer.challenge').filter({ hasText: 'Waiting for' })).toContainText(joiner.username);
      };
      await send();
      await joiner.page.waitForTimeout(500);
      await expect(theirs).toBeInViewport({ ratio: 1 });
      const box = await theirs.boundingBox();
      expect(box.y + box.height / 2, 'in the upper half of the screen').toBeLessThan(joiner.vp.height / 2);
      await both(pair, (p) => p.audit.layout({ scope: '.ch-host' }));
      await shotBoth(pair, 'challenge');
      await theirs.getByRole('button', { name: 'Decline' }).click();
      await expect(L(host.page, 'multiplayer.challenge').filter({ hasText: `${joiner.username} declined your challenge.` })).toBeVisible({ timeout: 8000 });
      await expect(theirs).toHaveCount(0);
      await expect(L(host.page, 'multiplayer.challenge').filter({ hasText: 'Waiting for' })).toHaveCount(0);

      await send();
      await theirs.getByRole('button', { name: 'Accept' }).click();
      pair.type = 'match';
      expect((await sameGameHere(pair)).name).toBe(chosen);
      await expect(L(joiner.page, 'multiplayer.challenge')).toHaveCount(0);
      await shotBoth(pair, 'accepted');
      await finishBoth(pair);
    } finally {
      await clearFriendship(request, one.access, two.user.id);
    }
  });

  test('[MP-PROP-03] @slow a series asked for after a 1v1 on a game\'s own page: accepted, it moves both to Play online, plays three different games one after another, keeps the standings and ends with a winner', async ({ mp }) => {
    test.setTimeout(900_000);
    const pair = await openPair(mp, SW.path);
    const { host, joiner } = pair;
    await startMatch(pair);
    await playBoth(pair, adapterFor(SW.id));
    await both(pair, (p) => waitState(p, 'results', 30_000));
    await openMore(host);
    await L(host.page, 'multiplayer.resultsSeries').click();
    const send = host.page.locator('.modal-panel button', { hasText: 'Ask your opponent' });
    await host.page.waitForTimeout(400);
    await host.audit.layout({ scope: '.modal-panel' });
    await both(pair, (p) => startStateLog(p.page));
    await send.click();
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });

    const played = [], points = { host: 0, joiner: 0 };
    for (let n = 1; n <= 3; n++) {
      const game = await sameGameHere(pair);
      await both(pair, async (p) => {
        const intro = await readIntro(p.page);
        expect(intro?.eyebrow, `${p.label}: which game of the series this is`).toBe(`Series, game ${n} of 3`);
        await startStateLog(p.page);
      });
      expect(played, 'a game that was not in the series yet').not.toContain(game.id);
      played.push(game.id);
      await playDrawn(pair, game, `game${n}-`);
      // The game's own result gives way to the standings by itself.
      // They stay up for a few seconds only: both screens are read at the same moment, once the totals have counted up.
      const [h, j] = await Promise.all([host, joiner].map(async (p) => {
        await expect(p.page.locator('.om-stage--results .sb')).toBeVisible({ timeout: 30_000 });
        await p.page.waitForTimeout(900);
        return p.page.evaluate(() => {
          const [you, them] = [...document.querySelectorAll('.sb-total .sb-pts')].map((e) => Number(e.innerText));
          return { you, them, done: document.querySelectorAll('.sb-game .sb-res b').length / 2, next: document.querySelector('.sb-next-name')?.innerText ?? null };
        });
      }));
      await Promise.all([host, joiner].map((p) => p.audit.shot(`standings-${n}`)));
      expect(h.done, 'every game played so far has its result').toBe(n);
      expect([j.them, j.you], 'both screens show the same totals').toEqual([h.you, h.them]);
      expect(h.you, 'the host\'s points were added').toBeGreaterThan(points.host);
      Object.assign(points, { host: h.you, joiner: h.them });
      for (const side of [h, j]) expect(Boolean(side.next), 'the next game is named, except after the last').toBe(n < 3);
    }
    expect(points.host).toBeGreaterThan(points.joiner);
    await expect(L(host.page, 'multiplayer.headline')).toHaveText('You win the series!');
    await expect(L(joiner.page, 'multiplayer.headline')).toHaveText('You lost the series');
    await both(pair, (p) => expect(L(p.page, 'multiplayer.playAgain')).toBeVisible());
    await both(pair, openMore);
    await layout(pair);
    await shotBoth(pair, 'series-over');
    await finishBoth(pair);
  });
});
