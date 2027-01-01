// Playing an online round with the single-player game adapters (games/<id>.mjs), for the multiplayer suite.
//
// Online, OnlineMatch renders the same game renderer (renderGame(..., multiplayer: true)) inside
// `.stage-inner .om-stage--play` instead of MiniGame's `.playing-wrap`, and without MiniGame's feedback slot: a
// SubmitGuessPopup falls back to its inline overlay (a 0-height relative div → an absolute, pointer-events:none row →
// the popup span) inside the renderer. The adapters address the solo shell (`.playing-wrap …`, `.feedback-slot > *`,
// about 100 places), so the online driver hands them a VIEW of the page (onlinePage) that maps those two scopes to
// the online ones in every selector, in-page function source and string argument it passes through. The adapters run
// unchanged; their `ctx.online` is true, `ctx.pool` reads the socket frames (lib/mp-pool.mjs), and the few online
// differences live in the adapter itself (helpers shellIsOver / payloads; wordle's word; tictactoe's `online` duel).
import { expect } from '@playwright/test';
import { fiberReader } from './fiber.mjs';
import { L } from './pagemap.mjs';
import { TTT_ONLINE } from '../../../src/utils/gameScoring.ts';
import { checkTurns, expectedScore, newCtx, planFor, playTurns, waitOver } from './game-driver.mjs';
import { framePool } from './mp-pool.mjs';
import { NOTICE, STAGE_BOX, both, checkWaiting, demoteMpLoaf, sleep, waitState } from './mp.mjs';

/** The popup span of SubmitGuessPopup's inline fallback (no FeedbackSlotContext online). */
export const ONLINE_FEEDBACK = '.stage-inner .om-stage--play div[style*="pointer-events: none"] > span.font-accent';
const MAP = [
  ['.feedback-slot > *', ONLINE_FEEDBACK],
  ['.feedback-slot', '.stage-inner .om-stage--play div[style*="pointer-events: none"]'],
  ['.playing-wrap', '.stage-inner .om-stage--play'],
];
const rewrite = (s) => MAP.reduce((acc, [from, to]) => acc.split(from).join(to), s);
const rewriteArg = (v) => {
  if (typeof v === 'string') return rewrite(v);
  if (Array.isArray(v)) return v.map(rewriteArg);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewriteArg(x)]));
  return v;
};
const fnCache = new WeakMap();
/** An in-page function with the selectors in its source mapped (it runs in the page: it can close over nothing). */
const rewriteFn = (fn) => {
  if (typeof fn === 'string') return rewrite(fn);
  if (typeof fn !== 'function') return fn;
  if (fnCache.has(fn)) return fnCache.get(fn);
  const src = fn.toString();
  const out = rewrite(src);
  const mapped = out === src ? fn : (0, eval)(`(${out})`);
  fnCache.set(fn, mapped);
  return mapped;
};

/** A Locator whose chained locator() / first / last / nth / filter / and / or stay mapped (MAP), and whose evaluate* map their source. */
const LOC_CHAIN = new Set(['first', 'last', 'nth', 'filter', 'and', 'or']);
function onlineLocator(loc) {
  return new Proxy(loc, {
    get(target, prop) {
      if (prop === 'locator') return (sel, opts) => onlineLocator(target.locator(typeof sel === 'string' ? rewrite(sel) : sel, opts));
      if (LOC_CHAIN.has(prop)) return (...args) => onlineLocator(target[prop](...args));
      if (prop === 'evaluate' || prop === 'evaluateAll') return (fn, arg, opts) => target[prop](rewriteFn(fn), rewriteArg(arg), opts);
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/**
 * The page as an adapter sees it online: locator / evaluate / waitForFunction / waitForSelector / $eval / $$eval map the solo
 * shell's scopes to the online ones (MAP); `uicOnline` is true (helpers shellIsOver); everything else is the page. The
 * locators it returns are wrapped too (onlineLocator), so a chained `.locator('.playing-wrap …')` is mapped as well.
 */
export function onlinePage(page) {
  return new Proxy(page, {
    get(target, prop) {
      if (prop === 'uicOnline') return true;
      if (prop === 'locator') return (sel, opts) => onlineLocator(target.locator(rewrite(sel), opts));
      if (prop === 'evaluate' || prop === 'waitForFunction') return (fn, arg, opts) => target[prop](rewriteFn(fn), rewriteArg(arg), opts);
      if (prop === 'waitForSelector') return (sel, opts) => target.waitForSelector(rewrite(sel), opts);
      if (prop === '$eval' || prop === '$$eval') return (sel, fn, arg) => target[prop](rewrite(sel), rewriteFn(fn), rewriteArg(arg));
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** Adapter context for one player of an online round: socket-frame pool, fiber through the online view. */
export function onlineCtx(p, scenario) {
  const pg = onlinePage(p.page);
  const ctx = newCtx({ cap: p.cap, fiber: fiberReader(pg), vp: p.vp, audit: p.audit }, scenario, { online: true, pool: framePool(p.cap) });
  return { pg, ctx };
}

/** The scenario a player gives in a full match: the host `perfect`; the joiner `wrong`, or `giveup` for a game whose only loss path it is. */
export function lossScenario(adapter) {
  if (adapter.scenarios.wrong === true) return 'wrong';
  if (adapter.scenarios.giveup === true && adapter.giveUp) return 'giveup';
  return null;
}

/**
 * One player plays the whole online round with the adapter (`scenario`), inside audit.motion (snap / CLS on the stage;
 * `loaf` demoted to a note like the games suite's parallel pass), then the per-turn feedback presence (Rule 6.1; the copy
 * and colour rules belong to the games suite). → { turns, over, ctx, expected }
 */
export async function playOnline(p, adapter, scenario, { tag = '' } = {}) {
  const { pg, ctx } = onlineCtx(p, scenario);
  await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: 30_000 });
  await p.page.waitForTimeout(900); // the playing screen's entrance (OnlineMatch swap 0.34 s) and the renderer's first round
  await p.audit.layout({ scope: 'section.stage-col' });
  await p.audit.shot(`${tag}playing`);
  await p.page.evaluate(watchHold);
  let result = { turns: [], over: false };
  const plan = planFor(adapter, scenario);
  const added = await p.audit.motion(async () => {
    if (scenario === 'giveup') {
      result = await playTurns(pg, adapter, ctx, { plan, stopAfter: adapter.giveUpAfter ?? 1, onFirstFeedback: () => p.audit.shot(`${tag}feedback`) });
      if (!result.over) { await adapter.giveUp(pg, ctx); result.over = await waitOver(pg, adapter, 20_000); }
    } else {
      result = await playTurns(pg, adapter, ctx, { plan, onFirstFeedback: () => p.audit.shot(`${tag}feedback`) });
    }
  }, { watch: STAGE_BOX, settleMs: 800 });
  demoteMpLoaf(p.audit, added);
  await checkTurns(p.audit, adapter, result.turns, { scenario, copyRules: false });
  if (!result.over) p.audit.violation('never-ended', { selector: adapter.id, measured: `still playing after ${result.turns.length} turns`, expected: 'the online round ends and the score goes to the match' });
  if (ctx.state.sources) p.audit.metrics.push({ kind: 'note', label: 'answer source', value: JSON.stringify(ctx.state.sources), unit: '', route: p.audit.route });
  return { ...result, ctx, expected: expectedScore(adapter, result.turns, ctx) };
}

/**
 * A whole round of a non-turn game: the host plays it to the end first (then the waiting screen is checked), then the
 * joiner. `counts` (a series): what a score is shown as while the host waits. → { h, j } (each playOnline's result; `expected`
 * is the score the answers should give, `clock` the time its clock stopped on).
 */
export async function playBoth(pair, adapter, { host = 'perfect', joiner = lossScenario(adapter), tag = '', counts = (score) => score } = {}) {
  const h = await playOnline(pair.host, adapter, host, { tag });
  await waitDone(pair.host);
  h.clock = await checkHold(pair.host, adapter, h, tag);
  await checkWaiting(pair, counts(h.expected), { tag });
  await pair.host.page.evaluate(watchFinished);
  const j = await playOnline(pair.joiner, adapter, joiner, { tag });
  await waitDone(pair.joiner);
  j.clock = await checkHold(pair.joiner, adapter, j, tag);
  await both(pair, (p) => waitState(p, 'results', 15_000));
  await checkFinishedSeen(pair.host, tag);
  await checkStraight(pair.joiner);
  return { h, j };
}

/** How long "Finished" stands at the last opponent on the waiting screen before the result (MP-23, FINISHED_SHOWN_MS in
 *  src/utils/onlineWire.ts), and the least asserted here. */
const FINISHED_SHOWN_MS = 1500;
const FINISHED_FLOOR_MS = 1300;

/** In-page, on the waiting screen: from when the opponent's chip is "Finished" until that screen starts to fade. */
function watchFinished() {
  if (window.__mpFinished) window.__mpFinished.stop = true;
  const f = (window.__mpFinished = { first: null, last: null, stop: false });
  const tick = () => {
    const now = performance.now(), stage = [...document.querySelectorAll('.stage-inner .om-stage')].pop();
    if (stage?.querySelector('.om-yourscore') && getComputedStyle(stage).opacity === '1' && document.querySelector('.stage-inner .om-playbar .om-chip.is-finished')) { f.first ??= now; f.last = now; }
    else if (f.first !== null) f.stop = true;
    if (!f.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Whoever finishes last goes from the finished board straight to the result, never by the waiting screen (MP-23). */
async function checkStraight(p) {
  if (await p.page.evaluate(() => window.__mpHold.waited)) p.audit.violation('waiting', { selector: '.om-yourscore', measured: 'the last one to finish got the waiting screen', expected: 'from the finished board straight to the result' });
}

/** Whoever waited saw the other one finish before the result came (MP-23). */
async function checkFinishedSeen(p, tag) {
  const ms = await p.page.evaluate(() => { const f = window.__mpFinished; f.stop = true; return f.first === null ? 0 : Math.round(f.last - f.first); });
  p.audit.metrics.push({ kind: 'note', label: `${tag}the opponent's "Finished" on the waiting screen`, value: ms, unit: 'ms', route: p.audit.route });
  if (ms < FINISHED_FLOOR_MS) p.audit.violation('waiting', { selector: '.om-chip', measured: ms ? `"Finished" stood ${ms} ms before the result` : 'the result came without the opponent turning "Finished"', expected: `about ${FINISHED_SHOWN_MS} ms, at least ${FINISHED_FLOOR_MS}` });
}

/** How long the finished board stays before any score screen (MP-23, src/utils/onlineWire.ts), and the floor asserted here (a
 *  first frame may be late on a busy machine). */
const BOARD_HOLD_MS = 2000;
const HOLD_FLOOR_MS = 1600;

/** The games without a score panel of their own on the finished board: Series Winner keeps its running score over the board, the
 *  duel has none (its points come with the result). */
const NO_PANEL = ['series-winner', 'tictactoe'];

/** In-page: record the finished board on every frame while it is held: how long, the points on it, every time its clock showed
 *  and Wordle's missed word. */
function watchHold() {
  if (window.__mpHold) window.__mpHold.stop = true;
  const h = (window.__mpHold = { first: null, last: null, points: null, panel: false, clocks: [], bare: 0, beside: [], waited: false, word: null, stop: false });
  const tick = () => {
    const board = document.querySelector('.stage-inner .om-stage--play .om-board.is-held');
    if (board) {
      const now = performance.now();
      if (h.first === null) h.first = now;
      h.last = now;
      const final = board.querySelector('.scorepanel-num'), row = board.querySelector('.gf-status .gf-score-value');
      if (final) h.panel = true;
      if (final || (row && !h.panel)) h.points = Number((final ? final.dataset.final : row.textContent).replace(/[^\d]/g, ''));
      const under = [...(document.querySelector('.stage-inner .om-stage--play .om-playbar')?.children || [])];
      const clock = under.find((e) => e.matches('.om-time'))?.textContent.trim();
      if (!clock) h.bare++;
      else if (!h.clocks.includes(clock)) h.clocks.push(clock);
      for (const e of under) if (!e.matches('.om-time, .om-chip') && !h.beside.includes(e.textContent)) h.beside.push(e.textContent);
      const tiles = [...board.querySelectorAll('.wordle-word .tile')];
      if (tiles.length) h.word = tiles.map((t) => t.textContent.trim()).join('');
    } else if (h.first !== null) {
      // What came after it: the waiting screen, or the result at once.
      if (document.querySelector('.stage-inner .om-yourscore')) h.waited = true;
      if (document.querySelector('.stage-inner .om-stage--results')) h.stop = true;
    }
    if (!h.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** After a player's last answer the board stayed to be read: the points it was worth, its clock standing still (the duel has
 *  none), and in Wordle the missed word (MP-23). → the time the clock stopped on */
async function checkHold(p, adapter, { expected, turns, ctx }, tag) {
  const h = await p.page.evaluate(() => window.__mpHold || null);
  const ms = h && h.first !== null ? Math.round(h.last - h.first) : 0;
  p.audit.metrics.push({ kind: 'note', label: `${tag}finished board on screen`, value: ms, unit: 'ms', route: p.audit.route });
  const bad = (selector, measured, want) => p.audit.violation('board-hold', { selector, measured, expected: want });
  if (ms < HOLD_FLOOR_MS) bad('.om-board', ms ? `the finished board stayed ${ms} ms` : 'the score screen came straight after the last answer', `about ${BOARD_HOLD_MS} ms on the board, at least ${HOLD_FLOOR_MS}`);
  if (!ms) return null;
  const duel = !!adapter.online?.turnBased;
  if (!duel && expected !== null && h.points !== expected) bad('.om-board', h.points === null ? 'no points on the finished board' : `${h.points} points on the finished board`, `${expected}, what the answers gave`);
  if (!h.panel && !NO_PANEL.includes(adapter.id)) bad('.scorepanel-num', 'no score panel on the finished board', 'the game\'s own score panel');
  if (h.beside.length) bad('.om-playbar', `"${h.beside.join('", "')}" beside the clock`, 'only the clock and the players under the finished board');
  if (duel ? h.clocks.length : h.clocks.length !== 1 || h.bare) bad('.om-time', h.clocks.length ? `the clock showed ${h.clocks.join(', ')}${h.bare ? ' and then went' : ''} while the finished board stood` : 'no clock under the finished board', duel ? 'no clock: time decides nothing in the duel' : 'one time: the clock stops with the last answer');
  // Only Wordle's board does not show the answer by itself.
  if (adapter.id === 'wordle' && !turns.some((t) => t.correct) && h.word !== ctx.state.solution) bad('.wordle-word', h.word ? `"${h.word}" in the tiles` : 'the missed word is not spelled out', `"${ctx.state.solution}" with the points`);
  return h.clocks[0] ?? null;
}

/** The relay's Tic-Tac-Toe duel scores (multiplayer_server/src/turnGames.js TTT_WIN_SCORE / TTT_LOSS_SCORE / TTT_DRAW_SCORE). */
export const TTT_SCORES = TTT_ONLINE;
export const TTT_TURN_MS = 25_000;

/**
 * Duel scripts: the cells each side claims, in order ('miss' = a refused move whose turn passes on the 25 s clock).
 *   win  — the host claims the top row (0, 1, 2); the joiner only misses → host three in a row.
 *   draw — both claim, filling the board without a line:   X O X / X O O / O X X   (who moves first, X = 0 2 3 7 8, the other
 *          one, O = 1 4 5 6: the relay draws who starts a room's first duel, so the script goes by turn order, not by seat;
 *          no row, column or diagonal is one player's, so no subset of it is either) → a full board, equal scores (180),
 *          no play times on either side → the relay's rankRoom calls it a tie.
 */
export const DUEL_SCRIPTS = {
  win: { host: [0, 1, 2], joiner: ['miss', 'miss', 'miss'], banners: ['You win!', 'Opponent wins'], points: { host: TTT_ONLINE.win, joiner: TTT_ONLINE.loss } },
  draw: { first: [0, 2, 3, 7, 8], second: [1, 4, 5, 6], banners: ['Draw!', 'Draw!'], points: { host: TTT_ONLINE.draw, joiner: TTT_ONLINE.draw } },
};

/**
 * A turn-based duel (adapter.online.turnBased) played to a DUEL_SCRIPTS script. A claim must land on both boards; a joiner
 * miss is refused by the relay (warn notice, which must not cover the turn label / clock) and its turn passes to the host
 * only when its 25 s clock runs out (`win` waits that clock out twice: pair A only; that wait IS the check that a turn
 * passes on time). Both see the duel happen (MP-3): the square the other one is on, a wrong answer in red, the starter's X and
 * the other's O; the time for a move stands before Steal and says what it is when pressed (Rule 4.8). Records `turn-pass` /
 * `turn-reject` / `notice-covers` / `duel`. → { moves, passes: [ms] }
 */
export async function playDuel(pair, adapter, { script = 'win', tag = '' } = {}) {
  const plan = DUEL_SCRIPTS[script];
  const sides = { host: onlineCtx(pair.host, 'perfect'), joiner: onlineCtx(pair.joiner, script === 'win' ? 'wrong' : 'perfect') };
  for (const p of [pair.host, pair.joiner]) {
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: 30_000 });
    await p.page.waitForTimeout(900);
    await p.audit.layout({ scope: 'section.stage-col' });
    await p.audit.shot(`${tag}playing`);
  }
  await checkMoveClock(pair.host);
  const moves = [], passes = [], next = { host: 0, joiner: 0 };
  let starter = null; // who moved first (drawn by the relay)
  let banners = [null, null];
  // Decided: a banner (or already the results) on EITHER page.
  const ended = async () => {
    for (const p of [pair.host, pair.joiner]) if (await p.page.locator('.stage-inner .om-stage--play .ttt-banner, .stage-inner .om-stage--results').count().catch(() => 0)) return true;
    return false;
  };
  const run = async () => {
    for (let i = 0; i < 12 && !(await ended()); i++) {
      // Whose turn: the side whose status says YOUR TURN (neither once the board is decided).
      let who = null;
      const until = Date.now() + TTT_TURN_MS + 10_000;
      while (!who && Date.now() < until && !(await ended())) {
        if (await adapter.online.myTurn(sides.host.pg)) who = 'host';
        else if (await adapter.online.myTurn(sides.joiner.pg)) who = 'joiner';
        else await sleep(150);
      }
      if (!who) {
        if (await ended()) break;
        throw new Error('tictactoe duel: neither player shows YOUR TURN');
      }
      starter ??= who;
      const step = plan[plan.first ? (who === starter ? 'first' : 'second') : who][next[who]++];
      if (step === undefined) throw new Error(`tictactoe duel (${script}): the ${who} has no move left in the script`);
      const p = pair[who], { pg, ctx } = sides[who];
      const other = who === 'host' ? pair.joiner : pair.host;
      const before = await readBoard(p.page);
      for (const q of [p, other]) await q.page.evaluate(watchMoves);
      const m = await adapter.online.move(pg, ctx, step === 'miss' ? { correct: false } : { correct: true, cell: step });
      moves.push({ who, ...m });
      await sawMove(other, 'picked', m.cell, `the ${who} was on it before answering`);
      if (step !== 'miss') {
        // The claim lands on both boards (the relay broadcasts one turnState). The deciding claim may be followed at once
        // by the results (the relay settles after its TTT_END_HOLD_MS board hold), so the results screen also counts as "landed".
        for (const q of [pair.host, pair.joiner]) {
          await q.page.waitForFunction(({ was, cell }) => {
            if (document.querySelector('.stage-inner .om-stage--results')) return true;
            const c = [...document.querySelectorAll('.stage-inner .om-stage--play .ttt-cell')][cell];
            return !!c && (c.querySelector('.ttt-cell-name')?.textContent || '').trim() !== was;
          }, { was: before[m.cell], cell: m.cell }, { timeout: 10_000 })
            .catch(() => q.audit.violation('duel', { selector: '.ttt-cell', measured: `the ${who}'s claim of ${m.name} on cell ${m.cell + 1} never showed on the ${q.label}'s board`, expected: 'a valid claim lands on both boards within 10 s' }));
        }
        const { state } = p.cap.frames('turnState', { dir: 'in' }).pop();
        const mark = state.board[m.cell]?.ownerUid === state.starterUid ? 'x' : 'o';
        for (const q of [pair.host, pair.joiner]) {
          const drawn = await q.page.evaluate(markInPage, m.cell);
          if (drawn !== mark && drawn !== 'over') q.audit.violation('duel', { selector: '.ttt-cell .ttt-mark', measured: `${drawn ? `an ${drawn.toUpperCase()}` : 'no mark'} on the ${who}'s cell ${m.cell + 1}`, expected: `an ${mark.toUpperCase()}: who starts plays X, the other one O` });
        }
        if (moves.filter((x) => x.who === who && x.kind === 'claim').length === 1) await p.audit.shot('claimed');
      } else {
        // The relay refuses the move (turnReject → warn notice); the turn stays until the clock passes it.
        const t0 = Date.now();
        const rejected = await p.page.waitForFunction(({ sel, name }) => [...document.querySelectorAll(sel)].some((n) => n.textContent.includes(`${name} doesn't fit`)), { sel: NOTICE, name: m.name }, { timeout: 8000 }).then(() => true, () => false);
        if (!rejected) p.audit.violation('turn-reject', { selector: NOTICE, measured: `no "${m.name} doesn't fit that square." notice after the miss`, expected: 'the refused move is explained (turnReject → warn notice)' });
        else {
          // The message lies over the page at its top (Notifications.tsx, MP-18): with the board in view it must not hide the turn label or the clock.
          const cover = await p.page.evaluate((sel) => {
            const n = [...document.querySelectorAll(sel)].pop();
            const r = (el) => (el ? el.getBoundingClientRect() : null);
            const nb = r(n);
            const hit = ['.ttt-clock', '.ttt-turn'].map((s) => [s, r(document.querySelector(`.stage-inner .om-stage--play ${s}`))])
              .filter(([, b]) => nb && b && b.width && nb.left < b.right && nb.right > b.left && nb.top < b.bottom && nb.bottom > b.top);
            return hit.map(([s]) => s);
          }, NOTICE);
          if (cover.length) p.audit.violation('notice-covers', { selector: NOTICE, measured: `the "${m.name} doesn't fit" notice covers ${cover.join(' and ')} while the turn clock runs`, expected: 'a notice never hides the turn label or the clock' });
          if (moves.filter((x) => x.kind === 'miss').length === 1) await p.audit.shot('rejected');
        }
        for (const q of [p, other]) await sawMove(q, 'missed', m.cell, `the ${who}'s answer there was wrong`);
        const passed = await other.page.waitForFunction(() => !!document.querySelector('.stage-inner .om-stage--play .ttt-turn.is-you'), null, { timeout: TTT_TURN_MS + 8000 }).then(() => true, () => false);
        const ms = Date.now() - t0;
        passes.push(ms);
        if (!passed) p.audit.violation('turn-pass', { selector: '.ttt-turn', measured: `the ${other.label} still waits ${Math.round(ms / 1000)} s after the ${who}'s turn began`, expected: `a turn passes when its ${TTT_TURN_MS / 1000} s clock runs out` });
      }
    }
    // The results follow the deciding move once the relay's TTT_END_HOLD_MS and the board's own hold are over; the banner was recorded per frame.
    await Promise.all([pair.host, pair.joiner].map((p) => waitState(p, 'results', 15_000).catch(() => null)));
    await Promise.all([pair.host, pair.joiner].map((p) => p.audit.shot('final-board')));
  };
  // The decided board's banner on both pages, per animation frame: its text and how long it stayed visible.
  await Promise.all([pair.host, pair.joiner].map((p) => p.page.evaluate(watchBanner)));
  await Promise.all([pair.host, pair.joiner].map((p) => p.page.evaluate(watchHold)));
  // Both pages sampled for snap / CLS while the duel runs (loaf demoted: two browsers at once).
  const outer = await pair.host.audit.motion(async () => {
    const inner = await pair.joiner.audit.motion(run, { watch: STAGE_BOX, settleMs: 400 });
    demoteMpLoaf(pair.joiner.audit, inner);
  }, { watch: STAGE_BOX, settleMs: 400 });
  demoteMpLoaf(pair.host.audit, outer);
  const seen = await Promise.all([pair.host, pair.joiner].map((p) => p.page.evaluate(() => { const b = window.__mpBanner || {}; b.stop = true; return { texts: b.texts || [], ms: b.first == null ? 0 : Math.round(b.last - b.first) }; }).catch(() => ({ texts: [], ms: 0 }))));
  for (const role of ['host', 'joiner']) await checkHold(pair[role], adapter, { expected: plan.points[role], turns: [], ctx: sides[role].ctx }, '');
  for (const p of [pair.host, pair.joiner]) await checkStraight(p); // the duel is over for both at once
  banners = seen.map((x) => x.texts[0] || null);
  [pair.host, pair.joiner].forEach((p, i) => {
    p.audit.metrics.push({ kind: 'timing', label: 'decided board (banner) on screen', value: seen[i].ms, unit: 'ms', budget: BANNER_HOLD_MS, route: p.audit.route });
    if (!seen[i].texts.length) p.audit.violation('duel-banner', { selector: '.ttt-banner', measured: `"${plan.banners[i]}" was never on screen: the results replaced the board in the frame the duel was decided`, expected: `the decided board held about ${TTT_BANNER_MS / 1000} s (TicTacToe.tsx), at least ${BANNER_HOLD_MS} ms` });
    else if (!seen[i].texts.includes(plan.banners[i])) p.audit.violation('duel', { selector: '.ttt-banner', measured: `${p.label} banner ${JSON.stringify(seen[i].texts)}`, expected: `"${plan.banners[i]}" (${script})` });
    // The relay settles the duel after its own 1.8 s (TTT_END_HOLD_MS); the board's hold (MP-23) outlasts it.
    else if (seen[i].ms < BANNER_HOLD_MS) p.audit.violation('duel-banner', { selector: '.ttt-banner', measured: `"${plan.banners[i]}" and the decided board were on screen ${seen[i].ms} ms before the results replaced them`, expected: `the decided board held about ${TTT_BANNER_MS / 1000} s (TicTacToe.tsx), at least ${BANNER_HOLD_MS} ms` });
  });
  for (const s of Object.values(sides)) if (s.ctx.state.sources) s.ctx.audit.metrics.push({ kind: 'note', label: 'answer source', value: JSON.stringify(s.ctx.state.sources), unit: '', route: s.ctx.audit.route });
  return { moves, passes };
}

/** In-page: every square that was outlined as the opponent's pick, and every one that turned red, from now on. */
function watchMoves() {
  if (window.__mpMoves) window.__mpMoves.stop = true;
  const m = (window.__mpMoves = { picked: [], missed: [], stop: false });
  const tick = () => {
    [...document.querySelectorAll('.stage-inner .om-stage--play .ttt-cell')].forEach((c, i) => {
      if (c.classList.contains('is-picked') && !m.picked.includes(i)) m.picked.push(i);
      const red = c.querySelector('.ttt-miss'); // it stays in the square, faded out
      if (red && Number(getComputedStyle(red).opacity) > 0.1 && !m.missed.includes(i)) m.missed.push(i);
    });
    if (!m.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** This player saw the move on that square: it was `picked` by the other one, or `missed`. No other square was. */
async function sawMove(p, what, cell, why) {
  await p.page.waitForFunction(({ what, cell }) => window.__mpMoves[what].includes(cell), { what, cell }, { timeout: 2000 }).catch(() => {});
  const seen = await p.page.evaluate((what) => window.__mpMoves[what], what);
  if (seen.length !== 1 || seen[0] !== cell) p.audit.violation('duel', { selector: what === 'picked' ? '.ttt-cell.is-picked' : '.ttt-miss', measured: `${what} on the ${p.label}'s board: ${seen.length ? `cell ${seen.map((c) => c + 1).join(', ')}` : 'no cell'}`, expected: `cell ${cell + 1}: ${why}` });
}

/** In-page: the mark on a square: 'x' (two strokes), 'o' (one), null, or 'over' once the board gave way to the result. */
function markInPage(cell) {
  const c = [...document.querySelectorAll('.stage-inner .om-stage--play .ttt-cell')][cell];
  if (!c) return 'over';
  const strokes = c.querySelectorAll('.ttt-mark path').length;
  return strokes ? (strokes === 2 ? 'x' : 'o') : null;
}

/** The time for a move, before Steal on the duel's second line; pressing it says what it is, whole on the screen, and again closes it. */
async function checkMoveClock(p) {
  const clock = p.page.locator('.stage-inner .om-stage--play .ttt-second .ttt-move-clock'), tip = p.page.locator('.ttt-tip');
  const bad = (measured, expected, selector = '.ttt-move-clock') => p.audit.violation('duel', { selector, measured, expected });
  const left = /^0:(\d\d)$/.exec((await clock.innerText({ timeout: 5000 }).catch(() => '')).trim());
  if (!left || Number(left[1]) > TTT_TURN_MS / 1000) return bad(left ? `the clock starts at ${left[0]}` : 'no time for a move beside Steal', `0:${TTT_TURN_MS / 1000} or less`);
  await clock.click();
  await tip.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
  await p.page.waitForTimeout(350); // it pops in
  const at = await tip.evaluate((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), whole: r.left >= 0 && r.right <= document.documentElement.clientWidth && r.top >= 0 && r.bottom <= innerHeight }; }, null, { timeout: 1000 }).catch(() => null);
  if (at?.text !== 'Time to make a move' || !at.whole) bad(at ? `"${at.text}"${at.whole ? '' : ', partly off the screen'}` : 'nothing', '"Time to make a move", whole on the screen, when the clock is pressed', '.ttt-tip');
  await clock.click(); // at once: it goes by itself after 2.5 s
  if (!(await tip.waitFor({ state: 'detached', timeout: 900 }).then(() => true, () => false))) bad('still there after a second press', 'gone', '.ttt-tip');
  await clock.click();
  await p.page.waitForTimeout(350);
  await p.audit.shot('move-clock');
}

/** The decided board stays as long as any finished board (MP-23); the floor is the same. */
const TTT_BANNER_MS = BOARD_HOLD_MS;
const BANNER_HOLD_MS = HOLD_FLOOR_MS;

/** In-page: record `.ttt-banner` in the playing screen on every frame (texts seen, first / last visible time) until stopped. */
function watchBanner() {
  const b = (window.__mpBanner = { texts: [], first: null, last: null, stop: false });
  const tick = () => {
    const el = document.querySelector('.stage-inner .om-stage--play .ttt-banner');
    if (el && el.getBoundingClientRect().height > 0) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && !b.texts.includes(t)) b.texts.push(t);
      const now = performance.now();
      if (b.first == null) b.first = now;
      b.last = now;
    }
    if (!b.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Cell names of the duel board, in order. */
const readBoard = (page) => page.evaluate(() => [...document.querySelectorAll('.stage-inner .om-stage--play .ttt-cell')].map((c) => (c.querySelector('.ttt-cell-name')?.textContent || '').trim()));

/** Wait until a player left the playing screen (its score is in): waiting or results. */
export const waitDone = (p, timeout = 30_000) => waitState(p, ['waiting', 'results'], timeout);

/** Selectors written for the solo shell, mapped to the online one (nextNeeds for audit.inView). */
export const onlineNeeds = (needs) => rewriteArg(needs);
