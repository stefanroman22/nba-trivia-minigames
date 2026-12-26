// Games suite: the same part of every game looks and reads the same (owner, 2026-12-25: "we must not have games that are
// not consistent"). Every visible game is played once, a miss and then the end, and the parts of lib/consistency.mjs are
// measured in four states; the game that differs from the majority fails (`inconsistent`).
import { test } from '../../lib/fixtures.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { newCtx, playTurns, realUserAgent, startGame, waitOver } from '../../lib/game-driver.mjs';
import { capture } from '../../lib/capture.mjs';
import { fiberReader } from '../../lib/fiber.mjs';
import { contextOptions } from '../../lib/viewports.mjs';
import { missingParts, oddOnes, partsInPage, pointsIn } from '../../lib/consistency.mjs';

// Logged out, a browser context per game: a guest's daily Wordle and Contexto are keyed by a fresh device id.
test.use({ persona: 'guest', userAgent: realUserAgent });
const WIDTHS = ['phone-390', 'desktop-1366'];

test.describe(() => {
  test.skip(({ vpId }) => !WIDTHS.includes(vpId), 'one phone and one computer size: the parts scale the same way in between');
  test('[GM-SAME-01] the same part is the same in every game: title, status row, answer field, submit, message, end', async ({ browser, audit, vp, userAgent, baseURL }) => {
    test.setTimeout(420_000);
    const rows = [], failed = new Set();
    const queue = playableGames().filter((g) => adapterFor(g.id));
    const work = async () => {
      for (let g; (g = queue.shift());) {
        const context = await browser.newContext({ ...contextOptions(vp.id), userAgent, baseURL });
        const page = await context.newPage();
        const cap = capture(page), fiber = fiberReader(page);
        let limited = ''; // a guest's daily games are limited per hour and per address: many runs in one hour use it up
        page.on('response', (r) => { if (r.status() === 429) limited = `HTTP 429 on ${new URL(r.url()).pathname}: too many plays from here in one hour; `; });
        const adapter = adapterFor(g.id), parts = {};
        const measure = async (state) => Object.assign(parts, await page.evaluate(partsInPage, state));
        try {
          await page.goto(g.path, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.stage-col .idle', { timeout: 20_000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForFunction(() => /\S/.test((document.querySelector('.stage-col .idle button.btn-primary') || {}).innerText || ''), null, { timeout: 8000 }).catch(() => {}); // a daily game first asks whether today's is played
          await measure('idle');
          await startGame(page);
          if (adapter.ready) await adapter.ready(page);
          await measure('playing');
          const ctx = newCtx({ cap, fiber, vp, audit: null }, 'partial');
          const misses = adapter.partialMisses ?? (adapter.lives ? Math.max(1, adapter.lives - 1) : 1);
          const { turns } = await playTurns(page, adapter, ctx, { plan: (t) => t >= misses, onFirstFeedback: async (right) => { if (!right) { await page.waitForTimeout(250); await measure('wrong'); } } });
          const right = turns.filter((t) => t.correct).map((t) => pointsIn(t.feedback && t.feedback.text)).find(Boolean);
          const colour = turns.filter((t) => t.correct && t.feedback && /\+\d/.test(t.feedback.text || '')).map((t) => t.feedback.color).find(Boolean);
          if (colour) parts['right answer: message colour'] = colour;
          if (right) parts['right answer: how the points are written'] = right;
          await waitOver(page, adapter);
          await page.waitForTimeout(2000); // the score counts up and the buttons fade in
          await measure('end');
        } catch (e) {
          failed.add(g.id);
          audit.violation('consistency-unmeasured', { selector: g.id, measured: limited + String(e.message).split('\n')[0].slice(0, 200), expected: 'the game is played to its end and measured' });
        }
        await context.close();
        rows.push({ id: g.id, parts });
      }
    };
    await Promise.all([work(), work(), work()]);
    for (const m of missingParts(rows.filter((r) => !failed.has(r.id)))) audit.violation('inconsistent', { selector: m.part, measured: `${m.games.join(', ')}: not there`, expected: 'every game has it (EVERY_GAME, lib/consistency.mjs)' });
    for (const o of oddOnes(rows)) {
      audit.violation('inconsistent', { selector: o.part, measured: `${o.games.join(', ')}: ${JSON.stringify(o.value)}`, expected: `${JSON.stringify(o.standard)}, as in ${o.share}` });
    }
    audit.metrics.push({ kind: 'note', label: 'parts per game', value: JSON.stringify(rows), unit: '', route: '/' });
    await audit.done();
  });
});
