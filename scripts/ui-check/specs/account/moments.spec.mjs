// Account suite: labels and views that change in place come in over several frames (Rule 5.1), they do not snap.
import { fileURLToPath } from 'node:url';
import { test, expect, L } from '../../lib/fixtures.mjs';
import { LOCAL_LOAD } from '../../lib/guest.mjs';
import { apiCall, removePhoto } from '../../lib/account.mjs';
import { swaps } from '../../lib/moments.mjs';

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
