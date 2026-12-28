// Games suite: what a game does in the seconds after an answer. Logged out: nothing is saved for an account.
import { test, expect } from '../../lib/fixtures.mjs';
import { adapterFor } from '../../games/index.mjs';
import { newCtx, playTurns, realUserAgent, startGame, watchLogSession } from '../../lib/game-driver.mjs';
import { leaveList, LIST } from '../../games/helpers.mjs';
import { colourRead, colourStart, liveOnes, messageRead, messageStart, offCentre, overlap, tooEarly, turnRead } from '../../lib/moments.mjs';
import { inPage } from '../../lib/detect.mjs';

test.use({ persona: 'guest', userAgent: realUserAgent });
const WIDTHS = ['phone-390', 'desktop-1366'];
const FIELD = '.playing-wrap .gf-inputrow input', SUBMIT = '.playing-wrap .gf-inputrow-actions .btn-primary';

test.describe(() => {
  test.skip(({ vpId }) => !WIDTHS.includes(vpId), 'one phone and one computer size: what happens does not depend on the size');

  test('[GM-REVEAL-01] while the answer shows, the field and the submit button take nothing; the next round they do again', async ({ page, audit, cap, fiber, vp }) => {
    test.setTimeout(120_000);
    for (const id of ['guess-mvps', 'name-logo']) {
      await test.step(id, async () => {
        const adapter = adapterFor(id);
        await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
        await startGame(page);
        const ctx = newCtx({ cap, fiber, vp, audit: null }, 'partial');
        for (const right of [false, true]) {
          await playTurns(page, adapter, ctx, { plan: () => right, stopAfter: 1, onFirstFeedback: async () => {
            await page.waitForTimeout(250);
            const live = await page.evaluate(liveOnes, [FIELD, SUBMIT]);
            // The button is also off when the field is empty, so a letter is typed as a person would.
            if (live.length) {
              if (live.includes(FIELD)) await page.locator(FIELD).first().pressSequentially('a', { timeout: 1000 }).catch(() => {});
              const after = [...new Set([...live, ...await page.evaluate(liveOnes, [FIELD, SUBMIT])])];
              const what = [after.includes(FIELD) && 'the field takes input', after.includes(SUBMIT) && 'the submit button can be tapped'].filter(Boolean).join(' and ');
              audit.violation('live-during-reveal', { selector: after[0], measured: `after a ${right ? 'right' : 'wrong'} answer, with the answer on the screen, ${what}`, expected: 'both off until the next round' });
            }
            await audit.shot(`${id}-reveal-${right ? 'right' : 'wrong'}`);
          } });
          expect(ctx.state.firstMessage, `${id}: the answer is shown after a ${right ? 'right' : 'wrong'} answer`).toBe(true);
          await expect.poll(() => page.evaluate(liveOnes, [FIELD]), { message: `${id}: the field is on again in the next round`, timeout: 5000 }).toEqual([FIELD]);
        }
      });
    }
    await audit.done();
  });

  test('[GM-LIST-01] a wrong answer: the suggestion list does not lie on the message and is gone in the next round', async ({ page, audit, cap, fiber, vp }) => {
    test.setTimeout(300_000);
    leaveList(page);
    for (const id of ['tictactoe', 'name-logo', 'guess-mvps', 'starting-five', 'fan-favorites', 'career-path', 'who-are-ya', 'contexto']) {
      await test.step(id, async () => {
        const adapter = adapterFor(id);
        await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
        await startGame(page);
        let hit = null;
        await playTurns(page, adapter, newCtx({ cap, fiber, vp, audit: null }, 'wrong'), { plan: () => false, stopAfter: 1, onFirstFeedback: async () => {
          await page.waitForTimeout(300);
          hit = await page.evaluate(overlap, { part: '.feedback-slot > *', other: LIST });
          await audit.shot(`${id}-wrong`);
        } });
        expect(hit, `${id}: a message after a wrong answer`).not.toBeNull();
        if (hit > 0.05) audit.violation('message-covered', { selector: LIST, measured: `${id}: the list lies on ${Math.round(hit * 100)}% of the message after a wrong answer`, expected: 'the message is free' });
        await page.waitForTimeout(400);
        if (await page.locator(LIST).filter({ visible: true }).count()) {
          audit.violation('list-next-round', { selector: LIST, measured: `${id}: the list of the last guess is still open when the player can go on`, expected: 'closed on submit' });
          await audit.shot(`${id}-next`);
        }
      });
    }
    await audit.done();
  });

  test('[GM-KEYS-01] a Wordle key gets its colour after the tile of that letter has turned, and "Correct!" comes after the last tile', async ({ page, audit, cap, fiber, vp }) => {
    test.setTimeout(90_000);
    await audit.goto('/wordle', { waitFor: '.stage-col .idle' });
    await startGame(page);
    await page.waitForTimeout(600);
    const TILES = '.wordle-board .line:first-child .tile', KEYS = '.wk .wk-key';
    const word = (await page.locator(TILES).count()) === 6 ? 'PLANKS' : 'ABOUT'; // the day's word has five or six letters
    await page.keyboard.type(word, { delay: 40 });
    await page.waitForTimeout(400);
    const labels = await page.locator(KEYS).evaluateAll((ks) => ks.map((k) => k.textContent.trim()));
    await page.evaluate(inPage(colourStart, { tiles: TILES, keys: KEYS, pairs: [...word].map((name, tile) => ({ name, tile, key: labels.indexOf(name) })) }));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3000);
    const rows = await page.evaluate(colourRead);
    expect(rows.filter((r) => r.tile !== null && r.key !== null).length, `letters with a coloured tile and key: ${JSON.stringify(rows)}`).toBeGreaterThan(2);
    const turn = await page.evaluate(turnRead);
    if (turn === null || turn > 200) audit.violation('slow-action', { selector: '.wordle-board .tile', measured: turn === null ? 'the first tile never turns' : `the first tile starts to turn ${turn} ms after the count began, just before Enter`, expected: '≤ 150 ms from Enter (50 ms for the key press itself)' });
    const early = tooEarly(rows);
    if (early.length) audit.violation('key-before-tile', { selector: '.wk-key', measured: early.map((r) => `${r.name}: key at ${r.key} ms, tile at ${r.tile} ms`).join('; '), expected: 'a key is coloured once its tile has turned' });
    await audit.shot('keys');
    // Second row, the right word: the message may not say so before the tiles do.
    const adapter = adapterFor('wordle'), ctx = newCtx({ cap, fiber, vp, audit }, 'partial');
    await page.evaluate(inPage(messageStart, { tiles: '.wordle-board .line:nth-child(2) .tile', message: '.feedback-slot > *' }));
    await playTurns(page, adapter, ctx, { plan: () => true });
    await page.waitForTimeout(1500);
    const when = await page.evaluate(messageRead);
    expect(when.tile, 'the last tile of the right word turned').not.toBeNull();
    expect(when.message, 'the message of a right answer').not.toBeNull();
    if (when.message < when.tile - 50) audit.violation('message-before-tile', { selector: '.feedback-slot', measured: `"Correct!" at ${when.message} ms, the last tile at ${when.tile} ms`, expected: 'the message comes once the last tile has turned' });
    await audit.shot('correct');
    await audit.done();
  });
});

test('[GM-COUNT-01] @sizes Who Would Win: "Counting votes…" sits on the centre line of the picked card', async ({ page, audit, vp }) => {
  test.skip(!vp.look && !WIDTHS.includes(vp.id), 'the look sizes, one phone and one computer');
  test.setTimeout(60_000);
  await page.route('**/who-would-win/tally/**', async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue().catch(() => {}); });
  await audit.goto('/who-would-win', { waitFor: '.stage-col .idle' });
  await startGame(page);
  await page.locator('.playing-wrap .www-card').first().click();
  await page.locator('.www-split-state').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(400);
  const off = await page.evaluate(offCentre, { part: '.www-split-state', box: '.www-card' });
  expect(off, 'the line and its card are there').not.toBeNull();
  if (off > 2) audit.violation('off-centre', { selector: '.www-split-state', measured: `"Counting votes…" ${off}px off the centre of its card`, expected: 'within 2px, like the text above it' });
  await audit.shot('counting');
  await audit.done();
});

/** Who Would Win closed once every matchup has its vote: `when` = before "See results" is pressed, or while the result loads. */
for (const [when, title] of [['before-results', 'closed after the last vote, before See results'], ['loading', 'closed while its result loads']]) {
  test(`[GM-CLOSE-01] Who Would Win ${title}: the points are handed in, once`, async ({ page, audit, cap, fiber, vp }) => {
    test.skip(!WIDTHS.includes(vp.id), 'one phone and one computer size: what happens does not depend on the size');
    test.setTimeout(90_000);
    const adapter = adapterFor('who-would-win');
    const sent = watchLogSession(page);
    await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
    await startGame(page);
    const total = await page.evaluate(() => Number(/\d+\s*\/\s*(\d+)/.exec(document.querySelector('.playing-wrap .gf-status-left')?.textContent || '')?.[1]));
    expect(total, 'the game says how many matchups it has').toBeGreaterThan(1);
    const ctx = newCtx({ cap, fiber, vp, audit: null }, 'partial');
    await playTurns(page, adapter, ctx, { plan: () => true, stopAfter: total - 1 });
    await page.locator('.playing-wrap .www-card').first().click();
    const results = page.locator('.playing-wrap').getByRole('button', { name: 'See results', exact: true }); // by name: the button also holds its other label, hidden, for its width
    await expect(results).toBeEnabled();
    if (when === 'loading') await results.click();
    expect(sent.count(), 'nothing is sent before the result').toBe(0);
    await page.locator('.playing-wrap .exit-link', { hasText: /Close game/ }).click();
    await page.locator('.stage-col .idle').waitFor({ timeout: 8000 });
    await page.waitForTimeout(3000); // past the loader: a second hand-in would come here
    const calls = await sent.settled(1, 1000);
    if (calls.length !== 1) audit.violation('points-not-logged', { selector: 'POST /trivia/log-session/', measured: `${calls.length} request(s) after all ${total} matchups were answered and the game was closed (${when})`, expected: 'exactly one per finished game' });
    await audit.done();
  });
}
