// Games suite: the spoiler-free "Share result" of every visible non-daily game (src/utils/shareResult.ts family
// builders, src/hooks/useShareButton.ts), one test per game: `[GM-SHARE-ALL-<game>]` for series-winner, name-logo,
// guess-mvps, starting-five, fan-favorites, tictactoe, who-are-ya, career-path and who-would-win. They all end in
// place, with the button in the ScorePanel / ScoreActions row. All 7 viewports.
// The daily Wordle and Contexto have their own check (share.spec.mjs: shared-link landing, daily lock, fresh account);
// none of that applies here: the game is opened on its plain route and played once.
//
// Each test plays the game through its adapter's `partial` plan (a mix of right and wrong),
// and at the end checks the Share result button: visible (`share-missing`); in the ScorePanel row with Play
// again and Close game; under the score line; inside the stage and the viewport (`share-layout`,
// `score-not-above`); reading `Share result` (`share-label`). Pressing it swaps the label to
// `Copied!` and back while Play again, Close game, Share result and the score line keep their boxes within 0.5px (`share-moved`). The copied text is the D5 family format for the catalogue name (`share-text`: the
// `Swish Quest · <name> <score>` header, one bar of the right length / a 3x3 grid for Tic-Tac-Toe, a blank line, the
// exact link `https://swishquest.com/<id>?s=<id>`), and with the header's name and the link removed it holds no
// letter at all (`share-spoiler`: no team, player, season, answer or question text can be in it).
//
// The share path, the init script and the box measurements (pointer parked at (0, 0), 300 ms spring settle: Button
// lifts a hovered button 2px by design) are the same as share.spec.mjs, except that boxes are in document
// coordinates (viewport rect + scroll) and the panel is scrolled into view first: the end panel sits below the fold
// on phones, where Playwright's click scrolls the page.
import { test, expect } from '../../lib/fixtures.mjs';
import { L } from '../../lib/pagemap.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { GAMES_LOCAL_LOAD, newCtx, planFor, playTurns, realUserAgent, startGame, waitOver } from '../../lib/game-driver.mjs';

test.use({ userAgent: realUserAgent });

const ORIGIN = 'https://swishquest.com';
const SHARE = 'Share result';
const COPIED = 'Copied!';
const IDS = ['series-winner', 'name-logo', 'guess-mvps', 'starting-five', 'fan-favorites', 'tictactoe', 'who-are-ya', 'career-path', 'who-would-win'];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const count = (s, ch) => Array.from(s).filter((c) => c === ch).length;

/**
 * Per family: what the played run must produce. `text` (exact) or `pattern` (RegExp) plus `check(clip)` → a problem
 * string or null. `head` = `Swish Quest · <catalogue name>`, `url` = the game's share link.
 */
const EXPECT = {
  rounds: async (page, ctx, turns, head, url) => {
    const bar = turns.map((t) => (t.correct ? '🟩' : '⬛')).join('');
    return { text: [`${head} ${turns.filter((t) => t.correct).length}/${turns.length}`, bar, '', url].join('\n') };
  },
  'who-would-win': async (page, ctx, turns, head, url) => {
    // A skipped matchup (no feedback by design) is ⬛; a vote is 🟩 with the crowd or 🟨 against it (the tallies
    // decide, so the exact squares are not known here): the score must add up from the squares.
    const pattern = new RegExp(`^${escapeRe(head)} (\\d+)/100\\n([🟩🟨⬛]{${turns.length}})\\n\\n${escapeRe(url)}$`, 'u');
    const check = (clip) => {
      const m = pattern.exec(clip);
      if (!m) return null;
      const sq = Array.from(m[2]);
      const bad = turns.findIndex((t, i) => (t.expectFeedback === false) !== (sq[i] === '⬛'));
      if (bad >= 0) return `matchup ${bad + 1}: square ${sq[bad]} for a ${turns[bad].expectFeedback === false ? 'skip' : 'vote'}`;
      const pts = 10 * count(m[2], '🟩') + 5 * count(m[2], '🟨');
      return +m[1] === pts ? null : `score ${m[1]}/100 but the squares add up to ${pts}`;
    };
    return { pattern, check };
  },
  'starting-five': async (page, ctx, turns, head, url) => boardExpect(turns, head, url, 5, null),
  'fan-favorites': async (page, ctx, turns, head, url) => {
    const slots = await page.evaluate(() => document.querySelectorAll('.playing-wrap .ff-slot').length);
    return boardExpect(turns, head, url, slots, null);
  },
  tictactoe: async (page, ctx, turns, head, url) => boardExpect(turns, head, url, 9, 3),
  'who-are-ya': async (page, ctx, turns, head, url) => guessExpect(turns, head, url, 8),
  // The cap is the round's guesses, one per career stop: the adapter reads it from the rail (ctx.state.stints).
  'career-path': async (page, ctx, turns, head, url) => guessExpect(turns, head, url, ctx.state.stints || null),
};
for (const id of ['series-winner', 'name-logo', 'guess-mvps']) EXPECT[id] = EXPECT.rounds;

/** Board family: `N/M` found (N = right turns), M squares (in lines of `columns`), one 🟩 per found slot. */
function boardExpect(turns, head, url, slots, columns) {
  const n = Math.min(turns.filter((t) => t.correct).length, slots);
  const per = columns || slots;
  const lines = Array.from({ length: Math.ceil(slots / per) }, (_, i) => `[🟩⬛]{${Math.min(per, slots - i * per)}}`).join('\\n');
  const pattern = new RegExp(`^${escapeRe(head)} ${n}/${slots}\\n${lines}\\n\\n${escapeRe(url)}$`, 'u');
  const check = (clip) => (pattern.test(clip) && count(clip, '🟩') !== n ? `${count(clip, '🟩')} 🟩 for ${n} found` : null);
  return { pattern, check };
}

/** Guess family: `N/<cap>` guesses used (N = wrong + 1) on a win, `X/<cap>` on a loss; ⬛ per wrong guess, 🟩 on a win. */
function guessExpect(turns, head, url, cap) {
  const won = turns.some((t) => t.correct);
  const wrong = turns.filter((t) => !t.correct).length;
  const bar = '⬛'.repeat(wrong) + (won ? '🟩' : '');
  if (cap) return { text: [`${head} ${won ? wrong + 1 : 'X'}/${cap}`, bar, '', url].join('\n') };
  return { pattern: new RegExp(`^${escapeRe(head)} ${won ? wrong + 1 : 'X'}/\\d+\\n${escapeRe(bar)}\\n\\n${escapeRe(url)}$`, 'u') };
}

async function shareAllCheck({ page, audit, cap, fiber, vp }, id, name) {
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

  // 1. Open the game and play it to the end (adapter's partial plan).
  await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
  await startGame(page);
  const { turns, over: ended } = await playTurns(page, adapter, ctx, { plan: planFor(adapter, 'partial') });
  const over = ended || (await waitOver(page, adapter));
  if (!over) {
    audit.violation('never-ended', { selector: id, measured: `still playing after ${turns.length} turns`, expected: 'the game ends' });
    await audit.done();
    return;
  }
  await page.locator('.playing-wrap .rankup').waitFor({ timeout: 2500 }).catch(() => {}); // a rank up adds its line under the points
  await page.waitForTimeout(700); // the end entrance (EndSequence / Stage cross-fade) settles

  // 2. The button: with Play again and Close game, under the score line, inside the stage.
  const share = page.locator(".stage-inner button:not(.exit-link):has-text('Share result')").first();
  if (!(await share.isVisible().catch(() => false))) {
    audit.violation('share-missing', { selector: '.scorepanel-actions', measured: `no Share result button at the end of ${name}`, expected: 'Share result left of Play again (ScorePanel row)' });
    await audit.shot('end');
    await audit.done();
    return;
  }
  const park = async () => { await page.mouse.move(0, 0); await page.waitForTimeout(300); };
  // Bring the end panel into view before the first measurement, so the press itself needs no scroll.
  await share.scrollIntoViewIfNeeded().catch(() => {});
  const geo = async () => page.evaluate(() => {
    const vis = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
    // Document coordinates (viewport rect + scroll): a click on a button below the fold, or one a fixed element
    // overlaps, makes Playwright scroll the page first, which moves every viewport rect by the same offset without
    // anything in the layout moving. Only a real shift of the end panel changes these.
    const sx = window.scrollX, sy = window.scrollY;
    const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: +(b.top + sy).toFixed(1), bottom: +(b.bottom + sy).toFixed(1), left: +(b.left + sx).toFixed(1), right: +(b.right + sx).toFixed(1) }; };
    const inner = document.querySelector('.stage-inner');
    const label = (b) => (b.innerText || '').replace(/\s+/g, ' ').trim();
    const btns = inner ? [...inner.querySelectorAll('button:not(.exit-link)')].filter(vis) : [];
    const shareBtn = btns.find((b) => /Share result/.test(b.textContent || ''));
    const score = [...document.querySelectorAll('.playing-wrap .scorepanel-line')].find(vis) || null;
    return {
      share: box(shareBtn), label: shareBtn ? label(shareBtn) : null,
      close: box(btns.find((b) => label(b) === 'Close game')), again: box(btns.find((b) => label(b) === 'Play again')),
      score: box(score), stage: box(inner), vw: document.documentElement.clientWidth, sx,
    };
  });
  await park();
  const g0 = await geo();
  await audit.shot('end');
  if (!g0.close || !g0.again) {
    audit.violation('end-buttons', { selector: '.stage-inner', measured: `missing ${[!g0.again && 'Play again', !g0.close && 'Close game'].filter(Boolean).join(' + ')} beside Share result`, expected: 'Share result, Play again and Close game at the end' });
  } else {
    for (const [nm, b] of [['Play again', g0.again], ['Close game', g0.close]]) {
      if (Math.abs(g0.share.top - b.top) > 1) audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `Share result top ${g0.share.top}px, ${nm} top ${b.top}px`, expected: 'Share result, Play again and Close game on one row' });
    }
    // "Make button play again centred not left" (owner, 2026-12-25).
    if (!(g0.share.right <= g0.again.left + 0.5 && g0.again.right <= g0.close.left + 0.5)) audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `Share result ${g0.share.left}–${g0.share.right}, Play again ${g0.again.left}–${g0.again.right}, Close game ${g0.close.left}–${g0.close.right}`, expected: 'Play again between Share result and Close game' });
    const off = g0.stage ? Math.abs((g0.again.left + g0.again.right) / 2 - (g0.stage.left + g0.stage.right) / 2) : 0;
    if (off > 1) audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `Play again ${off.toFixed(1)}px off the centre line of the game`, expected: 'Play again on the centre line (within 1px)' });
  }
  const top = Math.min(...[g0.share, g0.again, g0.close].filter(Boolean).map((b) => b.top));
  if (!g0.score) audit.violation('end-score', { selector: '.scorepanel-line', measured: 'no visible score line', expected: 'score line above the end buttons (Rule 7.0)' });
  else if (g0.score.bottom > top + 0.5) audit.violation('score-not-above', { selector: '.scorepanel-line', measured: `score bottom ${g0.score.bottom}px > buttons top ${top}px`, expected: 'score line above the end buttons (Rule 7.0)' });
  for (const [nm, b] of [['Share result', g0.share], ['Play again', g0.again], ['Close game', g0.close]]) {
    if (!b || !g0.stage) continue;
    if (b.left < g0.stage.left - 0.5 || b.right > g0.stage.right + 0.5 || b.left - g0.sx < 0 || b.right - g0.sx > g0.vw + 0.5) {
      audit.violation('share-layout', { selector: '.scorepanel-actions', measured: `${nm} spans ${b.left}–${b.right}px, stage ${g0.stage.left}–${g0.stage.right}px, viewport ${g0.vw}px`, expected: 'every end button inside the stage and the viewport, not clipped' });
    }
  }
  if (g0.label !== SHARE) audit.violation('share-label', { selector: 'Share result button', measured: `reads "${g0.label}"`, expected: `"${SHARE}"` });

  // 3. Press it: Copied! and back, nothing at the end moves.
  const same = (a, b) => (!a && !b) || (!!a && !!b && ['top', 'bottom', 'left', 'right'].every((k) => Math.abs(a[k] - b[k]) <= 0.5));
  const labelIs = (want) => page.waitForFunction((w) => [...document.querySelectorAll('.stage-inner button:not(.exit-link)')].some((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === w), want, { timeout: want === COPIED ? 3000 : 5000 }).then(() => true, () => false);
  await share.click();
  await page.mouse.move(0, 0);
  const copiedSeen = await labelIs(COPIED);
  await park();
  const g1 = await geo();
  if (copiedSeen) await audit.shot('copied');
  if (copiedSeen && g1.label !== COPIED) audit.violation('share-label', { selector: 'Share result button', measured: `the box was read while the label reads "${g1.label}"`, expected: `"${COPIED}" when the Copied! box is measured` });
  const backSeen = await labelIs(SHARE);
  await page.waitForTimeout(400);
  await park();
  const g2 = await geo();
  if (!copiedSeen) audit.violation('share-label', { selector: 'Share result button', measured: `after the press the label reads "${g1.label}"${desktop ? ' (navigator.share present)' : ''}`, expected: `"${COPIED}" (the copy path)` });
  else if (!backSeen) audit.violation('share-label', { selector: 'Share result button', measured: `still "${g2.label}" 5 s after the copy`, expected: `back to "${SHARE}"` });
  for (const [when, g] of [['while it reads Copied!', g1], ['after it swaps back', g2]]) {
    for (const k of ['share', 'again', 'close', 'score']) {
      if (!same(g0[k], g[k])) audit.violation('share-moved', { selector: '.scorepanel', measured: `${k} ${JSON.stringify(g0[k])} → ${JSON.stringify(g[k])} ${when}`, expected: 'the Share label swap moves nothing at the end' });
    }
  }
  if (desktop) {
    const sheet = await page.evaluate(() => window.__uicSheetCalls ?? 0);
    if (sheet > 0) audit.violation('share-path', { selector: 'navigator.share', measured: `the press opened the share sheet (${sheet} call(s)) on a desktop viewport`, expected: 'desktop copies to the clipboard and shows Copied!' });
  }

  // 4. The copied text: the family format, and no letter outside the header's name and the link.
  let clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null)).catch(() => null);
  if (clip === null) {
    clip = await page.evaluate(() => window.__uicShareClip ?? null);
    audit.metrics.push({ kind: 'note', label: 'clipboard not readable in this browser: the text handed to clipboard.writeText was checked', value: 0, unit: '', route: audit.route });
  }
  if (clip === null) {
    audit.violation('share-text', { selector: 'navigator.clipboard', measured: 'nothing was copied', expected: 'the share text on the clipboard' });
  } else {
    const head = `Swish Quest · ${name}`;
    // Series Winner's link also names the round just played (`r`, `b` = right picks): GM-SHARE-FRIEND-series-winner.
    const right = turns.filter((t) => t.correct).length;
    const round = id === 'series-winner' ? new RegExp(`&r=[0-9a-z]{30}&b=${right}$`).exec(clip)?.[0] ?? '&r=<round>' : '';
    const url = `${ORIGIN}/${id}?s=${id}${round}`;
    const want = await EXPECT[id](page, ctx, turns, head, url);
    if (!clip.startsWith(`${head} `)) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: `the header "${head} <score>" (the catalogue name)` });
    if (!clip.endsWith(`\n\n${url}`)) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: `a blank line, then exactly ${url}` });
    if (want.text && clip !== want.text) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: JSON.stringify(want.text) });
    if (want.pattern && !want.pattern.test(clip)) audit.violation('share-text', { selector: 'clipboard', measured: JSON.stringify(clip), expected: `${want.pattern}` });
    const why = want.check ? want.check(clip) : null;
    if (why) audit.violation('share-text', { selector: 'clipboard', measured: `${why}: ${JSON.stringify(clip)}`, expected: 'the squares match the played run' });
    const rest = clip.replace(head, '').replace(url, '');
    if (!/^[0-9X/ 🟩🟨⬛\n]*$/u.test(rest)) {
      audit.violation('share-spoiler', { selector: 'clipboard', measured: `outside the header's name and the link the text holds ${JSON.stringify(rest)}`, expected: 'only the score and the squares: no team, player, season, answer or question (spoiler-free)' });
    }
  }

  // 5. Close game still closes to the idle card.
  await page.locator(".stage-inner button:not(.exit-link):has-text('Close game')").first().click({ timeout: 10_000 });
  await expect(L(page, adapter.idleAfterPlay || 'games.playBtn')).toBeVisible({ timeout: 10_000 });
  await audit.console({ allow: GAMES_LOCAL_LOAD });
  await audit.done();
}

for (const id of IDS) {
  const g = playableGames().find((x) => x.id === id);
  const name = g ? g.name : id;
  test.describe(() => {
    test.skip(!g || !adapterFor(id), `${id} is not a visible game with an adapter`);
    // @catalog-family GM-SHARE-ALL-<game>
    test(`[GM-SHARE-ALL-${id}] ${name}: Share result copies the spoiler-free score and squares`, async ({ page, audit, cap, fiber, vp }) => {
      await shareAllCheck({ page, audit, cap, fiber, vp }, id, name);
    });
  });
}

// A shared result opens the same round for a friend (src/utils/friendRound.ts), who sees both scores and earns nothing.
test('[GM-SHARE-FRIEND-series-winner] A shared Series Winner result opens the same round for a friend', async ({ page, audit, cap, fiber, vp }) => {
  test.setTimeout(240_000);
  const adapter = adapterFor('series-winner');
  const copyOnly = () => {
    delete Navigator.prototype.share;
    navigator.clipboard.writeText = async (t) => { window.__uicShareClip = String(t); };
  };
  const rounds = (p) => p.locator('.recap-row').evaluateAll((rows) => rows.map((r) => `${r.querySelector('.recap-question').textContent}|${r.querySelector('.recap-answer').lastChild.textContent}`));
  const play = async (plan) => {
    const ctx = newCtx({ cap, fiber, vp, audit }, 'share');
    await startGame(page);
    const { turns } = await playTurns(page, adapter, ctx, { plan: planFor(adapter, plan) });
    await page.locator('.scorepanel').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(700);
    return turns.filter((t) => t.correct).length;
  };
  await page.context().addInitScript(copyOnly);
  await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
  const senderRight = await play('partial');
  const senderRounds = await rounds(page);
  await page.locator(".stage-inner button:has-text('Share result')").first().click();
  const link = await page.waitForFunction(() => window.__uicShareClip?.split('\n').pop()).then((h) => h.jsonValue());

  // The friend's browser: nothing of the sender's is left (the same page, so the suite's capture keeps working).
  await page.context().clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  const logged = page.waitForRequest((r) => r.url().includes('/trivia/log-session/') && r.postDataJSON()?.mode === 'challenge', { timeout: 120_000 });
  await audit.goto(link.replace(ORIGIN, ''), { waitFor: '.idle-friend' });
  await audit.shot('friend-idle');
  await expect(page.locator('.idle-friend')).toContainText(`${senderRight} of 5`);
  await expect(page.locator('.idle-diff')).toHaveCount(0);
  const right = await play('perfect');
  await audit.shot('friend-end');
  expect(await rounds(page), 'the friend plays the same series in the same order').toEqual(senderRounds);
  await expect(page.locator('.scorepanel-duel .scorepanel-line')).toHaveCount(2);
  await expect(page.locator('.scorepanel-verdict')).toHaveText(right > senderRight ? 'You beat your friend!' : "It's a tie with your friend.");
  await logged;
  expect(new URL(page.url()).search, 'a finished round leaves the address').toBe('');
  await audit.console({ allow: GAMES_LOCAL_LOAD });
  await audit.done();
});
