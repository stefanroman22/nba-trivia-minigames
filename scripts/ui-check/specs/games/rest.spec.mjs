// Games suite: where the page rests once a game has started (GAME_DESIGN_CONSTRAINTS Rule 4.9 "One place to rest").
import { test, expect } from '../../lib/fixtures.mjs';
import { adapterFor } from '../../games/index.mjs';
import { realUserAgent, startGame } from '../../lib/game-driver.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { restProblem } from '../../lib/rest.mjs';

test.use({ persona: 'guest', userAgent: realUserAgent });
const SIZES = ['desktop-1366', 'phone-390', 'phone-360', 'sideways-844'];

test('[GM-REST-01] @sizes Play, from the top of the page and from further down: the page rests at its top when the card fits, else with the card\'s top just under the header', async ({ page, audit, vp }) => {
  test.skip(!SIZES.includes(vp.id), 'one computer, two phones and a phone held sideways');
  test.setTimeout(300_000);
  const games = playableGames().filter((g) => adapterFor(g.id));
  expect(games.length).toBeGreaterThan(5);
  for (const g of games) {
    for (const from of [0, 150]) {
      if (from && g.id === 'wordle') continue; // once a day
      await test.step(`${g.id} from ${from}`, async () => {
        await audit.goto(adapterFor(g.id).path, { waitFor: '.stage-col .idle' });
        await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), from);
        await startGame(page);
        await expect(page.locator('.playing-wrap .gf').first()).toBeVisible({ timeout: 15_000 });
        let still = null, last = null; // the page glides there once the board holds still
        for (let i = 0; i < 25 && !(still >= 3); i++) { await page.waitForTimeout(200); const y = await page.evaluate(() => scrollY); still = i > 5 && y === last ? still + 1 : 0; last = y; }
        const bad = await restProblem(page);
        if (bad) audit.violation('rest', { selector: 'html', measured: `${g.id}, Play pressed ${from ? 'further down' : 'at the top'}: ${bad.measured}`, expected: bad.expected });
      });
    }
  }
  await audit.done();
});
