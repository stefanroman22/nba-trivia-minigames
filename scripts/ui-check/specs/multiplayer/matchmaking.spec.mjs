// Multiplayer: random 1v1 matchmaking, from a game's page (MultiplayerPanel "Play online") through Play online's "Play 1v1" to
// OnlineMatch searching / intro / playing. The relay pairs a searcher at once with anyone waiting for the same game (rank only
// orders the candidates: multiplayer_server/src/index.js pickOpponent), and the local relay has no other players, so testuser1
// searching first and testuser2 pressing Play 1v1 on the same game always meet each other. Helpers lib/mp.mjs.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById, fadeSummary, recordFrames } from '../../lib/guest.mjs';
import {
  WATCH_STAGE, both, finishBoth, layoutBoth, leaveBy, motion, motionBoth, mpState, openPair, readIntro, readStateLog, releasePair,
  shotBoth, shownName, startStateLog, stateTrail, waitState,
} from '../../lib/mp.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const SW = gameById('series-winner');
const innerText = (loc) => loc.first().innerText({ timeout: 3000 }).then((t) => t.replace(/\s+/g, ' ').trim(), () => null);

test('[MP-MATCH-01] Play online on a game\'s page opens Play online with that game picked; Play 1v1 by both: searching → match found → VS intro → playing; a lone search cancels back to the choices without a snap', async ({ mp }) => {
  test.setTimeout(240_000);
  const pair = await openPair(mp, SW.path);
  const { host, joiner } = pair;
  await both(pair, async (p) => {
    await L(p.page, 'multiplayer.playOnline').click();
    await expect(p.page, 'the game goes along in the address').toHaveURL(new RegExp(`/online\\?game=${SW.id}(&level=\\w+)?$`), { timeout: 10_000 });
    await expect(L(p.page, 'multiplayer.onlineGameName')).toHaveText(SW.name);
    expect(await innerText(L(p.page, 'multiplayer.onlinePlay'))).toBe('Play 1v1');
    await p.page.waitForTimeout(600);
    await startStateLog(p.page);
  });
  await layoutBoth(pair);
  await shotBoth(pair, 'picked');

  // Host searches alone: the searching screen names the game that was picked, and the rooms are gone.
  await motion(host, 'host Play 1v1 → searching', async () => {
    await L(host.page, 'multiplayer.onlinePlay').click();
    await waitState(host, 'searching');
  }, WATCH_STAGE);
  await expect(L(host.page, 'multiplayer.searching')).toContainText('Finding an opponent');
  await expect(L(host.page, 'multiplayer.searching').locator('.sb-next-name'), 'the game that was picked').toHaveText(SW.name);
  await expect(L(host.page, 'multiplayer.stageGameName'), 'the page names it from the search on').toHaveText(SW.name);
  await expect(L(host.page, 'multiplayer.searchingCancel')).toHaveText('Cancel');
  await expect(L(host.page, 'multiplayer.roomCard')).toHaveCount(0);
  await layoutBoth(pair);
  await shotBoth(pair, 'host-searching');

  // Who is on each card of the first intro frame with both: the name's title holds the player's id, the line under it their points.
  await both(pair, (p) => p.page.evaluate(() => {
    const tick = () => {
      const cards = [...document.querySelectorAll('.om-stage .om-matchup .om-pc')].map((c) => ({ id: /#\w+$/.exec(c.querySelector('.om-pc-name')?.title || '')?.[0] || null, points: c.querySelector('.om-pc-tag')?.textContent.trim() || null }));
      if (cards.length === 2) window.__mpWho = cards; else requestAnimationFrame(tick);
    };
    tick();
  }));
  // The joiner presses Play 1v1 on the same game: matched at once; both through the VS intro to playing.
  const t0 = Date.now();
  await motionBoth(pair, 'joiner Play 1v1 → match found', async () => {
    await L(joiner.page, 'multiplayer.onlinePlay').click();
    await both(pair, (p) => waitState(p, ['intro', 'playing'], 20_000));
  }, WATCH_STAGE);
  joiner.audit.metrics.push({ kind: 'timing', label: 'Play 1v1 → match found (second player)', value: Date.now() - t0, unit: 'ms', budget: 5000, route: joiner.audit.route });
  // Intro: "Match found", You vs Opponent with both names (mirrored), and the game with its level under them. Asserted from the
  // snapshot the state log took on the first complete intro frame (the intro may be over before the test looks).
  const intros = new Map();
  await both(pair, async (p) => {
    if ((await mpState(p.page)) === 'intro') { await p.audit.layout({ scope: 'section.stage-col' }); await p.audit.shot('intro'); }
    const snap = await readIntro(p.page);
    if (!snap) {
      p.audit.violation('intro', { selector: '.om-stage .om-matchup', measured: `no complete VS intro frame sampled (screens ${stateTrail(await readStateLog(p.page))})`, expected: 'the VS intro with both cards before playing' });
      return;
    }
    if (snap.eyebrow !== 'Match found') p.audit.violation('intro', { selector: '.om-eyebrow', measured: `"${snap.eyebrow}"`, expected: '"Match found"' });
    if (snap.game !== SW.name || !/^(Easy|Medium|Hard)$/.test(snap.level || '')) p.audit.violation('intro', { selector: '.om-intro-game', measured: `"${snap.game}", level "${snap.level}"`, expected: `"${SW.name}" and the level it is played on (MP-3)` });
    // The game this player asked for has nothing to reveal: it stands there with the players, its bar full, and the page has its name (MP-21).
    const after = snap.gameAt == null ? null : snap.gameAt - snap.t;
    if (after === null || after > 300) p.audit.violation('intro', { selector: '.om-intro-game', measured: after === null ? 'the game never came in' : `the game came ${after} ms after the players`, expected: 'the game that was picked, together with the players' });
    else if (snap.bar === null || snap.bar < 0.75) p.audit.violation('intro', { selector: '.om-intro-game .sb-bar', measured: `${snap.bar === null ? 'no bar' : `${Math.round(snap.bar * 100)}% of the bar left`} when the game came in`, expected: 'the bar starts full with the game' });
    if (snap.title !== SW.name) p.audit.violation('intro', { selector: '.stage-title h1', measured: `"${snap.title}"`, expected: `"${SW.name}": the page names the game that was picked` });
    if (snap.line && snap.line !== 'Loading the game...') p.audit.violation('intro', { selector: '.om-introline', measured: `"${snap.line}"`, expected: 'no line, or "Loading the game..." once the bar has run out' });
    const other = p === host ? joiner : host;
    const want = [{ side: 'You', name: p.username }, { side: 'Opponent', name: shownName(other, 'match') }];
    const got = snap.cards.map(({ side, name }) => ({ side, name }));
    if (JSON.stringify(got) !== JSON.stringify(want)) p.audit.violation('intro', { selector: '.om-matchup', measured: JSON.stringify(got), expected: JSON.stringify(want) });
    intros.set(p, snap);
    p.audit.metrics.push({ kind: 'note', label: 'intro snapshot at', value: snap.t, unit: 'ms', route: p.audit.route });
  });
  // No masking (no age rules since 2026-10-26.2; testuser1/2 never gave an age): each stranger's card carries the
  // same permanent #id the other player sees on their own "You" card, and the same total points.
  for (const [p, other] of [[host, joiner], [joiner, host]]) {
    if (!intros.get(p) || !intros.get(other)) continue; // no intro at all is reported above
    const [mine, theirs] = await Promise.all([p, other].map((q) => q.page.evaluate(() => window.__mpWho || null)));
    expect(mine && theirs, 'both cards were read on both screens').toBeTruthy();
    if (!mine[1].id || mine[1].id !== theirs[0].id) p.audit.violation('masking', { selector: '.om-matchup .om-pc-name', measured: `the opponent card's title holds ${mine[1].id || 'no player ID'}, the opponent's own card ${theirs[0].id || 'none'}`, expected: 'the opponent\'s permanent #id (the relay masks nobody)' });
    if (!/^[\d,]+ pts$/.test(mine[1].points || '') || mine[1].points !== theirs[0].points) p.audit.violation('intro', { selector: '.om-matchup .om-pc-tag', measured: `the opponent card says "${mine[1].points}", the opponent's own card "${theirs[0].points}"`, expected: 'the opponent\'s total points ("740 pts"), the same on both screens' });
  }
  await both(pair, (p) => waitState(p, 'playing', 30_000));
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible();
    expect(new URL(p.page.url()).pathname, 'played on Play online').toBe('/online');
    await expect(L(p.page, 'multiplayer.stageGameName')).toHaveText(SW.name);
    const other = p === host ? joiner : host;
    expect(await innerText(L(p.page, 'multiplayer.playbarChip').locator('.om-chip-name'))).toBe(shownName(other, 'match'));
    await expect(L(p.page, 'multiplayer.exitGameLink')).toBeVisible();
  });
  // Both rounds are the same round (one deal per room).
  const [hr, jr] = [host.cap.frames('roundData', { dir: 'in' }), joiner.cap.frames('roundData', { dir: 'in' })];
  if (!hr.length || JSON.stringify(hr[hr.length - 1].gameData) !== JSON.stringify(jr[jr.length - 1]?.gameData)) host.audit.violation('round', { selector: 'roundData', measured: `${hr.length} / ${jr.length} roundData frames, same rows: ${hr.length && jr.length ? JSON.stringify(hr[hr.length - 1].gameData) === JSON.stringify(jr[jr.length - 1].gameData) : false}`, expected: 'one round, the same rows for both players' });
  await layoutBoth(pair);
  await shotBoth(pair, 'playing');

  // Screens passed through: the host showed searching, both the intro and playing.
  const [ht, jt] = [await readStateLog(host.page), await readStateLog(joiner.page)];
  const order = (rows, list) => { let i = 0; for (const r of rows) if (r.state === list[i]) i++; return i === list.length; };
  if (!order(ht, ['searching', 'intro', 'playing'])) host.audit.violation('match-flow', { selector: '.om-stage', measured: stateTrail(ht), expected: 'searching > intro > playing' });
  if (!order(jt, ['intro', 'playing'])) joiner.audit.violation('match-flow', { selector: '.om-stage', measured: stateTrail(jt), expected: '(searching >) intro > playing' });
  for (const [p, t] of [[host, ht], [joiner, jt]]) p.audit.metrics.push({ kind: 'note', label: 'screens', value: stateTrail(t), unit: '', route: p.audit.route });

  // Leave the match: Close game on the host asks, then ends it for the joiner too (MP-RES-01 owns that screen).
  await leaveBy(host, 'multiplayer.exitGameLink', 'Leave the match?');
  await waitState(host, 'idle');
  await waitState(joiner, 'ended');
  await L(joiner.page, 'multiplayer.endedExit').click();
  await waitState(joiner, 'idle');
  await both(pair, (p) => expect(L(p.page, 'multiplayer.onlineGameName'), 'the choices show what was played').toHaveText(SW.name));

  // Second sub-step: the host searches alone and cancels: nothing is asked, the searching screen fades out, the choices are
  // back, nothing snaps.
  await L(host.page, 'multiplayer.onlinePlay').click();
  await waitState(host, 'searching');
  await host.page.waitForTimeout(500);
  const frames = await recordFrames(host.page, '.stage-inner .om-stage--compact', async () => {
    await motion(host, 'Cancel the search', async () => {
      await L(host.page, 'multiplayer.searchingCancel').click();
      await expect(L(host.page, 'multiplayer.onlinePlay')).toBeVisible({ timeout: 10_000 });
    }, WATCH_STAGE);
  }, { tail: 400 });
  const fade = fadeSummary(frames);
  if (fade.intermediate < 1 && !fade.blind) host.audit.violation('snap', { selector: '.om-stage--compact', measured: `no part-way frame among ${fade.frames} sampled while the searching screen left`, expected: 'an animated exit' });
  await waitState(host, 'idle');
  await expect(L(host.page, 'multiplayer.question')).toHaveCount(0);
  expect(await innerText(L(host.page, 'multiplayer.onlinePlay'))).toBe('Play 1v1');
  await expect(L(host.page, 'multiplayer.onlinePlay')).toBeEnabled();
  await expect(L(host.page, 'multiplayer.roomCard')).toBeVisible();
  expect(await waitState(joiner, 'idle')).toBe('idle');
  await layoutBoth(pair);
  await shotBoth(pair, 'after-cancel');
  await finishBoth(pair);
});
