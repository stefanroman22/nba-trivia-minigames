// Guest accessibility: axe on the main public surfaces.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { openLogin, gameById, LOCAL_LOAD } from '../../lib/guest.mjs';

/**
 * Wait until the home page's leaderboard card has finished loading and fading in, so axe reads its rows and
 * footer note at their resting colours instead of mid-fade blends (staggerItem rows, SwapText note: framer-motion
 * tweens, so `getAnimations()` alone can be empty while opacity is still between 0 and 1). Two bounded waits:
 * (1) loaded: no `.lb-card`, or no loader and rows or an empty-state text; (2) at rest: no finite running/pending
 * Web Animation inside the card, every row / note / body state at full opacity with no transform, and the card's
 * opacity/transform snapshot unchanged for 3 frames. Scoped to the card so a looping animation elsewhere cannot
 * stall it. A cap hit leaves an `a11y settle cap hit` note and axe runs anyway (the check still reports).
 */
async function settleHome(page, audit) {
  const cap = (ms, note) => audit.metrics.push({ kind: 'note', label: 'a11y settle cap hit', value: ms, unit: 'ms', route: audit.route, note });
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.lb-card')];
    return cards.every((c) => !c.querySelector('.lb-body-loading')
      && (!!c.querySelector('.lb-row') || ((c.querySelector('.lb-body-inner') || {}).textContent || '').trim() !== ''));
  }, null, { timeout: 10_000, polling: 100 }).catch(() => {
    cap(10_000, 'the leaderboard card still showed its loader (or no rows / empty state) after 10000ms; axe ran anyway');
  });
  const s = await page.evaluate(({ maxMs, frames }) => new Promise((resolve) => {
    const t0 = performance.now();
    const identity = (t) => t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
    const finite = (a) => { try { return a.effect.getComputedTiming().iterations !== Infinity; } catch { return true; } };
    const desc = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
    const sample = () => {
      let busy = null;
      const snap = [];
      for (const card of document.querySelectorAll('.lb-card')) {
        const anim = card.getAnimations({ subtree: true }).find((a) => (a.playState === 'running' || a.pending) && finite(a));
        if (anim && !busy) busy = `animation on ${anim.effect && anim.effect.target ? desc(anim.effect.target) : '.lb-card'}`;
        const must = card.querySelectorAll('.lb-body-inner > *, .lb-row, .lb-row *, .lb-foot-note, .lb-foot-note *');
        for (const el of must) {
          const cs = getComputedStyle(el);
          if (!busy && (parseFloat(cs.opacity) < 0.99 || !identity(cs.transform))) busy = `${desc(el)} opacity ${cs.opacity} transform ${cs.transform}`;
        }
        for (const el of card.querySelectorAll('*')) {
          const cs = getComputedStyle(el);
          snap.push(`${cs.opacity}|${cs.transform}`);
        }
      }
      return { busy, key: snap.join(';') };
    };
    let prev = null, still = 0, last = null, done = false, timer = null;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    timer = setTimeout(() => finish({ settled: false, ms: maxMs, moving: last }), maxMs);
    const tick = () => {
      if (done) return;
      const cur = sample();
      if (cur.busy || (prev !== null && cur.key !== prev)) { still = 0; last = cur.busy || 'leaderboard card style still changing'; }
      else if (prev !== null) still++;
      prev = cur.key;
      if (still >= frames) { finish({ settled: true, ms: Math.round(performance.now() - t0) }); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { maxMs: 5000, frames: 3 }).catch(() => null);
  if (!s) cap(0, 'the leaderboard settle could not be measured (page navigated or evaluate failed); axe ran anyway');
  else if (!s.settled) cap(s.ms, `the leaderboard card was still animating after ${s.ms}ms${s.moving ? ` (${s.moving})` : ''}; axe ran anyway`);
}

test('[G-A11Y-01] @live axe finds no serious or critical issues on /, /privacy, a game idle screen and the login modal', async ({ page, audit, vp }) => {
  test.setTimeout(120_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await settleHome(page, audit);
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
