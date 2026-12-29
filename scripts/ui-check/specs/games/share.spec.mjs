// Games suite: the daily games' spoiler-free "Share result" (src/utils/shareResult.ts, the ScorePanel row of
// src/components/ScorePanel.tsx), one test per game: `[GM-wordle-share]`, `[GM-contexto-share]`. All 7 viewports.
//
// Each test arrives the way a friend does, on the shared link `/<game>?s=<game>`: the marker leaves the address bar
// with no reload (MiniGame.tsx, history.replaceState) and the canonical link stays `https://swishquest.com/<game>`. Then it
// plays today's daily game as a brand-new throwaway account (the adapter's `freshAccount`: one play per account and
// device per Paris day) through the adapter's `partial` plan (Wordle: two misses then the word, so the grid mixes
// grades; Contexto: three misses then the secret), sees the first scored game's rank-up line under the points, and at the
// in-place end checks the Share result button: beside Close game in the ScorePanel row, under the score line, inside
// the stage. Pressing it swaps the label to `Copied!` and back while Close game and Share result keep their boxes, and
// the copied text is exactly the approved format (owner decision D5) with no letter of the word / no part of the
// secret's name in it.
//
// Which path a press takes (src/utils/shareResult.ts): the share sheet only on a touch device (pointer: coarse) with
// navigator.share, the copy everywhere else. Before the first load an init script sets navigator.share up per viewport:
// on the desktop viewports it is LEFT IN PLACE (a recording stub stands in for the native sheet, so a headless browser
// never opens one, and a browser without one still has it), and the press must still copy (desktop Chrome / Edge /
// Safari have navigator.share too); on the other viewports it is removed, so the first press copies. Then, on a
// coarse-pointer viewport, a stub sheet is put back and a second press must hand it the same text with no Copied!.
// The copied text is read from the real clipboard (permissions granted); where
// the browser will not read it back, from the text the page handed to `navigator.clipboard.writeText` (a note says so).
//
// Every box is measured with the pointer parked at (0, 0) and the spring settled (300 ms), because Button lifts a
// hovered button 2px by design (src/components/ui/Button.tsx, whileHover y:-2); the 0.5px comparisons are unchanged.
import { test, expect } from '../../lib/fixtures.mjs';
import { L } from '../../lib/pagemap.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { normAnswer } from '../../games/helpers.mjs';
import { GAMES_LOCAL_LOAD, newCtx, planFor, playTurns, realUserAgent, startGame, useFreshAccount, waitOver } from '../../lib/game-driver.mjs';
import { deleteAccountApi } from '../../lib/account.mjs';

test.use({ userAgent: realUserAgent });

const ORIGIN = 'https://swishquest.com';
const SHARE = 'Share result';
const COPIED = 'Copied!';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Independent reference grader (the app's own is src/utils/shareResult.ts gradeGuess): hit, near-miss, miss. */
function grade(guess, solution) {
  const out = Array(solution.length).fill('⬛');
  const left = {};
  for (let i = 0; i < solution.length; i++) {
    if (guess[i] === solution[i]) out[i] = '🟩';
    else left[solution[i]] = (left[solution[i]] || 0) + 1;
  }
  for (let i = 0; i < solution.length; i++) {
    if (out[i] === '🟩') continue;
    if (left[guess[i]] > 0) { out[i] = '🟨'; left[guess[i]]--; }
  }
  return out.join('');
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The Paris day the server claimed for this play (the daily-play answer's `day`), or null if not captured. */
async function claimedDay(cap, game) {
  const hits = (await cap.entries(new RegExp(`/trivia/${game}/daily-play/?(\\?|$)`))).filter((e) => e.status === 200 && e.body && typeof e.body.day === 'string');
  return hits.length ? hits[hits.length - 1].body.day : null;
}

/** Per game: the exact text the played run must produce, and the answer parts it must never contain. */
const EXPECT = {
  async wordle(page, ctx, turns, day) {
    const solution = ctx.state.solution;
    const rows = await page.evaluate((letters) => [...document.querySelectorAll('.playing-wrap .wordle-board .line')]
      .map((r) => [...r.querySelectorAll('.tile')].map((t) => (t.textContent || '').trim()).join('').toUpperCase())
      .filter((w) => w.length === letters), solution.length);
    const won = turns.some((t) => t.correct);
    const text = [`Swish Quest · NBA Wordle ${day} ${won ? rows.length : 'X'}/5`, '', ...rows.map((w) => grade(w, solution)), '', `${ORIGIN}/wordle?s=wordle`].join('\n');
    return { text, secrets: [solution] };
  },
  async contexto(page, ctx, turns, day) {
    const { secret } = ctx.state.q;
    const won = turns.some((t) => t.correct);
    // The guesses the board actually holds (one `.cx-row` per ranked guess; the adapter's endReveal counts the
    // same), not the plan's turns: a turn that added no row must not shift the expected count.
    const n = await page.evaluate(() => document.querySelectorAll('.playing-wrap .cx-row').length);
    // One header for a win and a loss; the bar carries the result. The partial plan ends on the secret, a win:
    // a full bar. (Were it not won, the bar depends on the pool: the count line is matched, never a full bar.)
    const count = `${n} ${n === 1 ? 'guess' : 'guesses'}`;
    const text = won ? [`Swish Quest · LeContexto ${day}`, `${count} 🟩🟩🟩🟩🟩`, '', `${ORIGIN}/contexto?s=contexto`].join('\n') : null;
    const pattern = won ? null : new RegExp(`^Swish Quest · LeContexto ${day}\\n${count} (?!🟩{5})[🟩⬛]{5}\\n\\n${escapeRe(`${ORIGIN}/contexto?s=contexto`)}$`, 'u');
    const names = [secret.full_name, ...(secret.aliases || [])];
    const parts = names.flatMap((nm) => String(nm).split(/[\s\-.']+/)).filter((p) => p.length >= 3 && !/^(jr|sr|iii?|iv)$/i.test(p));
    return { text, pattern, secrets: [...new Set([...names, ...parts])] };
  },
};

async function shareCheck({ page, audit, cap, fiber, vp }, id) {
  test.setTimeout(240_000);
  const adapter = adapterFor(id);
  const ctx = newCtx({ cap, fiber, vp, audit }, 'share');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const desktop = vp.id.startsWith('desktop');
  await page.context().addInitScript((keepShare) => {
    try {
      if (keepShare) {
        window.__uicSheetCalls = 0;
        Object.defineProperty(Navigator.prototype, 'share', { configurable: true, writable: true, value: async () => { window.__uicSheetCalls++; } });
      } else {
        delete Navigator.prototype.share;
        delete Navigator.prototype.canShare;
      }
    } catch { /* not there */ }
    try {
      const C = window.Clipboard && window.Clipboard.prototype;
      if (C && C.writeText && !C.__uicWrapped) {
        const orig = C.writeText;
        C.writeText = function writeText(t) { window.__uicShareClip = String(t); return orig.call(this, t); };
        C.__uicWrapped = true;
      }
    } catch { /* clipboard API missing: the app's copy fails and the check says so */ }
  }, desktop);
  const fresh = await useFreshAccount(page, `${id}|share|${vp.id}`);
  audit.metrics.push({ kind: 'note', label: 'fresh account', value: fresh, unit: '', route: adapter.path });
  try {
    // 1. The shared link: `?s=` leaves the address bar without a reload; the canonical link has no parameter.
    let loads = 0;
    const onLoad = () => { loads++; };
    page.on('load', onLoad);
    await audit.goto(`${adapter.path}?s=${id}`, { waitFor: '.stage-col .idle' });
    const clean = await page.waitForFunction((p) => location.pathname + location.search === p, adapter.path, { timeout: 10_000 }).then(() => true, () => false);
    const at = await page.evaluate(() => ({ url: location.pathname + location.search + location.hash, canonical: document.querySelector('link[rel="canonical"]')?.href ?? null }));
    page.off('load', onLoad);
    if (!clean) audit.violation('share-param', { selector: 'location', measured: `address bar ends at ${at.url}`, expected: `${adapter.path} (the ?s= marker removed with history.replaceState)` });
    if (loads > 1) audit.violation('share-param', { selector: 'location', measured: `${loads} load events after opening ${adapter.path}?s=${id}`, expected: 'one load: the marker is removed without a reload' });
    if (at.canonical !== `${ORIGIN}${adapter.path}`) audit.violation('share-param', { selector: 'link[rel=canonical]', measured: `canonical ${at.canonical}`, expected: `${ORIGIN}${adapter.path}` });
    await audit.shot('idle');

    // 2. Play today's game to the end (adapter's partial plan).
    await startGame(page);
    const { turns, over: ended } = await playTurns(page, adapter, ctx, { plan: planFor(adapter, 'partial') });
    const over = ended || (await waitOver(page, adapter));
    if (!over) {
      audit.violation('never-ended', { selector: id, measured: `still playing after ${turns.length} turns`, expected: 'the game ends' });
      await audit.done();
      return;
    }
    await page.waitForSelector('.playing-wrap .scorepanel', { timeout: 15_000 }).catch(() => {});
    // A fresh account's first scored game is a rank up: one line under the points, never a window (UI-38).
    const rankUp = await page.locator('.playing-wrap .rankup').innerText({ timeout: 4000 }).catch(() => null);
    if (!/^Rank up! You are now /.test((rankUp || '').trim())) audit.violation('rank-up-line', { selector: '.rankup', measured: rankUp ? `"${rankUp}"` : 'no line', expected: 'the rank-up line under the points' });
    if (await page.locator('.modal-backdrop').count()) audit.violation('rank-up-line', { selector: '.modal-backdrop', measured: 'a window over the result', expected: 'no window opens by itself' });
    await page.waitForTimeout(700); // the score slot's entrance settles

    // 3. The button: in the ScorePanel row beside Close game, under the score line, inside the stage.
    const share = L(page, 'games.endShare').first();
    const close = L(page, 'games.endCloseGame').first();
    if (!(await share.isVisible().catch(() => false))) {
      audit.violation('share-missing', { selector: '.scorepanel-actions', measured: 'no Share result button at the end of the daily game', expected: 'Share result beside Close game (ScorePanel)' });
      await audit.shot('end');
      await audit.done();
      return;
    }
    // Button.tsx whileHover y:-2 is intentional, so measure with the pointer away from both buttons.
    const park = async () => { await page.mouse.move(0, 0); await page.waitForTimeout(300); };
    const geo = async () => page.evaluate(() => {
      // Document coordinates, as in share-all.spec.mjs: Playwright's click may scroll the page, which moves nothing in it.
      const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: +(b.top + scrollY).toFixed(1), bottom: +(b.bottom + scrollY).toFixed(1), left: +b.left.toFixed(1), right: +b.right.toFixed(1) }; };
      const row = document.querySelector('.playing-wrap .scorepanel-actions');
      const btns = row ? [...row.querySelectorAll('button')] : [];
      const label = (b) => (b.innerText || '').replace(/\s+/g, ' ').trim();
      const shareBtn = btns.find((b) => /Share result/.test(b.textContent || ''));
      const closeBtn = btns.find((b) => label(b) === 'Close game');
      const nextBtn = btns.find((b) => /^Next: \S/.test(label(b)));
      return {
        share: box(shareBtn), close: box(closeBtn), next: box(nextBtn), label: shareBtn ? label(shareBtn) : null,
        score: box(document.querySelector('.playing-wrap .scorepanel-line')),
        stage: box(document.querySelector('.stage-inner')), vw: document.documentElement.clientWidth,
      };
    });
    await park();
    const g0 = await geo();
    await audit.shot('end');
    if (!g0.close) audit.violation('end-buttons', { selector: '.scorepanel-actions', measured: 'no Close game beside Share result', expected: 'Share result and Close game in one row' });
    else if (Math.abs(g0.share.top - g0.close.top) > 1) audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `Share result top ${g0.share.top}px, Close game top ${g0.close.top}px`, expected: 'both buttons in one row' });
    if (!g0.next) audit.violation('end-buttons', { selector: '.scorepanel-actions', measured: 'no "Next: <game>" button at the end of the daily game', expected: 'one other game to play next (Rule 7.3)' });
    if (g0.score && g0.score.bottom > Math.min(g0.next?.top ?? Infinity, g0.share.top, g0.close ? g0.close.top : Infinity) + 0.5) audit.violation('score-not-above', { selector: '.scorepanel-line', measured: `score bottom ${g0.score.bottom}px > buttons top ${g0.share.top}px`, expected: 'score line above the end buttons (Rule 7.0)' });
    for (const [name, b] of [['Next', g0.next], ['Share result', g0.share], ['Close game', g0.close]]) {
      if (!b || !g0.stage) continue;
      if (b.left < g0.stage.left - 0.5 || b.right > g0.stage.right + 0.5 || b.left < 0 || b.right > g0.vw + 0.5) {
        audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `${name} spans ${b.left}–${b.right}px, stage ${g0.stage.left}–${g0.stage.right}px, viewport ${g0.vw}px`, expected: 'both end buttons inside the stage and the viewport, not clipped' });
      }
    }
    if (g0.label !== SHARE) audit.violation('share-label', { selector: '.scorepanel-actions button', measured: `reads "${g0.label}"`, expected: `"${SHARE}"` });

    // 4. Press it: Copied! and back, nothing in the row moves.
    const same = (a, b) => !!a && !!b && ['top', 'bottom', 'left', 'right'].every((k) => Math.abs(a[k] - b[k]) <= 0.5);
    await share.click();
    await page.mouse.move(0, 0); // off the button while the Copied! wait runs, so the spring settles
    const copiedSeen = await page.waitForFunction((c) => [...document.querySelectorAll('.playing-wrap .scorepanel-actions button')].some((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === c), COPIED, { timeout: 3000 }).then(() => true, () => false);
    await park();
    const g1 = await geo();
    if (copiedSeen) await audit.shot('copied');
    // the Copied! window is 1.8 s: a box read after the swap back must not pass as the Copied! box
    if (copiedSeen && g1.label !== COPIED) audit.violation('share-label', { selector: '.scorepanel-actions button', measured: `the box was read while the label reads "${g1.label}"`, expected: `"${COPIED}" when the Copied! box is measured` });
    const backSeen = await page.waitForFunction((s) => [...document.querySelectorAll('.playing-wrap .scorepanel-actions button')].some((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === s), SHARE, { timeout: 5000 }).then(() => true, () => false);
    await page.waitForTimeout(400); // the swap back settles
    await park();
    const g2 = await geo();
    if (!copiedSeen) audit.violation('share-label', { selector: '.scorepanel-actions button', measured: `after the press the label reads "${g1.label}"${desktop ? ' (navigator.share present)' : ''}`, expected: `"${COPIED}" (the copy path${desktop ? ': a desktop copies even where navigator.share exists' : ''})` });
    else if (!backSeen) audit.violation('share-label', { selector: '.scorepanel-actions button', measured: `still "${g2.label}" 5 s after the copy`, expected: `back to "${SHARE}"` });
    for (const [when, g] of [['while it reads Copied!', g1], ['after it swaps back', g2]]) {
      if (!same(g0.close, g.close)) audit.violation('share-moved', { selector: '.scorepanel-actions', measured: `Close game ${JSON.stringify(g0.close)} → ${JSON.stringify(g.close)} ${when}`, expected: 'the Share label swap never moves Close game' });
      if (!same(g0.share, g.share)) audit.violation('share-moved', { selector: '.scorepanel-actions', measured: `Share result ${JSON.stringify(g0.share)} → ${JSON.stringify(g.share)} ${when}`, expected: 'the Share button keeps its box through the label swap' });
    }

    if (desktop) {
      const sheet = await page.evaluate(() => window.__uicSheetCalls ?? 0);
      if (sheet > 0) audit.violation('share-path', { selector: 'navigator.share', measured: `the press opened the share sheet (${sheet} call(s)) on a desktop viewport`, expected: 'desktop copies to the clipboard and shows Copied!; the sheet is for phones (pointer: coarse)' });
    }

    // 5. The copied text: exactly the approved format, no answer in it.
    let clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null)).catch(() => null);
    if (clip === null) {
      clip = await page.evaluate(() => window.__uicShareClip ?? null);
      audit.metrics.push({ kind: 'note', label: 'clipboard not readable in this browser: the text handed to clipboard.writeText was checked', value: 0, unit: '', route: audit.route });
    }
    const day = await claimedDay(cap, id);
    if (!day) audit.metrics.push({ kind: 'note', label: 'daily-play day not captured: the date is checked by its format only', value: 0, unit: '', route: audit.route });
    if (clip === null) {
      audit.violation('share-text', { selector: 'navigator.clipboard', measured: 'nothing was copied', expected: 'the share text on the clipboard' });
    } else {
      const shownDay = /^Swish Quest · .+? (\d{4}-\d{2}-\d{2})/u.exec(clip)?.[1] ?? null;
      const want = await EXPECT[id](page, ctx, turns, day ?? (shownDay && DAY.test(shownDay) ? shownDay : 'YYYY-MM-DD'));
      if (!clip.includes(`${ORIGIN}${adapter.path}?s=${id}`)) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: `the link ${ORIGIN}${adapter.path}?s=${id}` });
      if (want.pattern && !want.pattern.test(clip)) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: `${want.pattern}` });
      if (want.text !== null && clip !== want.text) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: JSON.stringify(want.text) });
      const plain = normAnswer(clip);
      for (const s of want.secrets) {
        if (new RegExp(`(^|[^a-z])${escapeRe(normAnswer(s))}([^a-z]|$)`).test(plain)) {
          audit.violation('share-spoiler', { selector: 'clipboard', measured: `the share text names "${s}": ${JSON.stringify(clip)}`, expected: 'no letter of the word, no part of the secret player\'s name (spoiler-free)' });
        }
      }

      // 6. The share sheet path (touch devices only): a stub sheet gets the same text, and no Copied! is claimed.
      const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
      if (!coarse) {
        audit.metrics.push({ kind: 'note', label: `share sheet path not exercised: ${vp.id} has a fine pointer (the copy path is its only path)`, value: 0, unit: '', route: audit.route });
      } else {
        await page.evaluate(() => {
          Object.defineProperty(Navigator.prototype, 'share', { configurable: true, writable: true, value: async (data) => { window.__uicShared = data && data.text; } });
        });
        await share.click();
        const shared = await page.waitForFunction(() => window.__uicShared ?? false, null, { timeout: 3000 }).then((h) => h.jsonValue(), () => null);
        await page.waitForTimeout(500);
        await park();
        const g3 = await geo();
        if (shared !== clip) audit.violation('share-text', { selector: 'navigator.share', measured: `the share sheet got ${JSON.stringify(shared)}`, expected: `the same text as the copy: ${JSON.stringify(clip)}` });
        if (g3.label !== SHARE) audit.violation('share-label', { selector: '.scorepanel-actions button', measured: `after the share sheet the label reads "${g3.label}"`, expected: `"${SHARE}" (Copied! only after a copy)` });
      }
    }

    // 7. Close game still closes to the locked idle card.
    await close.click({ timeout: 10_000 });
    await expect(L(page, adapter.idleAfterPlay || 'games.playBtn')).toBeVisible({ timeout: 10_000 });
    await audit.console({ allow: GAMES_LOCAL_LOAD });
    await audit.done();
  } finally {
    await deleteAccountApi(page.request, fresh).catch(() => {}); // the teardown sweep catches a miss
  }
}

const visible = (id) => playableGames().some((g) => g.id === id);

test.describe(() => {
  test.skip(!visible('wordle') || !adapterFor('wordle'), 'Wordle is not a visible game with an adapter');
  test('[GM-wordle-share] NBA Wordle: shared link lands clean; Share result copies the spoiler-free grid', async ({ page, audit, cap, fiber, vp }) => {
    await shareCheck({ page, audit, cap, fiber, vp }, 'wordle');
  });
});

test.describe(() => {
  test.skip(!visible('contexto') || !adapterFor('contexto'), 'LeContexto is not a visible game with an adapter');
  test('[GM-contexto-share] LeContexto: shared link lands clean; Share result copies the guess count and closeness bar', async ({ page, audit, cap, fiber, vp }) => {
    await shareCheck({ page, audit, cap, fiber, vp }, 'contexto');
  });
});
