// Multiplayer: after a 1v1 match, the play-again / switch-game handshake (OnlineMatch ResultActions, relay
// proposeAgain / proposeSwitch / respondProposal / cancelProposal). Friend rooms have no handshake (the host restarts
// for everyone), so these run on random 1v1 matches. Rounds are played with the Series Winner adapter.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import {
  NOTICE, STAGE_BOX, both, checkResults, finishBoth, layoutBoth, motionBoth, onlineWith, optionsShown, openPair, readIntro, releasePair, resultStays, shotBoth, shownName, startMatch, startStateLog, waitNotice, waitState,
} from '../../lib/mp.mjs';
import { playBoth } from '../../lib/mp-play.mjs';
import { TTT_ONLINE, wordlePoints } from '../../../../src/utils/gameScoring.ts';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const SW = gameById('series-winner');
const adapter = adapterFor('series-winner');
const text = (loc) => loc.first().textContent({ timeout: 3000 }).then((t) => (t || '').replace(/\s+/g, ' ').trim(), () => null);
const WATCH = ['.stage-shell', '.stage-inner .om-stage--results', '.stage-inner .om-stage--results .om-prompt, .stage-inner .om-stage--results .om-result-actions'];

/** Both players on the results of a finished 1v1 (host all right, joiner all wrong). The results controls
 *  below time out in 10 s if anything covers them. */
async function toResults(pair, tag = '') {
  await startMatch(pair);
  const { h, j } = await playBoth(pair, adapter, { tag });
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } });
}

/** The joiner has received its `n`-th play-again / switch request (a new socket frame, not a prompt left on screen). */
const newRequest = (p, n) => expect.poll(() => p.cap.frames('proposalReceived', { dir: 'in' }).length, { timeout: 5000, message: `request #${n} reaches the ${p.label}` }).toBe(n);

/** A passing message may not lie on the result (it once hid most of "You win!"): judged while it is up, with the headline in
 *  the middle of the screen, and the page left where it was. */
async function headlineClear(p) {
  const was = await p.page.evaluate(() => window.scrollY);
  await L(p.page, 'multiplayer.headline').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await p.audit.layout({ scope: '.stage-inner', rules: ['text-covered', 'covered-part'], settle: false });
  await p.audit.shot('notice');
  await p.page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), was);
}

/** The default result actions (Play again, Change game) are back on a player's screen. */
const actionsBack = (p) => expect(L(p.page, 'multiplayer.playAgain')).toBeVisible({ timeout: 5000 });

test('[MP-PROP-01] rematch: request → decline (notice on the host) → request → cancel (the joiner\'s request goes away) → request → accept starts a new match for both; equal scores are split by time ("Same score, faster time wins")', async ({ mp }) => {
  test.setTimeout(420_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  await toResults(pair);
  const hostShown = shownName(host, 'match');
  let requests = 0;

  // 1. Request → the host waits ("Rematch request sent"), the joiner is asked (Accept / Decline). The actions box glides.
  await motionBoth(pair, 'Play again → request', async () => {
    await L(host.page, 'multiplayer.playAgain').click({ timeout: 10_000 });
    await expect(L(host.page, 'multiplayer.cancelRequest')).toBeVisible({ timeout: 5000 });
    await expect(L(joiner.page, 'multiplayer.accept')).toBeVisible({ timeout: 5000 });
  }, WATCH);
  await newRequest(joiner, ++requests);
  expect(await text(L(host.page, 'multiplayer.promptText'))).toBe('Rematch request sent. Waiting for your opponent...');
  expect(await text(L(joiner.page, 'multiplayer.promptText'))).toBe(`${hostShown} wants a rematch`);
  await expect(L(joiner.page, 'multiplayer.decline')).toBeVisible();
  await layoutBoth(pair);
  await shotBoth(pair, 'request');

  // 2. Decline → the host is told "<joiner> declined." and both are back on the plain result actions. (The relay tells
  // only the proposer: respondProposal(false) sends proposalDeclined to the others and nothing to the decliner, and the
  // client clears nothing locally, so the decliner's own prompt is checked separately.)
  await motionBoth(pair, 'Decline', async () => {
    await L(joiner.page, 'multiplayer.decline').click({ timeout: 10_000 });
    await actionsBack(host);
  }, WATCH);
  const declined = await waitNotice(host, /declined\.$/);
  await headlineClear(host);
  if (declined !== `${shownName(joiner, 'match')} declined.`) host.audit.violation('notice', { selector: NOTICE, measured: `"${declined}"`, expected: `"${shownName(joiner, 'match')} declined."` });
  await expect(L(host.page, 'multiplayer.prompt')).toHaveCount(0);
  const stale = await expect(L(joiner.page, 'multiplayer.prompt')).toHaveCount(0, { timeout: 5000 }).then(() => false, () => true);
  if (stale) {
    const what = await text(L(joiner.page, 'multiplayer.promptText'));
    joiner.audit.violation('stale-prompt', { selector: '.om-prompt', measured: `5 s after Decline the decliner still sees "${what}" with Accept / Decline (Accept now does nothing: the relay already dropped the request)`, expected: 'the declined request leaves the decliner\'s screen too; the result actions come back' });
  }
  await shotBoth(pair, 'declined');

  // 3. Request again, then the host cancels it: the joiner's request disappears with "The request was withdrawn."
  // (The joiner's Accept may still be the stale one from step 2: wait for a NEW proposalReceived frame.)
  // The joiner is reading the answers when it comes: that window makes way, the request must be seen.
  await optionsShown(joiner);
  await L(joiner.page, 'multiplayer.reviewBtn').click();
  await expect(L(joiner.page, 'multiplayer.review')).toBeVisible({ timeout: 5000 });
  await L(host.page, 'multiplayer.playAgain').click({ timeout: 10_000 });
  await newRequest(joiner, ++requests);
  await expect(L(joiner.page, 'multiplayer.accept')).toBeVisible({ timeout: 5000 });
  await expect(L(joiner.page, 'guest.modalBackdrop'), 'See answers closes for a request').toHaveCount(0, { timeout: 5000 });
  await motionBoth(pair, 'Cancel request', async () => {
    await L(host.page, 'multiplayer.cancelRequest').click({ timeout: 10_000 });
    await both(pair, actionsBack);
  }, WATCH);
  const withdrawn = await waitNotice(joiner, /withdrawn/);
  if (withdrawn !== 'The request was withdrawn.') joiner.audit.violation('notice', { selector: NOTICE, measured: `"${withdrawn}"`, expected: '"The request was withdrawn."' });
  await both(pair, (p) => expect(L(p.page, 'multiplayer.prompt')).toHaveCount(0));
  await shotBoth(pair, 'withdrawn');

  // 4. Request → Accept: a new match for both (VS intro, a fresh round), same game.
  const rounds = host.cap.frames('roundData', { dir: 'in' }).length;
  await L(host.page, 'multiplayer.playAgain').click({ timeout: 10_000 });
  await newRequest(joiner, ++requests);
  await expect(L(joiner.page, 'multiplayer.accept')).toBeVisible({ timeout: 5000 });
  await both(pair, (p) => startStateLog(p.page));
  const first = host.cap.frames('matchFound', { dir: 'in' }).pop().level, level = first[0].toUpperCase() + first.slice(1);
  await motionBoth(pair, 'Accept → new match', async () => {
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });
    await both(pair, (p) => waitState(p, ['intro', 'playing'], 15_000));
  }, STAGE_BOX);
  await both(pair, (p) => waitState(p, 'playing', 30_000));
  if (host.cap.frames('roundData', { dir: 'in' }).length !== rounds + 1) host.audit.violation('rematch', { selector: 'roundData', measured: `${host.cap.frames('roundData', { dir: 'in' }).length - rounds} new rounds`, expected: 'exactly one new round dealt' });
  await both(pair, async (p) => {
    const intro = await readIntro(p.page);
    expect(intro?.game, `${p.label}: the same game again`).toBe(SW.name);
    expect(intro.level, `${p.label}: on the same level, nobody is asked`).toBe(level);
    expect(intro.gameAt !== null && intro.gameAt - intro.t < 400, `${p.label}: it stands with the players at once (${intro.t} and ${intro.gameAt} ms)`).toBe(true);
  });
  await shotBoth(pair, 'rematch-started');

  // The rematch, both all right: equal scores, the host finishes first (the joiner waits while the host plays), so the
  // clock decides: host "You win!", joiner "You lost", both with "Same score, faster time wins".
  const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: 'perfect', tag: 'rematch-' });
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected }, timeTie: true });
  await layoutBoth(pair);
  await shotBoth(pair, 'rematch-results');
  // The joiner goes: the host keeps the result, with a new opponent as the way on.
  await optionsShown(joiner);
  await L(joiner.page, 'multiplayer.exitGameLink').click({ timeout: 10_000 });
  await resultStays(host, joiner.username);
  await layoutBoth(pair);
  await shotBoth(pair, 'opponent-gone');
  await finishBoth(pair);
});

test('[MP-PROP-02] change-game proposal from the results: the picker (1v1 notes "up to N pts"), the request on both sides, accept → both on the new game', async ({ mp }) => {
  test.setTimeout(360_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  const target = gameById('name-logo');
  await toResults(pair);

  await optionsShown(host);
  await L(host.page, 'multiplayer.resultsChangeGame').click({ timeout: 10_000 });
  await expect(L(host.page, 'multiplayer.pickerGrid')).toBeVisible();
  await host.page.waitForTimeout(400);
  const items = await host.page.evaluate(() => [...document.querySelectorAll('.modal-panel .gp-grid button.gp-item')].map((b) => ({ name: b.querySelector('.gp-name')?.textContent.trim(), note: b.querySelector('.gp-note')?.textContent.trim(), disabled: b.disabled })));
  if (items[0]?.name !== 'Random game' || items[0].disabled) host.audit.violation('picker', { selector: '.gp-item', measured: JSON.stringify(items[0]), expected: 'Random game is the first card' });
  const cur = items.find((i) => i.name === SW.name);
  if (!cur || cur.disabled || cur.note !== 'Change level') host.audit.violation('picker', { selector: '.gp-item.is-current', measured: JSON.stringify(cur), expected: '"Change level", open (a game with levels)' });
  const other = items.find((i) => i.name === target.name);
  if (!other || !/^up to \d+ pts$/.test(other.note || '')) host.audit.violation('picker', { selector: '.gp-note', measured: JSON.stringify(other), expected: '1v1 tiles name the points: "up to N pts"' });
  const pays = ['wordle', 'tictactoe'].map((id) => items.find((i) => i.name === gameById(id).name)?.note);
  expect(pays, 'the most these two pay in a 1v1, not alone').toEqual([wordlePoints(0, true), TTT_ONLINE.win].map((n) => `up to ${n} pts`));
  await host.audit.layout({ scope: '.modal-panel' });
  await shotBoth(pair, 'picker');

  // Change level: the same game again, and only here the one who asked picks its level.
  const pickCard = (game) => L(host.page, 'multiplayer.pickerItems').filter({ has: host.page.locator('.gp-name', { hasText: game.name }) }).click();
  await pickCard(SW);
  await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });
  const choice = (p) => p.page.locator('.stage-inner .om-level');
  await expect(choice(host).locator('.om-introline')).toHaveText('Pick the level', { timeout: 8000 });
  await expect(choice(joiner).locator('.om-introline')).toHaveText(`${shownName(host, 'match')} picks the level`);
  await expect(choice(joiner).locator('[role="radio"]')).toHaveCount(0);
  const wanted = choice(host).locator('[role="radio"][aria-checked="false"]').last();
  const level = (await wanted.innerText()).trim().toLowerCase();
  await wanted.click();
  await both(pair, (p) => waitState(p, 'playing', 30_000));
  const rounds = await both(pair, async (p) => p.cap.frames('roundData', { dir: 'in' }).pop());
  expect(rounds.map((r) => [r.game?.id, r.level]), 'both play the same game on the level that was picked').toEqual([[SW.id, level], [SW.id, level]]);
  const { h, j } = await playBoth(pair, adapter, { tag: 'level-' });
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } });
  await optionsShown(host);
  await L(host.page, 'multiplayer.resultsChangeGame').click({ timeout: 10_000 });
  await expect(L(host.page, 'multiplayer.pickerGrid')).toBeVisible();
  await host.page.waitForTimeout(400);

  await motionBoth(pair, `propose ${target.name}`, async () => {
    await pickCard(target);
    await expect(L(host.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 5000 });
    await expect(L(host.page, 'multiplayer.cancelRequest')).toBeVisible({ timeout: 5000 });
    await expect(L(joiner.page, 'multiplayer.accept')).toBeVisible({ timeout: 5000 });
  }, WATCH);
  expect(await text(L(host.page, 'multiplayer.promptText'))).toBe(`Switch to ${target.name} sent. Waiting for your opponent...`);
  expect(await text(L(joiner.page, 'multiplayer.promptText'))).toBe(`${shownName(host, 'match')} wants to switch to ${target.name}`);
  await layoutBoth(pair);
  await shotBoth(pair, 'switch-request');

  await both(pair, (p) => startStateLog(p.page));
  await motionBoth(pair, 'Accept the switch', async () => {
    await L(joiner.page, 'multiplayer.accept').click({ timeout: 10_000 });
    await both(pair, (p) => waitState(p, ['intro', 'playing'], 15_000));
  }, STAGE_BOX);
  await both(pair, (p) => waitState(p, 'playing', 30_000));
  await both(pair, async (p) => {
    expect(new URL(p.page.url()).pathname, 'still on Play online').toBe('/online');
    const intro = await readIntro(p.page);
    expect(intro?.game, `${p.label}: the game that was asked for`).toBe(target.name);
    expect(intro.gameAt !== null && intro.gameAt - intro.t < 400, `${p.label}: it stands with the players at once (${intro.t} and ${intro.gameAt} ms)`).toBe(true);
    await expect(L(p.page, 'multiplayer.stageGameName')).toHaveText(target.name, { timeout: 10_000 });
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible();
    const rd = p.cap.frames('roundData', { dir: 'in' }).pop();
    if (!rd || !rd.game || rd.game.id !== target.id) p.audit.violation('switch', { selector: 'roundData', measured: `newest round is for ${rd && rd.game ? rd.game.id : 'nothing'}`, expected: `a ${target.id} round` });
  });
  await layoutBoth(pair);
  await shotBoth(pair, 'switched');
  await finishBoth(pair);
});
