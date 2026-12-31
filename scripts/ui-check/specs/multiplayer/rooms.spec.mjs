// Multiplayer: private rooms. A room's lobby and its games are on Play online (MP-4, MP-21); a game's page has the two ways into
// one (FriendPlay.tsx: Generate code, Enter code) and takes the player there. Both players (mp.pair(): testuser1 host, testuser2
// joiner) are asserted and shot at every step; helpers in lib/mp.mjs, locators in pagemap/multiplayer.json. Every test starts both
// players idle (openPair) and afterEach leaves whatever room is left (releasePair). One worker, tests in file order (the mp
// projects run with fullyParallel off). The room as a whole on Play online, a series in it included: MP-ROOM-07 (online.spec.mjs).
import { test, expect, L } from '../../lib/fixtures.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import {
  NOTICE, WATCH_STAGE, both, createRoom, finishBoth, joinRoom, layoutBoth, leaveBy, lobbyCode, motion, motionBoth, mpState, onlineWith, openPair,
  recordTexts, releasePair, roomWithBoth, shotBoth, startRoom, waitNotice, waitState,
} from '../../lib/mp.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const SW = gameById('series-winner');
const innerText = (loc) => loc.first().innerText({ timeout: 3000 }).then((t) => t.replace(/\s+/g, ' ').trim(), () => null);
const pathOf = (p) => new URL(p.page.url()).pathname;

/** One SwapText label: the swap happened inside the same element (UI-21), never by replacing the control. */
function swapOk(p, what, rec, want) {
  const seen = want.every((t) => rec.texts.includes(t));
  if (rec.remounts) p.audit.violation('swap', { selector: what, measured: `label replaced by a new element ${rec.remounts}× (${rec.texts.join(' → ')})`, expected: 'the label swaps inside the same control (SwapText, UI-21)' });
  return seen;
}

/** The lobby's players as shown: name, HOST, and the dot. */
const members = (p) => p.page.evaluate(() => [...document.querySelectorAll('.on-lobby .fp-seat:not(.is-empty)')].map((s) => ({
  name: (s.querySelector('.fp-seat-name')?.textContent || '').trim(), host: !!s.querySelector('.fp-host-chip'), dot: s.querySelector('.fp-dot')?.getAttribute('aria-label') || null,
})));

/** What the browser is asked to copy (window.__uicCopied), without a phone's share sheet. */
const watchCopies = (p) => p.page.evaluate(() => {
  delete Navigator.prototype.share;
  window.__uicCopied = '';
  navigator.clipboard.writeText = async (t) => { window.__uicCopied = String(t); };
  document.addEventListener('copy', () => { window.__uicCopied = String(document.getSelection()); }, true);
});
const copied = (p) => p.page.evaluate(() => window.__uicCopied.trim());

test('[MP-ROOM-01] a room from a game\'s own page: Play with a friend, Generate code ("Creating…") opens it on Play online, planned on that game; the code is copied ("Code copied"); a friend enters it on the game\'s page and is taken there too', async ({ mp }) => {
  test.setTimeout(240_000);
  const pair = await openPair(mp, SW.path);
  const { host, joiner } = pair;
  await both(pair, (p) => expect(L(p.page, 'multiplayer.playOnline'), 'the other way in: Play online').toBeVisible());
  await shotBoth(pair, 'idle');

  // Play with a friend: the card swaps to the friend menu and glides.
  await motion(host, 'Play with a friend', async () => {
    await L(host.page, 'multiplayer.friendBtn').click();
    await expect(L(host.page, 'multiplayer.generateBtn')).toBeVisible();
  });
  await expect(L(host.page, 'multiplayer.enterCodeBtn')).toBeVisible();
  await expect(L(host.page, 'multiplayer.back')).toBeVisible();
  await host.audit.layout({ scope: 'aside.game-aside' });
  await shotBoth(pair, 'friend-menu');

  // Generate code: "Generate code" → "Creating…" in the same button, then Play online with the room.
  const gen = await recordTexts(host.page, 'aside.game-aside .fp-actions--row:not(.fp-actions--single) button.btn-primary', async () => {
    await L(host.page, 'multiplayer.generateBtn').click();
    await waitState(host, 'lobby');
  });
  if (!swapOk(host, 'Generate code button', gen, ['Generate code'])) host.audit.violation('swap', { selector: '.fp-actions--row button', measured: gen.texts.join(' → '), expected: 'Generate code first' });
  host.audit.metrics.push({ kind: 'note', label: 'Generate code label sequence (Creating… only when the relay takes longer than a frame)', value: gen.texts.join(' → '), unit: '', route: host.audit.route });
  expect(pathOf(host), 'the room is on Play online').toBe('/online');
  await expect(L(host.page, 'multiplayer.stageGameName')).toHaveText('Your room');
  const code = await lobbyCode(host);
  expect(code).toMatch(/^\d{6}$/);
  // Alone in it: your own seat, one open one, and only the link and the code to get a friend in.
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(1);
  await expect(L(host.page, 'multiplayer.emptySeats')).toHaveCount(1);
  expect(await members(host)).toEqual([{ name: `${host.username} (you)`, host: true, dot: 'Online' }]);
  await expect(L(host.page, 'multiplayer.sendLink')).toBeVisible();
  await expect(L(host.page, 'multiplayer.roomStart'), 'nobody to play with yet').toHaveCount(0);
  await expect(L(host.page, 'multiplayer.roomPlan')).toHaveCount(0);
  await expect(L(host.page, 'multiplayer.closeRoom')).toBeVisible();
  await layoutBoth(pair);
  await shotBoth(pair, 'lobby');

  // Copy the code: the button's label swaps to "Code copied" and back.
  await watchCopies(host);
  const copy = L(host.page, 'multiplayer.copyCode');
  await motion(host, 'Copy code', async () => {
    await copy.click();
    await expect(copy).toHaveAttribute('aria-label', 'Code copied');
  }, ['.stage-shell', '.on-lobby', '.on-lobby .on-code-copy']);
  await shotBoth(pair, 'copied');
  await expect(copy).toHaveAttribute('aria-label', `Copy the room code ${code}`, { timeout: 4000 });
  const got = await copied(host);
  if (got !== code) host.audit.violation('copy', { selector: '.on-code-copy', measured: `copied "${got}"`, expected: `the room code ${code}` });

  // The friend types it on the game's page: Join room is off until six digits, then takes them to the same room.
  await L(joiner.page, 'multiplayer.friendBtn').click();
  await motion(joiner, 'Enter code', async () => {
    await L(joiner.page, 'multiplayer.enterCodeBtn').click();
    await expect(L(joiner.page, 'multiplayer.codeInput')).toBeVisible();
  });
  await expect(L(joiner.page, 'multiplayer.joinBtn')).toBeDisabled();
  await L(joiner.page, 'multiplayer.codeInput').fill(code.slice(0, 5));
  await expect(L(joiner.page, 'multiplayer.joinBtn')).toBeDisabled();
  await joiner.audit.layout({ scope: 'aside.game-aside' });
  await joiner.audit.shot('code-entry');
  await L(joiner.page, 'multiplayer.codeInput').fill(code);
  const join = await recordTexts(joiner.page, 'aside.game-aside .fp-actions--single button', async () => {
    await L(joiner.page, 'multiplayer.joinBtn').click();
    await waitState(joiner, 'lobby');
  });
  swapOk(joiner, 'Join room button', join, ['Join room']);
  joiner.audit.metrics.push({ kind: 'note', label: 'Join room label sequence', value: join.texts.join(' → '), unit: '', route: joiner.audit.route });
  expect(pathOf(joiner)).toBe('/online');
  await expect(L(joiner.page, 'multiplayer.stageGameName')).toHaveText("Your friend's room");
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.seats')).toHaveCount(2);
    await expect(L(p.page, 'multiplayer.emptySeats')).toHaveCount(0);
    await expect(L(p.page, 'multiplayer.roomPlan'), 'planned on the game the room was made on').toHaveText(new RegExp(`^${SW.name}`));
  });
  await expect(L(host.page, 'multiplayer.addFriend'), 'a room has up to four seats').toBeVisible();
  expect(await lobbyCode(host), 'the code stays readable for the next friend').toBe(code);
  await expect(L(host.page, 'multiplayer.roomStart')).toBeEnabled();
  // The friend waits: no start, and leaving is not closing.
  await expect(L(joiner.page, 'multiplayer.roomStart')).toHaveCount(0);
  await expect(L(joiner.page, 'multiplayer.closeRoom')).toHaveCount(0);
  await expect(L(joiner.page, 'multiplayer.leaveRoom')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.lobbyStatus')).toContainText('Waiting for the host to start');
  await layoutBoth(pair);
  await shotBoth(pair, 'lobby-both');
  await finishBoth(pair);
});

test('[MP-ROOM-02] joining on Play online: a wrong code shows an inline error without a jump; the right code joins by itself; both lists show both players with HOST and Online; the joiner waits for the host', async ({ mp }) => {
  test.setTimeout(240_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  const code = await createRoom(host);

  // Join room: the two ways in give way to the code entry; Join stays disabled until six digits.
  await motion(joiner, 'Join room', async () => {
    await L(joiner.page, 'multiplayer.roomJoin').click();
    await expect(L(joiner.page, 'multiplayer.codeInput')).toBeVisible();
  });
  await expect(L(joiner.page, 'multiplayer.codeInput'), 'ready to type').toBeFocused();
  await expect(L(joiner.page, 'multiplayer.joinBtn')).toBeDisabled();
  await joiner.page.keyboard.type(code.slice(0, 3));
  await expect(L(joiner.page, 'multiplayer.joinBtn')).toBeDisabled();
  await layoutBoth(pair);
  await shotBoth(pair, 'code-entry');

  // A wrong code (another six digits): inline error under the boxes, the boxes marked, nothing jumps.
  const wrong = String((Number(code) + 1) % 900000 + 100000);
  await motion(joiner, 'wrong code → inline error', async () => {
    await L(joiner.page, 'multiplayer.codeInput').fill(wrong);
    await expect(L(joiner.page, 'multiplayer.joinError')).toBeVisible({ timeout: 8000 });
  }, ['.stage-shell', '.on-room', '.on-room .fp-codein']);
  expect(await innerText(L(joiner.page, 'multiplayer.joinError'))).toBe('No room found for that code.');
  await expect(L(joiner.page, 'multiplayer.codeBox')).toHaveClass(/\bis-error\b/);
  await expect(L(joiner.page, 'multiplayer.codeInput'), 'what was typed is kept').toHaveValue(wrong);
  expect(await mpState(joiner.page)).toBe('idle');
  // The host's lobby is untouched by a failed join: still one seat taken, one waiting.
  expect(await mpState(host.page)).toBe('lobby');
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(1);
  await expect(L(host.page, 'multiplayer.emptySeats')).toHaveCount(1);
  await layoutBoth(pair);
  await shotBoth(pair, 'wrong-code');
  // Editing the code clears the error.
  await L(joiner.page, 'multiplayer.codeInput').fill('');
  await expect(L(joiner.page, 'multiplayer.joinError')).toHaveCount(0, { timeout: 3000 });
  await expect(L(joiner.page, 'multiplayer.codeBox')).not.toHaveClass(/\bis-error\b/);

  // The right code: its last digit joins, then the lobby on both sides.
  const joinRec = await recordTexts(joiner.page, '.on-room .on-room-in:has(input.fp-codein-input) button.btn-secondary', async () => {
    await motionBoth(pair, 'the last digit → both lobbies', async () => {
      await L(joiner.page, 'multiplayer.codeInput').fill(code);
      await waitState(joiner, 'lobby');
      await expect(L(host.page, 'multiplayer.seats')).toHaveCount(2);
    });
  });
  swapOk(joiner, 'Join button', joinRec, ['Join']);
  joiner.audit.metrics.push({ kind: 'note', label: 'Join label sequence', value: joinRec.texts.join(' → '), unit: '', route: joiner.audit.route });

  // Both member lists: both names, "(you)" on one's own row, HOST on the host's, both Online.
  await both(pair, async (p) => {
    const rows = await members(p);
    const want = [
      { name: `${host.username}${p === host ? ' (you)' : ''}`, host: true, dot: 'Online' },
      { name: `${joiner.username}${p === joiner ? ' (you)' : ''}`, host: false, dot: 'Online' },
    ];
    if (JSON.stringify(rows) !== JSON.stringify(want)) p.audit.violation('members', { selector: '.fp-seats', measured: JSON.stringify(rows), expected: JSON.stringify(want) });
    await expect(L(p.page, 'multiplayer.roomPlan')).toHaveText('Random game');
    await expect(L(p.page, 'multiplayer.roomCard'), 'the way in is gone once in a room').toHaveCount(0);
  });
  await expect(L(joiner.page, 'multiplayer.lobbyStatus')).toHaveText('Waiting for the host to start');
  await expect(L(joiner.page, 'multiplayer.roomStart')).toHaveCount(0);
  await expect(L(joiner.page, 'multiplayer.leaveRoom')).toBeVisible();
  await expect(L(host.page, 'multiplayer.lobbyStatus')).toHaveCount(0);
  await expect(L(host.page, 'multiplayer.roomStart')).toBeVisible();
  await expect(L(host.page, 'multiplayer.roomStart')).not.toHaveAttribute('aria-disabled', 'true');
  expect(await lobbyCode(host)).toBe(code);
  await layoutBoth(pair);
  await shotBoth(pair, 'lobby');
  await finishBoth(pair);
});

test('[MP-ROOM-03] game picker: the host changes the game, both see the new game (its name glides in); start takes both to playing; Leave room asks first; Leave room and Close room return the players with the right message at the top', async ({ mp }) => {
  test.setTimeout(300_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  const target = gameById('name-logo');
  await roomWithBoth(pair, SW);

  // Change → Pick a game → the picker: Random game and every online game, none of them closed for two players.
  await L(host.page, 'multiplayer.roomChange').click();
  await expect(L(host.page, 'multiplayer.onlineGameName')).toHaveText(SW.name);
  await L(host.page, 'multiplayer.onlineGame').click();
  await expect(L(host.page, 'multiplayer.pickerGrid')).toBeVisible();
  await host.page.waitForTimeout(400);
  const items = await host.page.evaluate(() => [...document.querySelectorAll('.modal-panel .gp-grid button.gp-item')].map((b) => ({ name: b.querySelector('.gp-name')?.textContent.trim(), disabled: b.disabled })));
  if (items[0]?.name !== 'Random game' || items.some((i) => i.disabled)) host.audit.violation('picker', { selector: '.gp-item', measured: JSON.stringify(items), expected: 'Random game first, and nothing closed for two players' });
  if (items.some((i) => /who would win|coming soon/i.test(i.name))) host.audit.violation('picker', { selector: '.gp-grid', measured: items.map((i) => i.name).join(', '), expected: 'only games with an online mode (no Who Would Win, no coming-soon)' });
  await host.audit.layout({ scope: '.modal-panel' });
  await shotBoth(pair, 'picker');

  // Pick: the modal closes and the friend's lobby follows in place, without waiting for Done.
  const nameRec = await recordTexts(joiner.page, '.on-lobby .on-plan strong', async () => {
    await motionBoth(pair, `pick ${target.name}`, async () => {
      await L(host.page, 'multiplayer.pickerItems').filter({ has: host.page.locator('.gp-name', { hasText: target.name }) }).click();
      await expect(L(host.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 5000 });
      await expect(L(host.page, 'multiplayer.onlineGameName')).toHaveText(target.name);
      await expect(L(joiner.page, 'multiplayer.roomPlan')).toHaveText(target.name, { timeout: 8000 });
    }, [...WATCH_STAGE, '.on-lobby']);
  });
  if (!swapOk(joiner, 'the planned game', nameRec, [target.name])) joiner.audit.violation('swap', { selector: '.on-plan strong', measured: nameRec.texts.join(' → '), expected: `${SW.name} → ${target.name}` });
  await L(host.page, 'multiplayer.roomDone').click();
  await expect(L(host.page, 'multiplayer.roomPlan')).toHaveText(target.name);
  await layoutBoth(pair);
  await shotBoth(pair, 'new-game');

  // Start: both through the VS intro to the playing screen, on Play online under the game's name.
  await motionBoth(pair, 'Start → intro → playing', async () => { await startRoom(pair); }, WATCH_STAGE);
  await both(pair, async (p) => {
    expect(pathOf(p)).toBe('/online');
    await expect(L(p.page, 'multiplayer.stageGameName')).toHaveText(target.name, { timeout: 10_000 });
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible();
  });
  await expect(L(host.page, 'multiplayer.stopMatch')).toBeVisible();
  await expect(L(joiner.page, 'multiplayer.leaveRoomLink')).toBeVisible();
  await layoutBoth(pair);
  await shotBoth(pair, 'playing');

  // Leave room (the joiner, mid-match) asks first; then the joiner is out, and a room of one cannot go on: the host is back in
  // the lobby with "<joiner> left, so the match ended."
  await motionBoth(pair, 'joiner Leave room, after the question', async () => {
    await leaveBy(joiner, 'multiplayer.leaveRoomLink', 'Leave the match?');
    await waitState(joiner, 'idle');
    await waitState(host, 'lobby');
  }, WATCH_STAGE);
  const hostMsg = await waitNotice(host, /left, so the match ended/);
  if (hostMsg !== `${joiner.username} left, so the match ended.`) host.audit.violation('notice', { selector: NOTICE, measured: `"${hostMsg}"`, expected: `"${joiner.username} left, so the match ended."` });
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(1);
  await shotBoth(pair, 'after-leave');

  // The joiner joins again; the host closes the room from its lobby, where nothing is asked: both out, the joiner told.
  const code = await lobbyCode(host);
  await joinRoom(joiner, code);
  await motionBoth(pair, 'host Close room', async () => {
    await L(host.page, 'multiplayer.closeRoom').click();
    await both(pair, (p) => waitState(p, 'idle'));
  }, WATCH_STAGE);
  const joinerMsg = await waitNotice(joiner, /closed the room/);
  if (joinerMsg !== 'The host closed the room.') joiner.audit.violation('notice', { selector: NOTICE, measured: `"${joinerMsg}"`, expected: '"The host closed the room."' });
  await both(pair, async (p) => {
    await expect(L(p.page, 'multiplayer.om')).toHaveCount(0);
    await expect(L(p.page, 'multiplayer.question')).toHaveCount(0);
    expect((await L(p.page, 'multiplayer.onlinePlay').innerText()).trim()).toBe('Play 1v1');
    await expect(L(p.page, 'multiplayer.onlinePlay')).toBeEnabled();
    await expect(L(p.page, 'multiplayer.roomCreate')).toBeEnabled();
  });
  await layoutBoth(pair);
  await shotBoth(pair, 'closed');
  await finishBoth(pair);
});

test('[MP-ROOM-06] invite link: the host sends it, the friend who opens it is seated with no code to type; the address ends clean; a link to a closed room says so, on Play online and on a game\'s page', async ({ mp }) => {
  test.setTimeout(180_000);
  const pair = await openPair(mp, onlineWith(SW));
  const { host, joiner } = pair;
  const code = await createRoom(host);
  await watchCopies(host);
  const send = L(host.page, 'multiplayer.sendLink');
  await send.click();
  await expect(host.page.locator('.on-lobby .on-go > button.is-copied')).toHaveText(/Link copied/, { useInnerText: true });
  const link = await copied(host);
  expect(link).toBe(`${new URL(host.page.url()).origin}/online?room=${code}`);
  await shotBoth(pair, 'link-copied');

  const open = (path) => joiner.audit.goto(path, { waitFor: '.stage-col' });
  await open(link.replace(new URL(link).origin, ''));
  await waitState(joiner, 'lobby');
  await both(pair, (p) => expect(L(p.page, 'multiplayer.seats')).toHaveCount(2));
  expect(joiner.page.url(), 'the code leaves the address').not.toContain('room=');
  expect((await members(joiner)).map((m) => m.name), 'both names, the host first').toEqual([host.username, `${joiner.username} (you)`]);
  await expect(L(joiner.page, 'multiplayer.leaveRoom')).toBeVisible();
  // Two of four seats taken: the same link again for one more.
  await host.page.evaluate(() => { window.__uicCopied = ''; });
  await L(host.page, 'multiplayer.addFriend').click();
  await expect(L(host.page, 'multiplayer.addFriend')).toHaveText(/Link copied/, { useInnerText: true });
  expect(await copied(host)).toBe(link);
  expect(await lobbyCode(host)).toBe(code);
  await layoutBoth(pair);
  await shotBoth(pair, 'joined-by-link');

  await L(joiner.page, 'multiplayer.leaveRoom').click();
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(1);
  await L(host.page, 'multiplayer.closeRoom').click();
  await both(pair, (p) => waitState(p, 'idle'));
  for (const [path, name] of [[`/online?room=${code}`, 'closed-room'], [`${SW.path}?room=${code}`, 'closed-room-game']]) {
    await open(path);
    await expect(L(joiner.page, 'multiplayer.joinError'), path).toHaveText('No room found for that code.', { timeout: 10_000 });
    await expect(L(joiner.page, 'multiplayer.codeInput'), path).toHaveValue(code);
    await expect(L(joiner.page, 'multiplayer.seats'), `${path}: not seated anywhere`).toHaveCount(0);
    await joiner.audit.layout({ scope: path.startsWith('/online') ? 'section.stage-col' : 'aside.game-aside' });
    await joiner.audit.shot(name);
  }
  await finishBoth(pair);
});
