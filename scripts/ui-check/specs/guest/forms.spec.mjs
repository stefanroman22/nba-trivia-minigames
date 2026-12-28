// Every form a guest can reach: 16 px text on touch, names and autocomplete hints, and at keyboard-390 (a phone with its
// keyboard open) the field you type in and the button that sends it can both be reached.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { openLogin, LOCAL_LOAD } from '../../lib/guest.mjs';
import { tap } from '../../lib/person.mjs';

/** Tap each field, then bring the send button up: both must be whole on the screen, not under anything. */
async function reach(audit, name, fields, button, least = 1) {
  const { page } = audit;
  expect(await fields.count(), `${name}: fields to fill in`).toBeGreaterThanOrEqual(least);
  for (let i = 0; i < await fields.count(); i++) {
    const f = fields.nth(i);
    await tap(f); // scrolls no further than a person has to
    await page.waitForTimeout(150);
    await onScreen(audit, f, `${name}: field ${i + 1}, after a tap`);
  }
  if (!button) return;
  await button.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await onScreen(audit, button, `${name}: the send button, after scrolling to it`);
}
async function onScreen(audit, loc, what) {
  const r = await loc.evaluate((el) => {
    const b = el.getBoundingClientRect(), vh = document.documentElement.clientHeight;
    const top = [3, b.height / 2, b.height - 3].map((dy) => document.elementFromPoint(b.left + b.width / 2, b.top + dy));
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), vh, free: top.every((t) => t && (el.contains(t) || t.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(t))))) };
  });
  if (r.top < -1 || r.bottom > r.vh + 1 || !r.free) audit.violation('field-reach', { selector: what, measured: `y ${r.top}–${r.bottom} of ${r.vh}${r.free ? '' : ', partly covered'}`, expected: 'whole and uncovered on the screen' });
}

test('[G-FORM-01] @sizes @keys log-in, sign-up, feedback and search: field size, names, autocomplete, reachable with the keyboard open', async ({ page, audit, vp }) => {
  test.setTimeout(90_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await audit.form(); // the landing page's own fields (search)
  await reach(audit, 'search', L(page, 'guest.gamesSearch'), null);

  const inputs = page.locator('.modal-panel input:not([type="hidden"]):not([type="file"]):visible, .modal-panel textarea:visible');
  await openLogin(page, vp);
  for (const [name, tab] of [['log in', 'guest.authTabLogin'], ['sign up', 'guest.authTabSignup']]) {
    await test.step(name, async () => {
      await L(page, tab).click();
      await expect(L(page, tab)).toHaveAttribute('aria-selected', 'true');
      await page.waitForTimeout(700);
      await audit.form();
      await audit.layout({ scope: '.modal-panel' });
      await reach(audit, name, inputs, L(page, 'account.submit'), 2);
      await audit.shot(name.replace(' ', '-'));
    });
  }
  await L(page, 'guest.modalClose').click();
  await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);

  await test.step('feedback', async () => {
    await L(page, 'guest.feedbackBandBtn').click();
    await expect(L(page, 'guest.modalPanel')).toBeVisible();
    await page.waitForTimeout(500);
    await audit.form();
    await audit.layout({ scope: '.modal-panel' });
    await reach(audit, 'feedback', inputs, page.locator('.modal-panel button.modal-primary-btn, .modal-panel button[type="submit"]').first());
    await audit.shot('feedback');
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
