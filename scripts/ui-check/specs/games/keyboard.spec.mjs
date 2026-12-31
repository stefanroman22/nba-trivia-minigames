// Games suite: a phone's own keyboard and the answer row (GAME_DESIGN_CONSTRAINTS Rule 4.9). No browser here has a keyboard on its
// screen, so the page gets one that says what a phone's says: Chrome on Android lies it over the page (navigator.virtualKeyboard),
// Safari makes the visible part of the page smaller (window.visualViewport).
import { test, expect } from '../../lib/fixtures.mjs';
import { adapterFor } from '../../games/index.mjs';
import { newCtx, playTurns, realUserAgent, startGame } from '../../lib/game-driver.mjs';
import { leaveList, LIST } from '../../games/helpers.mjs';

test.use({ persona: 'guest', userAgent: realUserAgent });
const PHONES = ['phone-390', 'phone-360', 'sideways-844'];
const FIELD = '.playing-wrap .gf-inputrow input', ROW = '.playing-wrap .gf-inputrow', MESSAGE = '.feedback-slot > *';

/** Runs before the page's own code: a keyboard of `share` of the screen, up while a text field has the focus. */
function keyboard({ over, share }) {
  const board = new EventTarget();
  const kb = (window.__kb = { up: false, px: () => Math.round(innerHeight * share), from: null, drift: 0, lifted: false });
  if (over) {
    Object.assign(board, { overlaysContent: false, boundingRect: new DOMRect(0, 0, 0, 0) });
    Object.defineProperty(navigator, 'virtualKeyboard', { configurable: true, value: board });
  } else {
    Object.defineProperty(navigator, 'virtualKeyboard', { configurable: true, value: undefined });
    Object.defineProperties(board, {
      width: { get: () => innerWidth }, height: { get: () => innerHeight - (kb.up ? kb.px() : 0) }, scale: { value: 1 },
      offsetTop: { value: 0 }, offsetLeft: { value: 0 }, pageTop: { get: () => scrollY }, pageLeft: { get: () => scrollX },
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: board });
  }
  const move = (up) => {
    if (kb.up === up || (over && !board.overlaysContent)) return; // Chrome says nothing of a keyboard the page did not ask to lie over it
    if (up) kb.lifted = document.documentElement.hasAttribute('data-kb');
    kb.up = up;
    if (over) board.boundingRect = new DOMRect(0, up ? innerHeight - kb.px() : 0, innerWidth, up ? kb.px() : 0);
    board.dispatchEvent(new Event(over ? 'geometrychange' : 'resize'));
  };
  const typing = () => document.activeElement instanceof HTMLInputElement;
  document.addEventListener('focusin', () => setTimeout(() => { if (typing()) move(true); }, 250));
  document.addEventListener('focusout', () => setTimeout(() => { if (!typing()) move(false); }, 60));
  // From the press on the field on, the page may not scroll by a pixel.
  document.addEventListener('pointerdown', (e) => { if (kb.from === null && e.target.closest?.('.gf-inputrow')) kb.from = scrollY; }, true);
  const tick = () => { if (kb.from !== null) kb.drift = Math.max(kb.drift, Math.abs(scrollY - kb.from)); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

/** In-page: where the row and `part` stand against what the keyboard leaves free. */
const stand = ({ row, part }) => {
  const box = (s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().height > 0); return e ? e.getBoundingClientRect() : null; };
  const r = box(row), p = part ? box(part) : null;
  return { free: innerHeight - (window.__kb.up ? window.__kb.px() : 0), up: window.__kb.up, drift: Math.round(window.__kb.drift), row: r && { top: Math.round(r.top), bottom: Math.round(r.bottom) }, part: p && { top: Math.round(p.top), bottom: Math.round(p.bottom) } };
};

for (const [over, title, ids] of [
  [true, 'Android', ['name-logo', 'guess-mvps', 'tictactoe', 'starting-five', 'fan-favorites', 'career-path', 'who-are-ya', 'contexto']],
  [false, 'Safari', ['name-logo', 'tictactoe', 'contexto']],
]) {
  test(`[GM-KEYS-02] @sizes a phone's keyboard (${title}): the page stays where it is, the answer row stands just above the keyboard with its list and message in view, and goes back when it closes`, async ({ page, audit, cap, fiber, vp }) => {
    test.skip(!PHONES.includes(vp.id), 'phones only: a computer has no keyboard on its screen');
    test.setTimeout(300_000);
    leaveList(page);
    await page.addInitScript(keyboard, { over, share: vp.width > vp.height ? 0.55 : 0.42 });
    for (const id of ids) {
      await test.step(id, async () => {
        const bad = (selector, measured, expected) => audit.violation('keyboard', { selector, measured: `${id}: ${measured}`, expected });
        const adapter = adapterFor(id);
        await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
        await startGame(page);
        await expect(page.locator(FIELD).first()).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(1200); // the game glides into view once
        if (id === 'tictactoe') { await page.locator('.playing-wrap .ttt-cell').first().click(); await page.waitForTimeout(400); }
        const field = page.locator(FIELD).first();
        await field.scrollIntoViewIfNeeded();
        const before = await page.evaluate(stand, { row: ROW });
        await field.tap();
        await page.waitForTimeout(900);
        const open = await page.evaluate(stand, { row: ROW });
        expect(open.up, `${id}: the keyboard is up`).toBe(true);
        // Safari scrolls to a field its keyboard will cover, so there the row has to be up before the keyboard is.
        if (!over && !before.up && !(await page.evaluate(() => window.__kb.lifted))) bad(ROW, 'the row waited for the keyboard', 'lifted on the press itself');
        if (open.row.bottom > open.free || open.row.top < 0) bad(ROW, `the answer row at ${open.row.top} to ${open.row.bottom}, the keyboard starts at ${open.free}`, 'the whole row above the keyboard');
        else if (open.row.bottom < before.row.bottom - 2 && open.free - open.row.bottom > 60) bad(ROW, `lifted ${open.free - open.row.bottom}px above the keyboard`, 'just above it, with only the message line between');
        await field.pressSequentially('ja', { delay: 60 });
        const list = page.locator(LIST).filter({ visible: true });
        if (await list.first().waitFor({ timeout: 3000 }).then(() => true, () => false)) {
          await page.waitForTimeout(400);
          const typed = await page.evaluate(stand, { row: ROW, part: LIST });
          if (typed.part.top < 0 || typed.part.bottom > typed.free) bad(LIST, `the list at ${typed.part.top} to ${typed.part.bottom}, free is 0 to ${typed.free}`, 'the names above the keyboard');
        } else bad(LIST, 'no names after two letters', 'the list of names');
        await audit.shot(`${title}-${id}-typing`);
        await field.fill('');
        // A wrong answer: its message shows above the keyboard, or where it always is once the keyboard has gone.
        let said = null;
        await playTurns(page, adapter, newCtx({ cap, fiber, vp, audit: null }, 'wrong'), { plan: () => false, stopAfter: 1, onFirstFeedback: async () => {
          await page.waitForTimeout(250);
          said = await page.evaluate(stand, { row: ROW, part: MESSAGE });
          await audit.shot(`${title}-${id}-message`);
        } });
        if (!said?.part) bad(MESSAGE, 'no message after a wrong answer', 'the message in view');
        else if (said.part.top < 0 || said.part.bottom > said.free + 1) bad(MESSAGE, `the message at ${said.part.top} to ${said.part.bottom}, free is 0 to ${said.free}`, 'the message in view');
        await page.evaluate(() => document.activeElement?.blur?.());
        await page.waitForTimeout(700);
        const after = await page.evaluate(stand, { row: ROW });
        expect(after.up, `${id}: the keyboard has gone`).toBe(false);
        expect(await page.evaluate(() => document.documentElement.hasAttribute('data-kb')), `${id}: nothing is lifted any more`).toBe(false);
        if (after.drift > 1) bad('html', `the page scrolled ${after.drift}px between the press on the field and the answer`, 'the page stays where it is');
      });
    }
    await audit.done();
  });
}
