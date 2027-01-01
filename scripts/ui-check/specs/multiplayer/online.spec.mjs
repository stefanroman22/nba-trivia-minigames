// Multiplayer from the Play online page (/online, OnlineSetup.tsx) and the ways to go on that end up there: a random 1v1, a
// private room, a friend's challenge, a random game, a series, leaving, and a friend request to who you played. All of it stays there
// (docs/constraints/MULTIPLAYER_CONSTRAINTS.md MP-4, MP-18, MP-19, MP-21, MP-22). MP-ROOM-07, MP-RES-02 and MP-RESULT-03 run on
// every pair, the rest on pair A.
// The stand-in opponent is off in this stack (check-core/lib/stack.mjs), so two real players always meet each other.
import { readFileSync } from 'node:fs';
import { test, expect, L } from '../../lib/fixtures.mjs';
import { apiCall, clearFriendship, isFriend, tokenFor } from '../../lib/account.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import {
  answerLeave, both, checkResults, createRoom, finishBoth, itRolled, joinRoom, layoutBoth, leaveBy, lobbyCode, mpState, noticeMovesNothing, onlineWith, optionsShown, openPair,
  pickGame, planGame, readIntro, readStateLog, reelName, reelSpot, releasePair, shotBoth, startMatch, startRoom, startStateLog, stateTrail, waitNotice, waitState,
} from '../../lib/mp.mjs';
import { TTT_SCORES, lossScenario, playBoth, playDuel } from '../../lib/mp-play.mjs';
import { restProblem } from '../../lib/rest.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const ONLINE = '/online';
const SW = gameById('series-winner');
const pairAOnly = () => test.skip(({ mpPair }) => mpPair !== 'pairA', 'the same rules on every size: pair A only');
const text = async (loc) => ((await loc.first().innerText({ timeout: 5000 })) || '').replace(/\s+/g, ' ').trim();
const title = (p) => p.page.locator('.stage-title h1');
/** A message that leaves by itself stays 3.2 s: measured until after it has gone. */
const UNTIL_GONE = { tail: 4500 };
/** The games with Easy, Medium and Hard, from the game server's own list. */
const WITH_LEVELS = [...readFileSync(new URL('../../../../multiplayer_server/src/onlineGames.js', import.meta.url), 'utf8').matchAll(/id: "([a-z-]+)"[^}]*levels: true/g)].map((m) => m[1]);
const pick = (p, name) => L(p.page, 'multiplayer.onlineSwitch').filter({ hasText: name }).click();
const playing = (p) => p.page.locator('.stage-inner .om-stage--play > .om-board > .gf').innerText();
const nameOf = (pair, p) => (p === pair.host ? pair.joiner : pair.host).username;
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

/** In-page, per frame: what stands around a random game's box before its name has landed, and its bar from then on. */
function watchBox() {
  const w = (window.__mpBox = { sizes: [], level: false, bar: null, ran: null });
  const ratio = (g) => { const b = g.querySelector('.sb-bar')?.getBoundingClientRect(); return b && b.width > 20 ? g.querySelector('.sb-bar i').getBoundingClientRect().width / b.width : null; };
  const tick = () => {
    if (window.__mpBox !== w) return;
    const g = [...document.querySelectorAll('.stage-inner .om-intro-game')].pop();
    if (g && getComputedStyle(g).visibility !== 'hidden') {
      const r = ratio(g), level = g.querySelector('.sb-next-lvl');
      if (g.querySelector('.reel:not(.is-landed)')) {
        const size = parseFloat(getComputedStyle(g.querySelector('.reel'), '::before').width);
        if (size) w.sizes.push(size);
        w.level ||= !!level && getComputedStyle(level).visibility !== 'hidden' && +getComputedStyle(level).opacity > 0.05;
        if (r !== null) w.bar = Math.min(w.bar ?? 1, r);
      } else if (r !== null) w.ran = Math.min(w.ran ?? 1, r);
    }
    requestAnimationFrame(tick);
  };
  tick();
}
const watchMatch = async (p) => { await startStateLog(p.page); await p.page.evaluate(watchBox); };

/** What is played is news to these players: they come alone, under the title "Play online"; about 1.1 s later its box and its bar build
 *  themselves, names roll by, and only once the game stands there come its level and its name in the title, and does the bar start to
 *  run (MP-21). */
async function playersFirst(p, intro, name) {
  expect(intro, `${p.label}: "Match found" was seen`).toBeTruthy();
  expect(intro.gameAt, `${p.label}: the game came into view`).not.toBeNull();
  const after = intro.gameAt - intro.t;
  expect(after, `${p.label}: the players alone first`).toBeGreaterThan(100); // shown at once it is 0; a busy machine sees the players late
  expect(after, `${p.label}: the game about 1.1 s later`).toBeLessThan(2300);
  expect(itRolled(intro.spots), `${p.label}: names roll by (${intro.spots})`).toBe(true);
  expect(intro.seen, `${p.label}: the last one stands still in the window`).toBe(name);
  const box = await p.page.evaluate(() => window.__mpBox);
  expect(Math.max(...box.sizes) - Math.min(...box.sizes), `${p.label}: its box builds itself from the middle`).toBeGreaterThan(40);
  expect(box.level, `${p.label}: no level before it has landed`).toBe(false);
  expect(box.bar, `${p.label}: the bar is there, and full, before it has landed`).toBeGreaterThan(0.98);
  expect(box.ran, `${p.label}: then it runs out`).toBeLessThan(0.5);
  expect(intro.landedAt - intro.gameAt, `${p.label}: it lands about 1.6 s after that`).toBeGreaterThan(400);
  expect(intro.landedAt - intro.gameAt, `${p.label}: it lands about 1.6 s after that`).toBeLessThan(2600);
  expect(intro.game, `${p.label}: on the game that is played`).toBe(name);
  if (intro.namedAt !== null) expect(intro.namedAt - intro.landedAt, `${p.label}: the page's title does not give it away earlier`).toBeGreaterThan(-150);
  expect(intro.bar, `${p.label}: its bar starts full`).toBeGreaterThan(0.75);
  expect(intro.title, `${p.label}: the page does not name it yet`).toBe('Play online');
  expect(['Play online', name], `${p.label}: the title turns into the game's name with it`).toContain(intro.gameTitle);
}

/** What is played was known already (a challenge, a room's plan, Change game): it stands with the players at once, and the page names it. */
function gameAtOnce(p, intro, name) {
  expect(intro, `${p.label}: the players were seen`).toBeTruthy();
  expect(intro.game, `${p.label}: the game that was chosen`).toBe(name);
  expect(intro.gameAt, `${p.label}: the game came into view`).not.toBeNull();
  expect(intro.landedAt - intro.t, `${p.label}: together with the players`).toBeLessThan(400);
  expect(intro.spots, `${p.label}: nothing rolls for a game that is known`).toEqual([]);
  expect(intro.title, `${p.label}: the page names it at once`).toBe(name);
}

/** The game that was drawn, to its end: the host all right, the joiner not. A Tic-Tac-Toe duel is filled to a draw (no clock to
 *  wait out). → what checkResults expects */
async function playDrawn(pair, game, tag = '', counts = undefined) {
  const adapter = adapterFor(game.id);
  if (adapter.online?.turnBased) {
    await playDuel(pair, adapter, { script: 'draw', tag });
    return { host: { outcome: 'tie', score: TTT_SCORES.draw }, joiner: { outcome: 'tie', score: TTT_SCORES.draw }, times: false };
  }
  const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: lossScenario(adapter), tag, counts });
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
  await layoutBoth(pair);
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
  await expect(L(joiner.page, 'multiplayer.codeInput')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.roomCreate')).toHaveCount(0);
  await joiner.page.locator('.on-room button', { hasText: 'Back' }).click();
  await expect(L(joiner.page, 'multiplayer.roomCreate')).toBeVisible();
  await L(joiner.page, 'multiplayer.roomJoin').click();
  await shotBoth(pair, 'invite');
  await layoutBoth(pair);
  await L(joiner.page, 'multiplayer.codeInput').fill(code); // the last digit joins by itself
  await waitState(joiner, 'lobby');
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.seats')).toHaveCount(2);
    await expect(L(p.page, 'multiplayer.roomPlan')).toHaveText('Random game');
  });
  await expect(joiner.page.locator('.on-lobby [role="status"]')).toHaveText('Waiting for the host to start');
  await expect(L(joiner.page, 'multiplayer.roomChange'), 'only the host chooses').toHaveCount(0);
  await layoutBoth(pair);
  await shotBoth(pair, 'room');

  // Change shows the choices and Done, nothing else; the friend sees what is chosen.
  await L(host.page, 'multiplayer.roomChange').click();
  await expect(L(host.page, 'multiplayer.roomDone')).toBeVisible();
  await expect(L(host.page, 'multiplayer.closeRoom')).toHaveCount(0);
  await pickGame(host, logo);
  await layoutBoth(pair);
  await shotBoth(pair, 'choose');
  await L(host.page, 'multiplayer.roomDone').click();
  await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(logo.name, { timeout: 8000 }));
  await layoutBoth(pair);

  await both(pair, (p) => startStateLog(p.page));
  await L(host.page, 'multiplayer.roomStart').click();
  expect((await sameGameHere(pair)).id).toBe(logo.id);
  await both(pair, async (p) => gameAtOnce(p, await readIntro(p.page), logo.name));
  await both(pair, async (p) => { const bad = await restProblem(p.page); if (bad) p.audit.violation('rest', { selector: 'html', ...bad }); });
  await checkResults(pair, await playDrawn(pair, logo));

  await layoutBoth(pair);

  // After the game: the host has the next one, with the other ways on and out under it; the friend waits.
  await expect(L(host.page, 'multiplayer.playAgain')).toBeVisible();
  await expect(joiner.page.locator('.om-stage--results .om-prompt-text')).toContainText('Waiting for the host');
  await both(pair, optionsShown);
  await expect(L(host.page, 'multiplayer.resultsSeries')).toBeVisible();
  await expect(L(host.page, 'multiplayer.closeRoomLink')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.leaveRoomLink')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.resultsSeries')).toHaveCount(0);
  await layoutBoth(pair);
  await shotBoth(pair, 'results');

  // Back to the lobby, where a series can be planned too.
  await L(host.page, 'multiplayer.backToLobby').click();
  await both(pair, (p) => waitState(p, 'lobby', 10_000));
  expect(await lobbyCode(host), 'the same room').toBe(code);
  await layoutBoth(pair);
  await L(host.page, 'multiplayer.roomChange').click();
  await pick(host, 'Series');
  await expect(host.page.locator('.on-lobby .on-series')).toBeVisible();
  await layoutBoth(pair);
  await L(host.page, 'multiplayer.roomDone').click();
  await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(/^Series of 3/, { timeout: 8000 }));

  // Closed: both are back at the two ways in, not at the old code.
  await L(host.page, 'multiplayer.closeRoom').click();
  expect(await waitNotice(joiner, /closed the room/)).toBe('The host closed the room.');
  await both(pair, (p) => waitState(p, 'idle', 10_000));
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.roomCreate')).toBeVisible();
    await expect(L(p.page, 'multiplayer.roomJoin')).toBeVisible();
  });
  await expect(L(joiner.page, 'multiplayer.codeInput')).toHaveCount(0);
  await layoutBoth(pair);
  await shotBoth(pair, 'closed');
  await finishBoth(pair);
});

test.describe('pair A', () => {
  pairAOnly();

  test('[MP-MATCH-02] Play 1v1 on Play online, on Random: both get the same drawn game without leaving the page, play it to the end, and Random again draws another', async ({ mp }) => {
    test.setTimeout(420_000);
    const pair = await openPair(mp, ONLINE);
    const { host, joiner } = pair;
    await both(pair, (p) => expect(L(p.page, 'multiplayer.onlineSwitch').filter({ hasText: 'Random' })).toHaveAttribute('aria-checked', 'true'));
    await both(pair, (p) => watchMatch(p));
    await L(host.page, 'multiplayer.onlinePlay').click();
    await waitState(host, 'searching');
    await expect(title(host), 'nothing to name yet').toHaveText('Play online');
    await expect(L(host.page, 'multiplayer.roomCard'), 'rooms are gone once a search runs').toHaveCount(0);
    await L(joiner.page, 'multiplayer.onlinePlay').click();
    pair.type = 'match';
    const first = await sameGameHere(pair);
    await both(pair, async (p) => playersFirst(p, await readIntro(p.page), first.name));
    await checkResults(pair, await playDrawn(pair, first));
    const again = L(host.page, 'multiplayer.results').locator('.om-result-actions button', { hasText: 'Random again' });
    await expect(again).toBeVisible();
    await layoutBoth(pair);
    await shotBoth(pair, 'results');
    await both(pair, (p) => watchMatch(p));
    await again.click();
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });
    await both(pair, (p) => waitState(p, ['intro', 'playing'], 15_000));
    const second = await sameGameHere(pair);
    expect(second.id, 'another game than the last one').not.toBe(first.id);
    await both(pair, async (p) => playersFirst(p, await readIntro(p.page), second.name));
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
      await layoutBoth(pair);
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
      await both(pair, (p) => p.audit.layout({ scope: '.nt' }));
      await shotBoth(pair, 'challenge');
      await theirs.getByRole('button', { name: 'Decline' }).click();
      expect(await waitNotice(host, /declined/)).toBe(`${joiner.username} declined your challenge.`);
      await expect(theirs).toHaveCount(0);
      await expect(L(host.page, 'multiplayer.challenge').filter({ hasText: 'Waiting for' })).toHaveCount(0);

      await send();
      await both(pair, (p) => startStateLog(p.page));
      await theirs.getByRole('button', { name: 'Accept' }).click();
      pair.type = 'match';
      expect((await sameGameHere(pair)).name).toBe(chosen);
      await both(pair, async (p) => gameAtOnce(p, await readIntro(p.page), chosen));
      await expect(L(joiner.page, 'multiplayer.challenge')).toHaveCount(0);
      await shotBoth(pair, 'accepted');
      await finishBoth(pair);
    } finally {
      await clearFriendship(request, one.access, two.user.id);
    }
  });

  test('[MP-PROP-03] @slow a series asked for after a 1v1: accepted, it plays three different games one after another, each score out of 100, keeps the standings with only the next game named, and ends with every game and a winner', async ({ mp }) => {
    test.setTimeout(900_000);
    const pair = await openPair(mp, onlineWith(SW));
    const { host, joiner } = pair;
    await startMatch(pair);
    await playBoth(pair, adapterFor(SW.id));
    await both(pair, (p) => waitState(p, 'results', 30_000));
    await optionsShown(host);
    await L(host.page, 'multiplayer.resultsSeries').click();
    const send = host.page.locator('.modal-panel button', { hasText: 'Ask your opponent' });
    await host.page.waitForTimeout(400);
    await host.audit.layout({ scope: '.modal-panel' });
    await both(pair, (p) => watchMatch(p));
    await send.click();
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });

    const played = [], results = [], points = { host: 0, joiner: 0 };
    let next = null, rounds = 0; // the game the standings named; the rounds dealt so far
    const restarts = () => host.cap.frames('matchRestart', { dir: 'in' });
    for (let n = 1; n <= 3; n++) {
      const game = await sameGameHere(pair);
      // A game whose question cannot be loaded is replaced by another right away: what was announced is the round's first deal.
      const announced = gameById(restarts()[rounds].game.id).name;
      rounds = restarts().length;
      await both(pair, async (p) => {
        const intro = await readIntro(p.page);
        if (n === 1) {
          expect(intro?.eyebrow, `${p.label}: a series`).toBe('Series, 3 games');
          expect(intro?.label, `${p.label}: which game of it this is`).toBe('Game 1 of 3');
          expect([announced, game.name], `${p.label}: the game`).toContain(intro.game); // two names only when it was replaced
          await playersFirst(p, intro, intro.game);
        } else {
          // The standings named this game and lead straight into it: no players' cards in between (MP-21).
          expect(intro, `${p.label}: no intro before game ${n}`).toBeNull();
          expect(stateTrail(await readStateLog(p.page)), `${p.label}: from the standings into game ${n}`).toMatch(/results > playing$/);
          expect(next, `${p.label}: the game the standings named`).toBe(announced);
        }
        await startStateLog(p.page);
      });
      expect(await host.page.evaluate(() => !!document.activeElement?.closest('nav, header, footer')), 'the keyboard is with the game: Enter in Wordle must not press something in the header').toBe(false);
      expect(played, 'a game that was not in the series yet').not.toContain(game.id);
      played.push(game.id);
      // What the round can pay at most comes with it; a score then counts out of 100 (a duel is even, whatever it pays).
      const max = host.cap.frames('roundData', { dir: 'in' }).pop()?.seriesMax;
      const counts = (score) => Math.min(100, Math.round((100 * score) / max));
      // A game's own result gives way to the standings by itself after 3.5 s: its scores are noted as they stand on the screen.
      await both(pair, (p) => p.page.evaluate(`(() => {
        const spot = ${reelSpot.toString()};
        const rec = (window.__scores = { last: null, spots: [], bar: null, ran: null, stop: false });
        const tick = () => {
          const cards = [...document.querySelectorAll('.om-stage--results .om-matchup .om-pc .om-pc-score')].map((e) => Number(e.textContent));
          if (cards.length) rec.last = cards;
          const y = spot(document.querySelector('.om-stage--results .reel'));
          if (y !== null && !rec.spots.includes(y)) rec.spots.push(y);
          const reel = document.querySelector('.om-stage--results .reel'), bar = document.querySelector('.om-stage--results .sb-next-line:not(.is-off) .sb-bar')?.getBoundingClientRect();
          if (reel && bar?.width > 20) {
            const key = reel.classList.contains('is-landed') ? 'ran' : 'bar';
            rec[key] = Math.min(rec[key] ?? 1, document.querySelector('.om-stage--results .sb-bar i').getBoundingClientRect().width / bar.width);
          }
          if (!rec.stop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`));
      const want = await playDrawn(pair, game, `game${n}-`, counts);
      const duel = want.host.outcome === 'tie';
      if (!duel) expect(max, 'the round says what it can pay').toBeGreaterThan(0);
      // Then the standings, for a few seconds only: both screens are read at the same moment, once the numbers have counted up.
      const atOnce = (fn) => Promise.all([host, joiner].map(fn));
      await atOnce((p) => expect(p.page.locator('.om-stage--results .sb')).toBeVisible({ timeout: 30_000 }));
      const [h, j] = await atOnce(async (p) => {
        await p.page.waitForTimeout(900);
        return p.page.evaluate(() => {
          const rows = [...document.querySelectorAll('.sb-table .sb-row')].map((r) => ({ you: !!r.querySelector('.om-st-you'), points: Number(r.querySelector('.sb-pts').innerText) }));
          const t = (sel) => document.querySelector(`.om-stage--results ${sel}`)?.innerText ?? null;
          return { rows: rows.length, you: rows.find((r) => r.you)?.points, them: rows.find((r) => !r.you)?.points, best: rows[0]?.points, eyebrow: t('.om-eyebrow'), games: [...document.querySelectorAll('.sb-games .sb-game')].map((g) => [g.querySelector('.sb-name').innerText, ...[...g.querySelectorAll('.sb-res b')].map((b) => Number(b.innerText))]), title: document.querySelector('.stage-title h1').innerText };
        });
      });
      // The next game rolls in under them and is known about 2 s after they came.
      const landed = '.om-stage--results .reel.is-landed .sr-only';
      if (n < 3) await atOnce((p) => p.page.locator(landed).waitFor({ state: 'attached', timeout: 5000 }));
      const names = await atOnce((p) => p.page.evaluate(`((reel) => [reel?.querySelector('.sr-only')?.textContent ?? null, (${reelName.toString()})(reel)])(document.querySelector('.om-stage--results .reel.is-landed'))`));
      await atOnce((p) => p.audit.shot(`standings-${n}`));
      if (n < 3) await atOnce((p) => p.page.waitForFunction(() => window.__scores.ran !== null && window.__scores.ran < 0.95, null, { timeout: 2000 }).catch(() => {})); // the bar sets off softly
      const recs = await atOnce((p) => p.page.evaluate(() => { window.__scores.stop = true; return window.__scores; }));
      const shown = recs.map((r) => r.last);
      if (n < 3) for (const r of recs) {
        expect(r.bar, 'the bar under the standings stands full while the names roll').toBeGreaterThan(0.98);
        expect(r.ran, 'and runs once the game is known').toBeLessThan(0.95);
      }
      expect(recs.map((r) => itRolled(r.spots)), 'the next game rolls in on both screens, except after the last').toEqual([n < 3, n < 3]);
      expect(names.flat(), 'the same next game on both screens, standing in the window').toEqual(Array(4).fill(names[0][0]));
      if (!duel) expect(shown, 'each score out of 100, the same on both screens').toEqual([[counts(want.host.score), counts(want.joiner.score)], [counts(want.joiner.score), counts(want.host.score)]]);
      else expect(shown, 'a drawn duel counts the same for both, on both screens').toEqual([[shown[0]?.[0], shown[0]?.[0]], [shown[0]?.[0], shown[0]?.[0]]]);
      results.push(shown[0]);
      next = names[0][0];
      expect([h.rows, j.rows], 'both players are in the standings').toEqual([2, 2]);
      expect([j.them, j.you], 'both screens show the same totals').toEqual([h.you, h.them]);
      expect([h.best, j.best], 'the leader first').toEqual([Math.max(h.you, h.them), Math.max(h.you, h.them)]);
      expect([h.you - points.host, h.them - points.joiner], 'the totals grew by what this game counted for').toEqual(shown[0]);
      Object.assign(points, { host: h.you, joiner: h.them });
      for (const side of [h, j]) {
        const last = n === 3, left = 3 - n;
        expect(side.eyebrow && side.eyebrow.toLowerCase(), 'how much is left').toBe(last ? null : `standings, ${left} ${left === 1 ? 'game' : 'games'} left`);
        expect(Boolean(next), 'the next game is named, except after the last').toBe(!last);
        const mine = side === h ? results : results.map(([a, b]) => [b, a]);
        expect(side.games, 'the games are listed only at the end, each with its name and both scores').toEqual(last ? results.map((_, i) => [gameById(played[i]).name, ...mine[i]]) : []);
        if (last) expect(side.title).toBe('Series');
      }
      if (n < 3) await both(pair, (p) => p.audit.layout({ scope: 'section.stage-col' }));
    }
    expect(points.host).toBeGreaterThan(points.joiner);
    await expect(L(host.page, 'multiplayer.headline')).toHaveText('You win the series!');
    await expect(L(joiner.page, 'multiplayer.headline')).toHaveText('You lost the series');
    await both(pair, (p) => expect(L(p.page, 'multiplayer.playAgain')).toBeVisible());
    await both(pair, optionsShown);
    await layoutBoth(pair);
    await shotBoth(pair, 'series-over');
    await finishBoth(pair);
  });

  test('[MP-ROOM-08] a series in a private room: the friend can only leave; Stop series asks the host, during a game and after it, Stay keeps the series, Stop series brings both back to the room', async ({ mp }) => {
    test.setTimeout(420_000);
    const pair = await openPair(mp, ONLINE);
    const { host, joiner } = pair;
    const code = await createRoom(host);
    await joinRoom(joiner, code);
    await L(host.page, 'multiplayer.roomChange').click();
    await pick(host, 'Series');
    await expect(host.page.locator('.on-lobby .on-series')).toBeVisible();
    await L(host.page, 'multiplayer.roomDone').click();
    await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(/^Series of 3/, { timeout: 8000 }));
    await both(pair, (p) => startStateLog(p.page));
    await startRoom(pair);
    const game = await sameGameHere(pair);
    // During a game too, one press on Stop series must not end it for everyone.
    await host.page.waitForTimeout(600);
    await L(host.page, 'multiplayer.stopSeries').click();
    await expect(host.page.locator('.swal2-popup .swal2-html-container')).toHaveText('It ends for everyone. Games already finished keep their points.');
    await answerLeave(host, 'Stop the series?', 'stay');
    expect([await mpState(host.page), await mpState(joiner.page)], 'the game goes on').toEqual(['playing', 'playing']);
    await host.page.waitForTimeout(700);
    expect(await host.page.evaluate(() => document.activeElement?.textContent?.trim()), 'Stay leaves the keyboard to the game: Enter must not press Stop series again').not.toBe('Stop series');
    const max = host.cap.frames('roundData', { dir: 'in' }).pop()?.seriesMax;
    await playDrawn(pair, game, '', (score) => Math.min(100, Math.round((100 * score) / max)));
    await both(pair, (p) => waitState(p, 'results', 30_000));

    // Between two games there is only the quiet row, and one press on Stop series must not end it for everyone.
    await L(host.page, 'multiplayer.stopSeriesPill').click();
    await expect(host.page.locator('.swal2-popup .swal2-html-container')).toHaveText('It ends for everyone. Games already finished keep their points.');
    await answerLeave(host, 'Stop the series?', 'stay');
    // The next game starts about 8 s after the result: both screens at the same moment, and no pictures in between.
    await Promise.all([host, joiner].map(async (p) => {
      await expect(L(p.page, 'multiplayer.optionRows')).toHaveCount(1);
      await expect(L(p.page, 'multiplayer.resultsSeries')).toHaveCount(0);
    }));
    await expect(L(joiner.page, 'multiplayer.stopSeriesPill'), 'only the host can stop it').toHaveCount(0);
    await expect(L(joiner.page, 'multiplayer.leaveRoomLink')).toBeVisible();
    await L(host.page, 'multiplayer.stopSeriesPill').click(); // still there: Stay kept the series
    await answerLeave(host, 'Stop the series?', 'leave');
    await both(pair, (p) => waitState(p, 'lobby', 10_000));
    expect(await lobbyCode(host), 'the same room').toBe(code);
    await expect(L(joiner.page, 'multiplayer.seats')).toHaveCount(2);
    await shotBoth(pair, 'stopped');
    await finishBoth(pair);
  });

  test('[MP-MATCH-04] a series against a random player from Play online: Series, 3 games, Easy on both starts one; Back asks "Leave the series?" and Stay keeps it; Leave series ends it for both', async ({ mp }) => {
    test.setTimeout(240_000);
    const pair = await openPair(mp, ONLINE);
    const { host, joiner } = pair;
    await both(pair, async (p) => {
      await pick(p, 'Series');
      await L(p.page, 'multiplayer.onlineLevel').filter({ hasText: 'Easy' }).click();
      await expect(p.page.locator('.on-series [role="radio"]', { hasText: '3 games' })).toHaveAttribute('aria-checked', 'true');
      await expect(L(p.page, 'multiplayer.onlineLevel').filter({ hasText: 'Easy' })).toHaveAttribute('aria-checked', 'true');
      expect((await L(p.page, 'multiplayer.onlinePlay').innerText()).trim()).toBe('Play series');
      await p.page.waitForTimeout(600);
      await watchMatch(p);
    });
    await layoutBoth(pair);
    await shotBoth(pair, 'series-choice');
    await startMatch(pair);
    const game = await sameGameHere(pair);
    await both(pair, async (p) => {
      const intro = await readIntro(p.page);
      expect([intro?.eyebrow, intro?.label, intro?.game], p.label).toEqual(['Series, 3 games', 'Game 1 of 3', game.name]);
      await playersFirst(p, intro, game.name);
      expect(intro.level, `${p.label}: on the level that was asked for (${game.name})`).toBe(WITH_LEVELS.includes(game.id) ? 'Easy' : null);
    });

    const before = await playing(host);
    await host.page.evaluate(() => history.back());
    await answerLeave(host, 'Leave the series?', 'stay');
    expect(new URL(host.page.url()).pathname).toBe(ONLINE);
    expect(await mpState(host.page)).toBe('playing');
    expect(await mpState(joiner.page), 'the opponent notices nothing').toBe('playing');
    expect(await playing(host), 'the same question is still there').toBe(before);
    await layoutBoth(pair);
    await shotBoth(pair, 'stayed');
    await leaveBy(host, 'multiplayer.leaveSeries', 'Leave the series?');
    await waitState(host, 'idle');
    await waitState(joiner, 'ended', 10_000);
    // The standings stay, without a next game, and a new opponent is the way on.
    await expect(L(joiner.page, 'multiplayer.endedTitle')).toHaveText('Series ended');
    await expect(L(joiner.page, 'multiplayer.endedMsg')).toHaveText(`${host.username} left the series.`);
    await expect(L(joiner.page, 'multiplayer.stage').locator('.sb-table .sb-row')).toHaveCount(2);
    await expect(L(joiner.page, 'multiplayer.stage').locator('.sb-next-name, .reel')).toHaveCount(0);
    await expect(L(joiner.page, 'multiplayer.findNew')).toBeVisible();
    await layoutBoth(pair);
    await shotBoth(pair, 'series-ended');
    await expect(L(host.page, 'multiplayer.onlineSwitch').filter({ hasText: 'Series' }), 'the choices are what was played').toHaveAttribute('aria-checked', 'true');
    await finishBoth(pair);
  });
});

test('[MP-RES-02] Play 1v1 on the home page opens Play online, already searching; Back leaves a search without a question; during a match Back, the site\'s name in the header and a link at the foot of the page ask first: Stay keeps the match, Leave ends it for both and goes there', async ({ mp }) => {
  test.setTimeout(300_000);
  const pair = await openPair(mp, ONLINE);
  const { host, joiner } = pair;
  const home = async (p) => { await p.audit.goto('/', { waitFor: '#quick-play .pitch-actions button' }); await p.page.waitForTimeout(800); };
  const press = async (p) => { const b = p.page.locator('#quick-play .pitch-actions button'); await b.scrollIntoViewIfNeeded(); await b.click(); };
  const on = (p, path) => expect.poll(() => new URL(p.page.url()).pathname, { timeout: 10_000 }).toBe(path);
  await both(pair, home);

  // A search ends nothing, so Back just goes back.
  await press(host);
  await waitState(host, 'searching');
  await on(host, ONLINE);
  await expect(L(host.page, 'multiplayer.searching').locator('.sb-next-name')).toHaveText(SW.name);
  await host.page.waitForTimeout(600);
  await host.page.evaluate(() => history.back());
  await on(host, '/');
  await expect(L(host.page, 'multiplayer.question')).toHaveCount(0);
  await expect.poll(() => host.cap.frames('cancelFind', { dir: 'out' }).length + host.cap.frames('leaveMatch', { dir: 'out' }).length, { message: 'the search is called off' }).toBeGreaterThan(0);
  await host.page.waitForTimeout(800);

  await press(host);
  await waitState(host, 'searching');
  await press(joiner);
  pair.type = 'match';
  await both(pair, (p) => waitState(p, 'playing', 40_000));
  await expect(L(host.page, 'multiplayer.gameRoot')).toBeVisible();
  await host.page.waitForTimeout(900);
  await startStateLog(joiner.page);
  const round = await playing(host);
  const stays = async (how) => {
    expect(new URL(host.page.url()).pathname, `${how}: the page has not moved`).toBe(ONLINE);
    expect(await mpState(host.page), how).toBe('playing');
    expect(await playing(host), `${how}: the same question is still there`).toBe(round);
    await host.page.waitForTimeout(700); // a new way out is asked about once the last question has faded
  };

  // Back: asked twice, so the answer Stay does not use the question up.
  for (const how of ['Back', 'Back again']) {
    await host.page.evaluate(() => history.back());
    await expect(L(host.page, 'multiplayer.question')).toBeVisible({ timeout: 8000 });
    await host.page.waitForTimeout(400);
    if (how === 'Back') { await host.audit.layout({ scope: '.swal2-popup' }); await shotBoth(pair, 'question'); }
    await expect(host.page.locator('.swal2-popup .swal2-html-container')).toHaveText('It ends for both of you, and you get no points for it.');
    await answerLeave(host, 'Leave the match?', 'stay');
    await stays(how);
  }
  // The site's name in the header (the app's own navigation), then a plain link at the foot of the page.
  await host.page.locator('header a[href="/"], nav a[href="/"]').first().click();
  await answerLeave(host, 'Leave the match?', 'stay');
  await stays('the link home');
  expect(stateTrail(await readStateLog(joiner.page)), 'the opponent noticed nothing').toBe('playing');

  const foot = host.page.locator('footer a[href="/privacy"]').first();
  await foot.click();
  await answerLeave(host, 'Leave the match?', 'stay');
  await stays('a link at the foot');
  await foot.click();
  await answerLeave(host, 'Leave the match?', 'leave');
  await on(host, '/privacy');
  await waitState(joiner, 'ended', 10_000);
  await expect(L(joiner.page, 'multiplayer.endedMsg')).toHaveText('Your opponent left the match.');
  await layoutBoth(pair);
  await shotBoth(pair, 'left');

  // "Match ended" is over: Back leaves it without a question. And the match does not come back for the one who left.
  await joiner.page.evaluate(() => history.back());
  await on(joiner, '/');
  await expect(L(joiner.page, 'multiplayer.question')).toHaveCount(0);
  await host.audit.goto(ONLINE, { waitFor: '.stage-inner .on-setup' });
  await host.page.waitForTimeout(2000);
  expect(await mpState(host.page), 'the match that was left does not come back').toBe('idle');
  await joiner.audit.goto(ONLINE, { waitFor: '.stage-inner .on-setup' });

  // A room: leaving it by Back asks too, in the words of who you are in it. The buttons in the lobby itself do not.
  const code = await createRoom(host);
  await joinRoom(joiner, code);
  await host.page.waitForTimeout(600);
  await host.page.evaluate(() => history.back());
  await answerLeave(host, 'Close your room?', 'stay');
  expect(await lobbyCode(host), 'the same room').toBe(code);
  await planGame(pair, SW);
  await startRoom(pair);
  await host.page.waitForTimeout(700);
  await host.page.evaluate(() => history.back());
  await answerLeave(host, 'End the match?', 'stay');
  expect([await mpState(host.page), await mpState(joiner.page)], 'the room\'s match goes on').toEqual(['playing', 'playing']);
  await leaveBy(host, 'multiplayer.stopMatch', 'Stop the match?');
  await both(pair, (p) => waitState(p, 'lobby', 10_000));
  await joiner.page.waitForTimeout(700);
  await joiner.page.evaluate(() => history.back());
  await answerLeave(joiner, 'Leave the room?', 'leave');
  await on(joiner, '/');
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(1);
  await L(host.page, 'multiplayer.closeRoom').click();
  await waitState(host, 'idle');
  await expect(L(host.page, 'multiplayer.question')).toHaveCount(0);
  await joiner.audit.goto(ONLINE, { waitFor: '.stage-inner .on-setup' });
  await finishBoth(pair);
});

test('[MP-RESULT-03] a friend request to who you played: one press sends it and the button says so, the message at the top moves nothing on the page and leaves by itself; the other player\'s press makes you friends', async ({ mp, request }) => {
  test.setTimeout(300_000);
  const [one, two] = [await tokenFor('testuser1'), await tokenFor('testuser2')];
  await clearFriendship(request, one.access, two.user.id);
  try {
    const pair = await openPair(mp, onlineWith(SW));
    const { host, joiner } = pair;
    await startMatch(pair);
    const { h, j } = await playBoth(pair, adapterFor(SW.id));
    await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } });
    await expect(L(host.page, 'multiplayer.pointsToast'), 'the points message has gone').toHaveCount(0, { timeout: 8000 });
    const button = (p) => L(p.page, 'multiplayer.friendRequest');
    await both(pair, async (p) => {
      await expect(button(p), 'one button, at the opponent').toHaveCount(1);
      await expect(button(p)).toHaveAttribute('aria-label', `Send friend request to ${nameOf(pair, p)}`);
      await expect(button(p)).toHaveAttribute('aria-disabled', 'false');
    });
    await layoutBoth(pair);
    await shotBoth(pair, 'offered');

    const parts = ['.stage-title h1', '.om-headline', '.om-pc:has(.om-friend)', '.om-friend', '.om-result-actions'];
    const overview = async (who) => (await apiCall(request, who.access, 'GET', 'friends-overview/')).body;
    const sent = await noticeMovesNothing(host, parts, async () => {
      await button(host).click();
      expect(await waitNotice(host, /request/)).toBe(`Friend request sent to ${joiner.username}`);
      await host.audit.shot('sent');
    }, UNTIL_GONE);
    expect(sent.role, 'read out without interrupting').toBe('status');
    await expect(button(host)).toHaveAttribute('aria-label', `Friend request sent to ${joiner.username}`);
    await expect(button(host)).toHaveAttribute('aria-disabled', 'true');
    await expect(L(host.page, 'multiplayer.notice'), 'it leaves by itself').toHaveCount(0, { timeout: 6000 });
    expect((await overview(two)).incoming_requests.filter((r) => r.id === one.user.id), 'the request is with the other player').toHaveLength(1);

    const accepted = await noticeMovesNothing(joiner, parts, async () => {
      await button(joiner).click();
      expect(await waitNotice(joiner, /friends now/)).toBe(`You and ${host.username} are friends now`);
    }, UNTIL_GONE);
    expect(accepted.text).toBe(`You and ${host.username} are friends now`);
    await expect(button(joiner)).toHaveAttribute('aria-label', `You and ${host.username} are friends`);
    expect((await overview(two)).incoming_requests.filter((r) => r.id === one.user.id), 'nothing is waiting any more').toHaveLength(0);
    expect(await isFriend(request, one.access, two.user.id), 'they are friends').toBe(true);
    await layoutBoth(pair);
    await shotBoth(pair, 'friends');
    await finishBoth(pair);
  } finally {
    await clearFriendship(request, one.access, two.user.id);
  }
});
