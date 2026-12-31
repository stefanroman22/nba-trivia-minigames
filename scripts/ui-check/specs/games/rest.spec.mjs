// Games suite: where the page rests once a game has started (GAME_DESIGN_CONSTRAINTS Rule 4.9 "One place to rest").
import { test, expect } from '../../lib/fixtures.mjs';
import { adapterFor } from '../../games/index.mjs';
import { newCtx, playTurns, realUserAgent, startGame, waitOver } from '../../lib/game-driver.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { restProblem } from '../../lib/rest.mjs';

test.use({ persona: 'guest', userAgent: realUserAgent });
const SIZES = ['desktop-1366', 'phone-390', 'phone-360', 'sideways-844'];

test('[GM-REST-01] @sizes Play, from the top of the page and from further down, and a result: the page rests at its top when the card fits, else with the card\'s top just under the header', async ({ page, audit, cap, fiber, vp }) => {
  test.skip(!SIZES.includes(vp.id), 'one computer, two phones and a phone held sideways');
  test.setTimeout(300_000);
  await page.addInitScript(() => document.addEventListener('pointerdown', (e) => { if (e.target.closest?.('.idle')) window.__pressedAt = scrollY; }, true));
  const rests = async (what, opts) => {
    const bad = await restProblem(page, opts);
    if (bad) audit.violation('rest', { selector: 'html', measured: `${what}: ${bad.measured}`, expected: bad.expected });
  };
  for (const g of playableGames()) {
    for (const from of [0, 150]) {
      if (from && g.id === 'wordle') continue; // once a day
      await test.step(`${g.id} from ${from}`, async () => {
        await audit.goto(adapterFor(g.id).path, { waitFor: '.stage-col .idle' });
        await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), from);
        await startGame(page);
        await expect(page.locator('.playing-wrap .gf').first()).toBeVisible({ timeout: 15_000 });
        const pressedAt = await page.evaluate(() => window.__pressedAt);
        if (from) expect(pressedAt, `${g.id}: Play was pressed with the page further down`).toBeGreaterThan(20);
        await rests(`${g.id}, Play pressed at ${pressedAt}px`, { min: 800 });
      });
    }
  }
  await test.step('a result', async () => {
    const adapter = adapterFor('name-logo');
    await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
    await startGame(page);
    await playTurns(page, adapter, newCtx({ cap, fiber, vp, audit: null }, 'wrong'), { plan: () => false });
    expect(await waitOver(page, adapter)).toBe(true);
    await rests('name-logo, its result', { result: true });
  });
  await audit.done();
});
