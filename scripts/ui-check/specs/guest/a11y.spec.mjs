// Guest accessibility: axe on the main public surfaces.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { openLogin, gameById, LOCAL_LOAD } from '../../lib/guest.mjs';

// Leaderboard rows (.lb-row, staggerItem) and SwapText notes fade in; axe run mid-fade reads
// blended colours and reports false contrast failures. Wait for the card to render, then drain animations.
const FADE_SETTLE_MS = 1500;

async function settleLeaderboard(page) {
  // A: the card has left its loader and shows rows or the empty state (an empty board must not time out).
  await page.waitForFunction(() => {
    const c = document.querySelector('.lb-card');
    return !!c && !c.querySelector('.lb-body-loading')
      && (c.querySelector('.lb-row') || /No players yet|No games this week yet/.test(c.textContent));
  }, null, { timeout: 15_000 }).catch(() => {});
  // B: running animations drained (capped so a looping animation elsewhere cannot hang the check).
  await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5_000 }).catch(() => {});
  // C: fixed settle, covering framer-motion stagger/SwapText fades that getAnimations() does not report.
  await page.waitForTimeout(FADE_SETTLE_MS);
}

test('[G-A11Y-01] @live axe finds no serious or critical issues on /, /privacy, a game idle screen and the login modal', async ({ page, audit, vp }) => {
  test.setTimeout(120_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await settleLeaderboard(page);
  await audit.a11y();
  await audit.goto('/privacy', { waitFor: 'main article h1' });
  await audit.a11y();
  await audit.goto(gameById('series-winner').path, { waitFor: '.stage-col .idle' });
  await audit.a11y();
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await settleLeaderboard(page);
  await openLogin(page, vp);
  await page.waitForTimeout(400);
  await audit.a11y();
  await expect(L(page, 'guest.modalPanel')).toBeVisible();
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
