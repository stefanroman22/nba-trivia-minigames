// Multiplayer: leaving and coming back. A 1v1 player leaving mid-game ends the match for the other ("Match ended"); a
// reload mid-match resumes inside the relay's 30 s grace window (multiplayer_server GRACE_MS: the seat is kept and a
// `resumeMatch` snapshot puts the player back); a friend-room host stopping the match takes both back to the lobby.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import {
  NOTICE, STAGE_BOX, both, finishBoth, layoutBoth, leaveBy, lobbyCode, motionBoth, onlineWith, openPair, recordClasses, recordTexts, releasePair, resumedChip, roomWithBoth, shotBoth, shownName, startMatch, startRoom,
  waitNotice, waitState,
} from '../../lib/mp.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const SW = gameById('series-winner');
const GRACE_MS = 30_000;
const CHIP = '.stage-inner .om-stage .om-playbar .om-chip';
const text = (loc) => loc.first().textContent({ timeout: 3000 }).then((t) => (t || '').replace(/\s+/g, ' ').trim(), () => null);

test('[MP-RES-01] the host leaves a 1v1 mid-game → the joiner sees "Match ended" / "Your opponent left the match." with Find new match / Close game; a reload mid-match resumes within the grace window; a friend-room host\'s Stop match takes both back to the lobby', async ({ mp }) => {
  test.setTimeout(360_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;

  // 1. 1v1, the host exits mid-game (the only leave control a 1v1 player has: "Close game").
  await startMatch(pair);
  await shotBoth(pair, 'playing');
  await motionBoth(pair, 'host Close game mid-match, after the question', async () => {
    await leaveBy(host, 'multiplayer.exitGameLink', 'Leave the match?');
    await waitState(host, 'idle');
    await waitState(joiner, 'ended', 10_000);
  }, STAGE_BOX);
  expect(await text(L(joiner.page, 'multiplayer.endedTitle'))).toBe('Match ended');
  const msg = await text(L(joiner.page, 'multiplayer.endedMsg'));
  if (msg !== 'Your opponent left the match.') joiner.audit.violation('ended', { selector: '.om-ended-msg', measured: `"${msg}"`, expected: '"Your opponent left the match."' });
  await expect(L(joiner.page, 'multiplayer.findNew')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.endedExit')).toBeVisible();
  await layoutBoth(pair);
  await shotBoth(pair, 'opponent-left');
  // Close game from "Match ended" → the idle card.
  await L(joiner.page, 'multiplayer.endedExit').click();
  await waitState(joiner, 'idle');

  // 2. A new 1v1; the joiner reloads mid-match → back on the playing screen of the same match (resumeMatch), well
  // within the 30 s grace; the host is told "<joiner> disconnected. Trying to reconnect..." then "<joiner> reconnected.".
  await startMatch(pair);
  const code = host.cap.frames('matchFound', { dir: 'in' }).pop()?.code;
  const jName = shownName(joiner, 'match');
  let resumeMs = null;
  const notices = await recordTexts(host.page, NOTICE, async () => {
    // The chip's state is asserted on its class (`om-chip is-${state}`, set synchronously from oppStatus), not on its
    // label: the label is a mode=wait SwapText, so a short offline window may never paint "Reconnecting".
    const chip = await recordClasses(host.page, CHIP, async () => {
      const t0 = Date.now();
      // Every screen the joiner is shown from the reload on: the choices, or a loader until the match is back.
      await joiner.page.addInitScript(() => {
        const log = (window.__back = []);
        const tick = () => {
          const inner = document.querySelector('.stage-inner');
          const s = !inner ? null : inner.querySelector('.on-setup') ? 'choices' : /Loading the game/.test(inner.textContent) || inner.querySelector('[aria-label^="Loading the game"]') ? 'loader' : 'match';
          if (s && log[log.length - 1]?.s !== s) log.push({ s, at: Date.now() });
          requestAnimationFrame(tick);
        };
        tick();
      });
      // The game server's answer is held for a moment, so that what stands there until then is seen on a fast machine too.
      await joiner.page.routeWebSocket(/\/socket\.io\//, (ws) => {
        const server = ws.connectToServer();
        let until = 0;
        server.onMessage((m) => {
          if (/"resumeMatch"/.test(String(m))) until = Date.now() + 900;
          const wait = until - Date.now();
          if (wait > 0) setTimeout(() => ws.send(m), wait); else ws.send(m);
        });
      });
      await joiner.page.reload({ waitUntil: 'domcontentloaded' });
      await expect(L(joiner.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: GRACE_MS });
      resumeMs = Date.now() - t0;
      await waitNotice(host, /reconnected\.$/, { timeout: 10_000 });
      await host.audit.shot('reconnected-notice');
    }, { tail: 300 });
    if (!resumedChip(chip.states)) host.audit.violation('resume', { selector: '.om-chip', measured: `opponent chip states ${chip.states.join(' → ') || '(none)'}`, expected: 'is-offline while the joiner is away, then is-playing again' });
    // End state on the label: "Playing" once the SwapText has finished its swap.
    const label = await host.page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return el && el.innerText.replace(/\s+/g, ' ').trim() === 'Playing';
    }, `${CHIP} .om-chip-state`, { timeout: 5000 }).then(() => 'Playing', () => text(host.page.locator(`${CHIP} .om-chip-state`)));
    if (label !== 'Playing') host.audit.violation('resume', { selector: '.om-chip-state', measured: `"${label}"`, expected: 'Playing after the reconnect' });
  }, { tail: 300 });
  joiner.audit.metrics.push({ kind: 'timing', label: 'reload → back on the playing screen', value: resumeMs, unit: 'ms', budget: GRACE_MS, route: joiner.audit.route });
  if (!notices.texts.includes(`${jName} disconnected. Trying to reconnect...`)) host.audit.violation('resume', { selector: NOTICE, measured: `notices ${JSON.stringify(notices.texts)}`, expected: `"${jName} disconnected. Trying to reconnect..."` });
  if (!notices.texts.includes(`${jName} reconnected.`)) host.audit.violation('resume', { selector: NOTICE, measured: `notices ${JSON.stringify(notices.texts)}`, expected: `"${jName} reconnected."` });
  const resumed = joiner.cap.frames('resumeMatch', { dir: 'in' }).pop();
  if (!resumed || resumed.code !== code || resumed.phase !== 'playing') joiner.audit.violation('resume', { selector: 'resumeMatch', measured: JSON.stringify(resumed && { code: resumed.code, phase: resumed.phase }), expected: `the same match (${code}) resumed in playing` });
  // The loader stands there before the game server has answered, and Play does not come back after it (the app gives up after 2.5 s).
  const back = await joiner.page.evaluate(() => window.__back), backAt = joiner.cap.events().filter((e) => e.dir === 'in' && e.event === 'resumeMatch').pop()?.at;
  const loaderAt = back.findIndex((b) => b.s === 'loader');
  if (loaderAt < 0 || back[loaderAt].at > backAt || back.slice(loaderAt).some((b) => b.s === 'choices' && b.at - back[loaderAt].at < 2000)) joiner.audit.violation('resume', { selector: '.stage-inner', measured: `after the reload: ${back.map((b) => `${b.s} (${b.at - backAt} ms)`).join(', ')}, 0 being the game server's answer`, expected: 'a loader until the match is back, not the choices with a second Play button' });
  await both(pair, async (p) => {
    expect(await waitState(p, 'playing')).toBe('playing');
    expect(await text(L(p.page, 'multiplayer.stageGameName'))).toBe(SW.name);
    expect(new URL(p.page.url()).pathname).toBe('/online');
  });
  // The message lies over the top of the page (MP-18) and leaves after 3.2 s: scan
  // the resting screen, once it has gone. A notice that never leaves, or an Close game that stays covered, fails here.
  await expect(host.page.locator(NOTICE), 'the "reconnected." notice leaves by itself').toHaveCount(0, { timeout: 6000 });
  await expect(L(host.page, 'multiplayer.exitGameLink')).toBeVisible();
  await L(host.page, 'multiplayer.exitGameLink').click({ trial: true, timeout: 3000 });
  await layoutBoth(pair);
  await shotBoth(pair, 'resumed');
  // Leave: the host exits, the joiner exits "Match ended".
  await leaveBy(host, 'multiplayer.exitGameLink', 'Leave the match?');
  await waitState(joiner, 'ended', 10_000);
  await L(joiner.page, 'multiplayer.endedExit').click();
  await both(pair, (p) => waitState(p, 'idle'));

  // 3. Friend room: the host's Stop match mid-game → both back in the lobby (same code), the joiner told
  // "The host ended the match.", the host can start again.
  const room = await roomWithBoth(pair, SW);
  await startRoom(pair);
  await motionBoth(pair, 'host Stop match', async () => {
    await leaveBy(host, 'multiplayer.stopMatch', 'Stop the match?');
    await both(pair, (p) => waitState(p, 'lobby', 10_000));
  }, STAGE_BOX);
  const stopped = await waitNotice(joiner, /ended the match/);
  if (stopped !== 'The host ended the match.') joiner.audit.violation('notice', { selector: NOTICE, measured: `"${stopped}"`, expected: '"The host ended the match."' });
  await both(pair, async (p) => {
    const again = p === host ? await lobbyCode(p) : String(p.cap.frames('friendLobbyUpdate', { dir: 'in' }).pop()?.code);
    if (again !== room) p.audit.violation('lobby', { selector: '.on-lobby', measured: `code ${again}`, expected: `the same room ${room}` });
    await expect(L(p.page, 'multiplayer.seats')).toHaveCount(2);
  });
  await expect(L(host.page, 'multiplayer.roomStart')).toBeVisible();
  await layoutBoth(pair);
  await shotBoth(pair, 'stopped');
  await finishBoth(pair);
});
