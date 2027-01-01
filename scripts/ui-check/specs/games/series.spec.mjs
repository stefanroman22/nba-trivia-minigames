// Games suite: a series played alone. From the end of a game: Play series, three games in a row on the random page, and
// the standings (src/utils/soloSeries.ts, src/components/SoloSeriesBoard.tsx). Every game is played by its own adapter.
import { test, expect } from '../../lib/fixtures.mjs';
import { CORE } from '../../lib/viewports.mjs';
import { L } from '../../lib/pagemap.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { titleRow } from '../../games/helpers.mjs';
import { GAMES_LOCAL_LOAD, newCtx, planFor, playTurns, realUserAgent, startGame, waitOver } from '../../lib/game-driver.mjs';

test.use({ userAgent: realUserAgent });

const GAMES = 3;
/** The draw of the series, so every run plays the same three games: the 2nd of nine, of the eight left, the 4th of the seven left. */
const DRAW = [1.5 / 9, 1.5 / 8, 3.5 / 7];

/** `Series: 180/200 after 2 of 3 games` → [180, 200, 2, 3]. */
const standing = async (page) => (/Series: (\d+)\/(\d+) after (\d+) of (\d+) games/.exec(await page.locator('.scorepanel-note').innerText()) || []).slice(1).map(Number);

test('[GM-SERIES-01] a series played alone: three different games, the points add up, the standings, Close game', async ({ page, audit, cap, fiber, vp }) => {
  test.skip(!CORE.includes(vp.id), 'core viewports only: the games themselves are measured at every size');
  test.setTimeout(300_000);
  const play = async (adapter) => {
    const ctx = newCtx({ cap, fiber, vp, audit }, 'perfect');
    const { turns, over } = await playTurns(page, adapter, ctx, { plan: planFor(adapter, 'perfect') });
    expect(over || (await waitOver(page, adapter)), `${adapter.id} ends after ${turns.length} answers`).toBe(true);
  };

  const first = adapterFor('series-winner');
  await audit.goto(first.path, { waitFor: '.stage-col .idle' });
  await startGame(page);
  await play(first);

  await test.step('Play series asks how many games and which level', async () => {
    await page.getByRole('button', { name: 'Play series', exact: true }).click();
    await expect(L(page, 'guest.modalTitle')).toHaveText('Play series');
    await page.getByRole('radio', { name: `${GAMES} games`, exact: true }).click();
    await page.getByRole('radio', { name: 'Easy', exact: true }).click();
    await page.waitForTimeout(400); // both thumbs slid
    await audit.layout({ scope: '.modal-panel' });
    await audit.shot('ask');
    await page.evaluate((draw) => { const real = Math.random; Math.random = () => (draw.length ? draw.shift() : real()); }, [...DRAW]);
    await page.getByRole('button', { name: 'Start series', exact: true }).click();
    await expect(page).toHaveURL(/\/random-game$/, { timeout: 15_000 });
  });

  const played = [];
  let total = 0;
  for (let n = 1; n <= GAMES; n++) {
    await test.step(`game ${n} of ${GAMES}`, async () => {
      await expect(page.getByText(`GAME ${n} OF ${GAMES}`, { exact: true })).toBeVisible({ timeout: 30_000 });
      await page.locator('.playing-wrap').waitFor({ timeout: 30_000 });
      await expect(page.locator('.scorepanel-actions')).toHaveCount(0); // the game before is gone
      await page.waitForTimeout(1200);
      expect(await page.evaluate(titleRow, { series: true, wide: vp.width >= 700 }), 'the row over the stage: name, GAME n OF 3 in the middle, How to play').toEqual([]);
      const name = (await page.locator('.stage-title h1').innerText()).trim();
      const game = playableGames().find((g) => g.name.toLowerCase() === name.toLowerCase());
      expect(game, `"${name}" is a game of the catalogue`).toBeTruthy();
      expect(played, 'no game comes twice').not.toContain(game.id);
      played.push(game.id);
      await play(adapterFor(game.id));
      await expect(page.locator('.scorepanel-note')).toContainText(`after ${n} of ${GAMES} games`, { timeout: 15_000 });
      const [sum, max] = await standing(page);
      expect(max, 'each game counts for 100').toBe(100 * n);
      expect(sum - total, `${game.id}: every answer right is worth more than nothing and at most 100`).toBeGreaterThan(0);
      expect(sum - total).toBeLessThanOrEqual(100);
      total = sum;
      await expect(page.getByRole('button', { name: 'Play again', exact: true })).toHaveCount(0);
      await audit.shot(`end-${n}`);
      await page.getByRole('button', { name: n < GAMES ? 'Next game' : 'See results', exact: true }).click();
    });
  }

  await test.step('the standings', async () => {
    await expect(page.getByRole('heading', { name: 'Series finished' })).toBeVisible({ timeout: 15_000 });
    const rows = page.getByRole('list', { name: 'Games of this series' }).getByRole('listitem');
    await expect(rows).toHaveCount(GAMES);
    const points = (await rows.locator('.sb-res').allInnerTexts()).map(Number);
    expect(points.reduce((a, b) => a + b, 0), 'the games add up to the total').toBe(total);
    await expect(page.locator('.sb-total .sb-pts')).toHaveText(String(total), { timeout: 5000 });
    await expect(page.locator('.sb-who')).toHaveText('Your first result to beat');
    await page.waitForTimeout(700);
    await audit.layout({ scope: '.stage-shell' });
    await audit.shot('standings');
    await page.getByRole('button', { name: 'Close game', exact: true }).click();
    await expect(page.locator('.stage-col .idle')).toBeVisible({ timeout: 10_000 });
  });
  await audit.console({ allow: GAMES_LOCAL_LOAD });
  await audit.done();
});
