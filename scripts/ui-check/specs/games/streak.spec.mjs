// Games suite: the daily streak line for guests (src/utils/guestStreak.ts, localStorage `sq:daily-streak` =
// {"day":"YYYY-MM-DD","count":N}), shown as `N day(s) in a row` (src/components/DailyStreakLine.tsx, `.dstreak-end`) on
// the daily game's end panel and on its locked idle screen, and as the home page's one-line "N day(s) in a row. Today's
// <Wordle|LeContexto> is still open." (`.dstreak-home`, src/views/Landpage.tsx) while a daily is unplayed and the
// streak is above 0.
// `[GM-streak-first]` (core viewports), `[GM-streak-seeded]` and `[GM-streak-blocked]` (all 7 viewports).
//
// Every test is a brand-new guest context: a new device id (so the once-a-day lock is its own) and empty storage. A guest's
// Wordle play is throttled per IP (20/h, wordle-play), so both playing checks run on the core viewports only
// (3 + 3 plays, plus GM-SHELL-01's 7); the other viewports of the seeded check measure the home line without a play.
//
// The seed is written by an init script only while the key is absent, so a reload after the play keeps the stored
// result instead of seeding again. Yesterday is the Paris day (Europe/Paris), the app's day boundary.
import { test, expect } from '../../lib/fixtures.mjs';
import { L } from '../../lib/pagemap.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { GAMES_LOCAL_LOAD, newCtx, planFor, playTurns, realUserAgent, startGame, waitOver } from '../../lib/game-driver.mjs';

test.use({ persona: 'guest', userAgent: realUserAgent });

const KEY = 'sq:daily-streak';
const END = '.playing-wrap .scorepanel .dstreak-end';
const LOCKED = '.stage-col .idle .dstreak-end';
const HOME = '.hero .dstreak-home';
const THROTTLED_GUEST = 'a guest Wordle play is throttled per IP (20/h): core viewports only';

/** The Paris calendar day `offset` days from today, as the app writes it (YYYY-MM-DD). */
function parisDay(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = parts.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/** Seed the stored streak before the first load; later loads keep whatever the app wrote since. */
const seed = (page, value) => page.context().addInitScript(([key, v]) => {
  try { if (localStorage.getItem(key) === null) localStorage.setItem(key, v); } catch { /* storage unavailable */ }
}, [KEY, JSON.stringify(value)]);

/** The visible text of a streak line, whitespace collapsed; null when there is no such node. */
const lineText = (page, selector) => page.evaluate((s) => {
  const el = document.querySelector(s);
  return el ? (el.innerText || '').replace(/\s+/g, ' ').trim() : null;
}, selector);

/** Wait for the line to read exactly `text` (the number swaps in), true when it did within the timeout. */
const reads = (page, selector, text, timeout = 15_000) => page.waitForFunction(([s, t]) => {
  const el = document.querySelector(s);
  return !!el && (el.innerText || '').replace(/\s+/g, ' ').trim() === t;
}, [selector, text], { timeout }).then(() => true, () => false);

/** One row, inside the viewport: a line box no taller than a single text line and no horizontal overflow. */
async function checkOneRow(audit, page, selector, what, maxHeight) {
  const m = await page.evaluate(([s]) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    // The text row: the box minus its own padding (the home line carries 16px of top padding as its gap).
    const cs = getComputedStyle(el);
    const row = b.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    return { height: +row.toFixed(1), left: +b.left.toFixed(1), right: +b.right.toFixed(1), vw: document.documentElement.clientWidth, over: el.scrollWidth - el.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  }, [selector]);
  if (!m) return;
  if (m.height > maxHeight) audit.violation('streak-wrap', { selector, measured: `${what} is ${m.height}px tall (padding excluded)`, expected: `one row (at most ${maxHeight}px)` });
  if (m.left < -0.5 || m.right > m.vw + 0.5 || m.over > 1 || m.page > 1) {
    audit.violation('streak-wrap', { selector, measured: `${what} spans ${m.left}–${m.right}px of ${m.vw}px (own overflow ${m.over}px, page overflow ${m.page}px)`, expected: 'the line stays inside the viewport with no horizontal scroll' });
  }
}

/** The home page's line for a count and the daily still open. */
const homeLine = (count, daily) => `${count} ${count === 1 ? 'day' : 'days'} in a row. Today's ${daily} is still open.`;

/** Loads / and checks that its line reads `count` days and names `daily`, on one row. */
async function checkHome({ page, audit }, count, daily, when) {
  await audit.goto('/', { waitFor: '.hero' });
  const text = homeLine(count, daily);
  if (await reads(page, HOME, text)) await checkOneRow(audit, page, HOME, 'the home streak line', 24);
  else audit.violation('streak-home', { selector: HOME, measured: `${when} the home line reads ${JSON.stringify(await lineText(page, HOME))}`, expected: JSON.stringify(text) });
}

/** Opens /wordle, plays the daily to a win (score above 0) and waits for the in-place end panel. */
async function playWordle({ page, audit, cap, fiber, vp }) {
  const adapter = adapterFor('wordle');
  const ctx = newCtx({ cap, fiber, vp, audit }, 'streak');
  await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
  await startGame(page);
  const { over: ended } = await playTurns(page, adapter, ctx, { plan: planFor(adapter, 'perfect') });
  const over = ended || (await waitOver(page, adapter));
  if (!over) {
    audit.violation('never-ended', { selector: 'wordle', measured: 'still playing after the plan', expected: 'the game ends' });
    return false;
  }
  await page.waitForSelector('.playing-wrap .scorepanel', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(700); // the score slot's entrance settles
  return true;
}

/** The end panel shows `text` as one row; the locked screen after a reload shows it too. */
async function checkEndAndLocked({ page, audit }, text, adapter) {
  const atEnd = await reads(page, END, text);
  if (!atEnd) audit.violation('streak-end', { selector: END, measured: `the end panel line reads ${JSON.stringify(await lineText(page, END))}`, expected: JSON.stringify(text) });
  else await checkOneRow(audit, page, END, 'the end-panel streak line', 24);
  await audit.shot('end');

  await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
  try {
    await expect(L(page, 'games.idleNote')).toBeVisible({ timeout: 10_000 });
  } catch (e) {
    audit.violation('daily-lock', { selector: '.stage-col .idle', measured: `after the play: ${String(e.message).split('\n')[0]}`, expected: 'the locked idle card (next-play countdown)' });
  }
  const locked = await reads(page, LOCKED, text);
  if (!locked) audit.violation('streak-locked', { selector: LOCKED, measured: `the locked screen line reads ${JSON.stringify(await lineText(page, LOCKED))}`, expected: JSON.stringify(text) });
  else await checkOneRow(audit, page, LOCKED, 'the locked-screen streak line', 24);
  await audit.shot('locked');
}

const visible = (id) => playableGames().some((g) => g.id === id);

test.describe(() => {
  test.skip(!visible('wordle') || !adapterFor('wordle'), 'Wordle is not a visible game with an adapter');

  test('[GM-streak-first] a guest who finishes today\'s Wordle sees `1 day in a row`, also after a reload', async ({ page, audit, cap, fiber, vp }) => {
    test.skip(!vp.core, THROTTLED_GUEST);
    test.setTimeout(240_000);
    const adapter = adapterFor('wordle');

    // No stored streak: the home page has no line and the idle screen no counter.
    await audit.goto('/', { waitFor: '.hero' });
    await page.waitForTimeout(1500); // the daily status calls answer
    if ((await page.locator(HOME).count()) > 0) audit.violation('streak-home', { selector: HOME, measured: 'a "still open" line with no stored streak', expected: 'no node while the count is 0' });
    await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
    if ((await page.locator(`${LOCKED}, .dstreak-end`).count()) > 0) audit.violation('streak-end', { selector: '.dstreak-end', measured: 'a counter before any play', expected: 'no node while the count is 0' });

    if (await playWordle({ page, audit, cap, fiber, vp })) {
      await checkEndAndLocked({ page, audit }, '1 day in a row', adapter);
      await checkHome({ page, audit }, 1, 'LeContexto', 'after a first Wordle'); // one day: "1 day", not "1 days"
      await audit.shot('home-after');
    }
    await audit.console({ allow: GAMES_LOCAL_LOAD });
    await audit.done();
  });

  test('[GM-streak-seeded] yesterday + 3 becomes `4 days in a row` (core vps); the home line gives the count and the daily still open', async ({ page, audit, cap, fiber, vp }) => {
    test.setTimeout(300_000);
    const adapter = adapterFor('wordle');
    const plays = vp.core; // a guest play is throttled per IP: the other viewports only measure the home line
    await seed(page, { day: parisDay(-1), count: 3 });

    // Before the play: one plain line gives the streak and names today's open daily (Wordle comes first), on one row.
    await checkHome({ page, audit }, 3, 'Wordle', 'with an unplayed daily and a stored streak of 3');
    await audit.shot('home');

    if (plays && (await playWordle({ page, audit, cap, fiber, vp }))) {
      await checkEndAndLocked({ page, audit }, '4 days in a row', adapter);

      // After the play: Wordle is locked, so the line names the other daily that is still open (it is gone only
      // when both are played). Reached through a fresh load of the home page, as a player returns to it.
      await checkHome({ page, audit }, 4, 'LeContexto', 'after playing Wordle (Contexto is not played)');
      await audit.shot('home-after');
    }

    // The longest line there is (three wide digits, the longer name) still fits on one row, on every viewport. Wordle's
    // status is answered as played (the other viewports did not play it); the rest of the answer is the backend's own.
    await page.route('**/trivia/wordle/daily-status/**', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), locked: true } });
    });
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify({ day: parisDay(0), count: 888 })]);
    await checkHome({ page, audit }, 888, 'LeContexto', 'with a three-digit streak and Wordle played');
    await audit.shot('home-longest');

    // The same played day with an unfinished board saved for it (utils/dailyResume.ts) can still be finished, so
    // Wordle counts as open again. The day is the server's, as the app reads it.
    await page.evaluate(([key, board]) => localStorage.setItem(key, board), ['nba-mg:daily-board:wordle', JSON.stringify({ game: 'wordle', day: parisDay(0), qid: 'XXXXX', guesses: [] })]);
    await checkHome({ page, audit }, 888, 'Wordle', 'with an unfinished Wordle board saved for today');
    await audit.console({ allow: GAMES_LOCAL_LOAD });
    await audit.done();
  });
});

test('[GM-streak-blocked] with browser storage blocked, / and /wordle render with no counter and no console error', async ({ page, audit }) => {
  test.setTimeout(120_000);
  await seed(page, { day: parisDay(-1), count: 3 }); // written before the block below, so it sits in storage and the app still cannot read it
  await page.context().addInitScript(() => {
    const blocked = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
    try {
      for (const m of ['getItem', 'setItem', 'removeItem']) Storage.prototype[m] = blocked;
    } catch { /* not patchable: the check says so below */ }
  });
  await audit.goto('/', { waitFor: '.hero' });
  await page.waitForTimeout(1500); // the daily status calls answer
  if ((await page.locator('.hero').count()) === 0) audit.violation('streak-blocked', { selector: '.hero', measured: 'the home page did not render', expected: 'the page renders with storage blocked' });
  if ((await page.locator(HOME).count()) > 0) audit.violation('streak-home', { selector: HOME, measured: 'a "still open" line with storage blocked', expected: 'no counter without storage' });
  await audit.shot('home-blocked');

  await audit.goto('/wordle', { waitFor: '.stage-col .idle' });
  await page.waitForTimeout(500);
  if ((await page.locator('.dstreak-end, .dstreak-home').count()) > 0) audit.violation('streak-end', { selector: '.dstreak-end', measured: 'a counter on /wordle with storage blocked', expected: 'no node without storage' });
  await audit.shot('wordle-blocked');
  await audit.console({ allow: GAMES_LOCAL_LOAD });
  await audit.done();
});
