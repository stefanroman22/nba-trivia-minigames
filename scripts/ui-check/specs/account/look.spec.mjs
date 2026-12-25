// How the signed-in pages look at every size, the look sizes included: the landing page with each tab of the player card,
// and the profile page with its forms. Read-only: nothing is saved.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { LOCAL_LOAD } from '../../lib/guest.mjs';

test('[AC-LOOK-01] @sizes signed-in landing: layout, a walk down the page, every tab of the player card', async ({ page, audit }) => {
  test.setTimeout(120_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await expect(L(page, 'account.pcName')).toBeVisible();
  await page.waitForTimeout(500);
  await audit.layout();
  await audit.scrollCover();
  await audit.shot('landing');
  await L(page, 'account.viewTabFriends').click();
  for (const [name, tab] of [['friends', 'account.frTabFriends'], ['requests', 'account.frTabRequests'], ['find', 'account.frTabFind'], ['blocked', 'account.frTabBlocked']]) {
    await test.step(name, async () => {
      await L(page, tab).click();
      await page.waitForTimeout(800);
      await audit.layout({ scope: '#leaderboard' });
      await audit.shot(`tab-${name}`, L(page, 'account.profileCard'));
      if (name === 'find') await audit.form();
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[AC-LOOK-02] @sizes @keys profile page: layout, a walk down the page, the username and delete forms', async ({ page, audit }) => {
  test.setTimeout(90_000);
  await audit.goto('/profile', { waitFor: 'main.ps-page h1.ps-title' });
  await page.waitForTimeout(600);
  await audit.layout();
  await audit.scrollCover();
  await audit.shot('profile');
  await L(page, 'account.psDeleteToggle').click();
  await expect(L(page, 'account.psDeletePanel')).toBeVisible();
  await page.waitForTimeout(600);
  await audit.form();
  await audit.layout({ scope: 'main.ps-page' });
  await L(page, 'account.psDeleteName').click();
  await audit.inView('after a tap on the username field of Delete account', [{ selector: ".ps-delete input[name='confirm_username']", what: 'the field' }], { typing: true });
  await audit.shot('delete-open');
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
