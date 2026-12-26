// Guest suite: what changes in place on the home page comes in over several frames (Rule 5.1), it does not snap.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { LOCAL_LOAD } from '../../lib/guest.mjs';
import { glides, swaps } from '../../lib/moments.mjs';

test.use({ persona: 'guest' });
test.describe(() => {
  test.skip(({ vpId }) => !['phone-390', 'desktop-1366'].includes(vpId), 'one phone and one computer size');
  test('[G-SWAP-01] search on the home page: cards come in over several frames and the grid glides to its new height', async ({ page, audit }) => {
    test.setTimeout(60_000);
    await audit.goto('/', { waitFor: '#games-grid .gtile' });
    const search = L(page, 'guest.gamesSearch');
    await search.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900); // the entrance of the section
    const step = (label, text, none = false) => swaps(audit, label, '#games-grid', () => glides(audit, label, '#games-grid', () => search.fill(text)), { ignore: /^zzzzqx$/, none });
    await step('search narrows the grid', 'wordle', true);
    await step('search cleared', '');
    await step('search without a match', 'zzzzqx');
    await step('search cleared after no match', '');
    await expect(L(page, 'guest.gameTiles').first()).toBeVisible();
    await audit.console({ allow: LOCAL_LOAD });
    await audit.done();
  });
});
