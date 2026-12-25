// Adapter: NBA Grid (src/Game Renderers/NbaGrid.tsx). A 3×3 board of row × column criteria, 9 guesses, 30 points per
// solved cell (270 for the board). Pick a cell, name a player who fits both criteria: right → `Correct! +30`, a player
// who does not fit → `Doesn't fit that cell` (bad, one guess), an unknown or reused name is free (muted, not driven here).
// The game ends on a full board, on the ninth miss, or on "Finish grid". Ends in place (EndSequence loader → score);
// not allowlisted. At the end every solved cell shows its pick share ("12%"), every unsolved one a dash, and the score
// area one "Rarity N · lower is rarer" line: the shares' sum plus 100 per unsolved cell (lower is rarer).
//
// Right answers: the criteria of the board (ctx.pool('nba-grid'), identified by its labels; fallback: fiber, NbaGrid
// props `gameInfo[0]`) over the captured player list (ctx.pool('players-index')), judged by the game's own functions
// (src/utils/criteria.ts, answerMatch.ts), one player per cell. Misses: listed players who do not fit the cell.
// The catalogue entry is hidden, so the games suite runs this adapter only on a build where the game is visible.
import { L } from '../lib/pagemap.mjs';
import { answerFrom, fiberRound, noTruth, shellIsOver } from './helpers.mjs';
import { playerMatches } from '../../../src/utils/criteria.ts';
import { matchAnswer } from '../../../src/utils/answerMatch.ts';

const CELL_POINTS = 30;
const GUESSES = 9;
const UNSOLVED_RARITY = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The criteria labels the board shows: { cols, rows }. */
const readLabels = (page) => page.evaluate(() => ({
  cols: [...document.querySelectorAll('.playing-wrap .ng-col-head')].map((e) => e.textContent.trim()),
  rows: [...document.querySelectorAll('.playing-wrap .ng-row-head')].map((e) => e.textContent.trim()),
}));

/** The board, the guesses left and the rarity totals: { cells: [{ name, pct, text, solved, active }], left, totals }. */
const readBoard = (page) => page.evaluate(() => ({
  cells: [...document.querySelectorAll('.playing-wrap .ng-cell')].map((c) => ({
    name: (c.querySelector('.ng-cell-name')?.textContent || '').trim(),
    pct: [...c.querySelectorAll('.ng-cell-pct')].map((e) => e.textContent.trim()),
    text: c.textContent.trim(),
    solved: c.classList.contains('is-solved'),
    active: c.classList.contains('is-active'),
  })),
  left: parseInt(document.querySelector('.playing-wrap .ng-meter-num')?.textContent || '', 10),
  totals: [...document.querySelectorAll('.playing-wrap .ng-rarity-total')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
}));

/** One player per cell, the cells with the fewest candidates first; null when nine different players do not exist. */
function assign(candidates) {
  const order = candidates.map((_, i) => i).sort((a, b) => candidates[a].length - candidates[b].length);
  const out = [];
  const place = (k) => k === order.length || candidates[order[k]].some((p) => {
    if (out.includes(p)) return false;
    out[order[k]] = p;
    if (place(k + 1)) return true;
    delete out[order[k]];
    return false;
  });
  return place(0) ? out : null;
}

/** Wait until `done(board)` holds or the game is over, ≤ 10 s. */
async function settle(page, done) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    if (await shellIsOver(page) || done(await readBoard(page))) return;
    await sleep(100);
  }
}

export default {
  id: 'nba-grid',
  path: '/nba-grid',
  online: false,
  lives: GUESSES,
  partialMisses: 3, // `partial`: three misses, then the whole board
  timerMs: null,
  pointsPerCorrect: CELL_POINTS,
  giveUpAfter: 4, // `giveup`: four misses on the board, then Finish grid
  scenarios: {
    perfect: true, // nine valid players, one per cell → 270
    wrong: true, // nine misses → the game ends by itself, 0 points, rarity 900
    partial: true,
    timeout: 'no clock in NBA Grid',
    giveup: true, // Finish grid with cells open
    'daily-lock': 'not a daily game (any number of plays per day)',
  },
  labels: {
    perfect: 'fill all nine cells with valid players',
    wrong: 'nine players who do not fit',
    partial: 'three misses, then fill all nine cells',
    giveup: 'four misses, then Finish grid',
  },

  async answer(page, ctx, { correct }) {
    const st = ctx.state;
    if (!st.grid) {
      const labels = await readLabels(page);
      const same = (g) => !!g && g.rows.map((c) => c.label).join('|') === labels.rows.join('|') && g.cols.map((c) => c.label).join('|') === labels.cols.join('|');
      const what = `grid ${labels.rows.join(' / ')} x ${labels.cols.join(' / ')}`;
      st.grid = await answerFrom(ctx, what,
        async () => (await ctx.pool('nba-grid')).find(same) || null,
        async () => { const f = await fiberRound(ctx, 'gameInfo'); return f && same(f.rows[0]) ? f.rows[0] : null; });
      const players = await ctx.pool('players-index');
      const names = players.map((p) => ({ answer: p.full_name, aliases: p.aliases }));
      // Only players whose typed name means themselves (a namesake earlier in the list would be claimed instead).
      st.players = players.filter((p) => players[matchAnswer(p.full_name, names)] === p);
      st.fits = (p, cell) => playerMatches(p, st.grid.rows[Math.floor(cell / 3)]) && playerMatches(p, st.grid.cols[cell % 3]);
      st.plan = assign([...Array(9).keys()].map((cell) => st.players.filter((p) => st.fits(p, cell))));
      if (!st.plan) return noTruth(ctx, what, 'no set of nine different listed players fits the nine cells');
      st.missed = new Set();
      st.solved = {};
    }
    const before = await readBoard(page);
    const cell = before.cells.findIndex((c) => !c.solved);
    if (cell < 0) throw new Error('nba-grid: every cell is already solved');
    const pick = correct ? st.plan[cell] : st.players.find((p) => !st.fits(p, cell) && !st.missed.has(p) && !st.plan.includes(p));
    if (!pick) throw new Error('nba-grid: no listed player outside the cell');
    if (!before.cells[cell].active) await page.locator('.playing-wrap .ng-cell').nth(cell).click();
    await L(page, 'games.comboInput').fill(pick.full_name);
    await page.keyboard.press('Escape'); // close the suggestion list so it never covers Place
    await page.locator('.playing-wrap .gf-inputrow button', { hasText: 'Place' }).click();
    if (correct) {
      st.solved[cell] = pick.full_name;
      await settle(page, (b) => b.cells[cell].solved);
    } else {
      st.missed.add(pick);
      await settle(page, (b) => b.left === before.left - 1);
    }
    const last = correct ? Object.keys(st.solved).length === 9 : before.left === 1;
    if (last) await settle(page, () => false); // the loader, then the score
    return { over: await shellIsOver(page), truth: null };
  },

  isOver: shellIsOver,

  /** "Finish grid" sits in the hint bar, which an open cell replaces: tap that cell first to close it. */
  async giveUp(page) {
    const open = (await readBoard(page)).cells.findIndex((c) => c.active);
    if (open >= 0) await page.locator('.playing-wrap .ng-cell').nth(open).click();
    await page.locator('.playing-wrap .ng-finish').click();
  },

  /** In place: solved cells keep their name and show their share, unsolved ones only a dash, and one total adds them up. */
  async endReveal(page, ctx, turns) {
    const problems = [];
    const st = ctx.state;
    // The check swaps to the share once the score is in.
    let board = await readBoard(page);
    for (let i = 0; i < 20 && !board.cells.every((c) => !c.solved || c.pct.length === 1); i++) { await sleep(150); board = await readBoard(page); }
    const right = turns.filter((t) => t.correct).length;
    if (board.cells.length !== 9) problems.push(`${board.cells.length} cells on the board, expected 9`);
    if (board.cells.filter((c) => c.solved).length !== right) problems.push(`${board.cells.filter((c) => c.solved).length} solved cells for ${right} right answers`);
    let want = 0;
    board.cells.forEach((c, i) => {
      if (!c.solved) {
        want += UNSOLVED_RARITY;
        if (c.text !== '—') problems.push(`unsolved cell ${i + 1} shows "${c.text}", expected only a dash`);
        return;
      }
      if (c.name !== st.solved[i]) problems.push(`solved cell ${i + 1} shows "${c.name}", expected "${st.solved[i]}"`);
      const pct = c.pct.length === 1 && /^(\d+)%$/.exec(c.pct[0]);
      if (!pct || +pct[1] > 100) problems.push(`solved cell ${i + 1} shows ${JSON.stringify(c.pct)}, expected one pick share (0-100%)`);
      else want += +pct[1];
    });
    if (board.totals.length !== 1 || board.totals[0] !== `Rarity ${want} · lower is rarer`) problems.push(`the rarity total reads ${JSON.stringify(board.totals)}, expected one "Rarity ${want} · lower is rarer"`);
    return problems;
  },
};
