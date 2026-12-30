// Guest accessibility: axe on the main public surfaces.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { openLogin, gameById, LOCAL_LOAD } from '../../lib/guest.mjs';

/** Wait until the leaderboard has its players and stopped moving, so axe reads resting colours, not mid-fade blends. */
async function settleBoard(page, audit) {
  const still = await page.waitForFunction(() => {
    const els = [...document.querySelectorAll('.lb-board [data-player-id], .lb-board [data-player-id] *')];
    const key = els.map((e) => { const s = getComputedStyle(e); return `${s.opacity}|${s.transform}`; }).join(';');
    const w = window, same = els.length > 0 && w.__lbKey === key;
    w.__lbSame = same ? (w.__lbSame || 0) + 1 : 0;
    w.__lbKey = key;
    return w.__lbSame >= 4;
  }, null, { timeout: 10_000, polling: 100 }).catch(() => null);
  if (!still) audit.metrics.push({ kind: 'note', label: 'a11y settle cap hit', value: 10_000, unit: 'ms', route: audit.route, note: 'the leaderboard still moved, or had no players; axe ran anyway' });
}

/** The home page's leaderboard loads once it is near, and its loader's caption pulses until then: axe reads the page after that. */
async function settleHome(page, audit) {
  await page.locator('.lb-board').scrollIntoViewIfNeeded();
  await settleBoard(page, audit);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

test('[G-A11Y-01] @live axe finds no serious or critical issues on /, /leaderboard, /all-games, /privacy, a game idle screen and the login modal', async ({ page, audit, vp }) => {
  test.setTimeout(120_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await page.waitForTimeout(800);
  await settleHome(page, audit);
  await audit.a11y();
  await audit.goto('/leaderboard', { waitFor: '.lb-page' });
  await settleBoard(page, audit);
  await audit.a11y();
  await audit.goto('/all-games', { waitFor: 'main .gtile' });
  await audit.a11y();
  await audit.goto('/privacy', { waitFor: 'main article h1' });
  await audit.a11y();
  await audit.goto(gameById('series-winner').path, { waitFor: '.stage-col .idle' });
  await audit.a11y();
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await settleHome(page, audit);
  await openLogin(page, vp);
  await page.waitForTimeout(400);
  await audit.a11y();
  await expect(L(page, 'guest.modalPanel')).toBeVisible();
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
