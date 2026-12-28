// Account suite: labels and views that change in place come in over several frames (Rule 5.1), they do not snap.
import { fileURLToPath } from 'node:url';
import { test, expect, L } from '../../lib/fixtures.mjs';
import { LOCAL_LOAD } from '../../lib/guest.mjs';
import { apiCall, removePhoto } from '../../lib/account.mjs';
import { inPage } from '../../lib/detect.mjs';
import { pointsWritten, swaps } from '../../lib/moments.mjs';

const AVATAR = fileURLToPath(new URL('../../fixtures/upload/avatar.png', import.meta.url));

test.describe(() => {
  test.skip(({ vpId }) => !['phone-390', 'desktop-1366'].includes(vpId), 'one phone and one computer size');
  test('[AC-SWAP-01] the Profile / Friends switch and the labels on the profile page change over several frames', async ({ page, audit, request, session }) => {
    test.setTimeout(120_000);
    await apiCall(request, session.access, 'POST', 'account/remove-photo/');
    try {
      await audit.goto('/', { waitFor: '#games-grid .gtile' });
      await L(page, 'account.profileCard').scrollIntoViewIfNeeded();
      await page.waitForTimeout(900); // its own entrance
      await swaps(audit, 'Profile → Friends', '.profile-wrap', () => L(page, 'account.viewTabFriends').click());
      await swaps(audit, 'Friends → Profile', '.profile-wrap', () => page.locator('.profile-view-toggle button', { hasText: 'Profile' }).click());

      await audit.goto('/profile', { waitFor: 'section.ps-hero' });
      const state = L(page, 'account.psPhotoState');
      await expect(state).toHaveText('No photo');
      await page.waitForTimeout(600);
      await swaps(audit, 'photo added', 'main.ps-page', async () => { await L(page, 'account.psPhotoInput').setInputFiles(AVATAR); await expect(state).toContainText('Shown to other players', { timeout: 20_000 }); });
      await swaps(audit, 'photo removed', 'main.ps-page', async () => { await L(page, 'account.psPhotoRemove').click(); await expect(state).toContainText('No photo', { timeout: 10_000 }); });
      await swaps(audit, 'username Change → Save', 'main.ps-page', () => L(page, 'account.psUsernameBtn').click());
      await audit.console({ allow: LOCAL_LOAD });
    } finally {
      await removePhoto(audit, request, session.username);
    }
    await audit.done();
  });
});

test.describe('in a Dutch browser', () => {
  test.use({ locale: 'nl-NL' });
  test.skip(({ vpId }) => !['phone-390', 'desktop-1366'].includes(vpId), 'one phone and one computer size');
  test('[AC-POINTS-01] points read the same everywhere ("12,345"), whatever the language of the browser', async ({ page, audit }) => {
    test.setTimeout(60_000);
    const VALUE = 12_345;
    const raise = (x) => { if (Array.isArray(x)) x.forEach(raise); else if (x && typeof x === 'object') for (const k of Object.keys(x)) { if (k === 'points' && typeof x[k] === 'number') x[k] = VALUE; else raise(x[k]); } return x; };
    await page.route(/\/api\/(me|leaderboard[^?]*)\/?(\?|$)/, async (route) => {
      if (route.request().method() !== 'GET') { await route.fallback(); return; }
      const res = await route.fetch();
      await route.fulfill({ response: res, json: raise(await res.json().catch(() => ({}))) });
    });
    for (const [path, waitFor] of [['/', '#account .profile-card'], ['/profile', 'section.ps-hero']]) {
      await audit.goto(path, { waitFor });
      await page.waitForTimeout(1500); // numbers that count up
      if (path === '/') await L(page, 'common.navUserChip').click().then(() => page.waitForTimeout(500));
      const { good, bad } = await page.evaluate(inPage(pointsWritten, { value: VALUE }));
      expect(good + bad.length, `the raised points show on ${path}`).toBeGreaterThan(0);
      for (const at of new Map(bad.map((b) => [b.selector, b])).values()) audit.violation('points-format', { selector: at.selector, measured: `"${at.written}"`, expected: '"12,345", as in the games list' });
      await audit.shot(path === '/' ? 'home' : 'profile');
    }
    await audit.console({ allow: LOCAL_LOAD });
    await audit.done();
  });
});
