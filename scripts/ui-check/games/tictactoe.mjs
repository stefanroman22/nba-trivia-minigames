// Adapter: NBA Tic-Tac-Toe, solo (src/Game Renderers/TicTacToe.tsx). A 3×3 board with team rows × criteria columns:
// pick a cell, name a player who fits both its row and its column. A cell pays by the level (TTT_POINTS;
// the suite plays the default, Medium) and a full board one cell extra, each player usable once, a 180 s clock. Right →
// `Correct! +N` (the ninth cell twice that: it also pays the extra), a player who does not fit → `Not a fit here` (bad; `Already tried` when named again there, not driven),
// an unknown name → `Player not found` (muted), a player already on the board → `Already found` (muted). Nothing costs a
// life: the game ends on a full board or when the clock hits 0 (no message, Rule 6.3). Ends in place with NO loader: the
// final board stays (unsolved cells are revealed one by one), the status row keeps `FILLED n/9`, the clock and the score,
// and the ScorePanel takes the action slot.
//
// Right answers: the question payload `{ schema, game: 'tictactoe', qid, rows, cols, valid: [9 × person_id[]] }` the
// page received (dev questions store / prod manifest-v3 host) — the payload whose criteria labels equal the ones on the
// board. `valid[cell]` lists every player that fits the cell, so `perfect` is derivable: a one-player-per-cell matching
// (augmenting paths) over players whose name, typed into their cell, makes the game claim them: the game's own rule
// (TicTacToe.tsx handleSoloSubmit) over the captured autocomplete list, resolveIds then the namesake who fits the cell
// and is unused (two Eddie Johnsons: the one who fits wins). Fallback: fiber — TicTacToe props `gameInfo[0]`. No
// matching of nine → noTruth(). Misses: a player outside `valid[cell]` whose name means no player who fits it ("Not a
// fit here"), a synthetic name ("Player not found"), a solved player in another cell whose name claims only him
// ("Already found"): all guaranteed by the data, never guessed.
import { L } from '../lib/pagemap.mjs';
import { TTT_CELLS, TTT_POINTS, tttScore } from '../../../src/utils/gameScoring.ts';
import { answerFrom, capNames, fiberRound, lookupIds, noTruth, shellIsOver, syntheticNames, typeAndConfirm } from './helpers.mjs';

const CELL_POINTS = TTT_POINTS.medium;
/** What each kind of turn shows (src/constants/messages.ts FEEDBACK) and its colour token (a right answer's is not drawn: null). */
const COPY = {
  right: [`Correct! +${CELL_POINTS}`, null],
  last: [`Correct! +${tttScore(TTT_CELLS, CELL_POINTS) - tttScore(TTT_CELLS - 1, CELL_POINTS)}`, null],
  fit: ['Not a fit here', 'bad'],
  index: ['Player not found', 'muted'],
  used: ['Already found', 'muted'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The kinds of miss, in the order a `timeout` run gives them. */
const MISS_KINDS = ['fit', 'index', 'used'];

/**
 * TicTacToe.tsx handleSoloSubmit: the id a typed name claims in a cell, from its resolveIds `ids` (lookupIds): the
 * namesake who fits the cell (`valid`) and is not used yet, else the first one ("Not a fit here" / "Already found"), else
 * null ("Player not found"). The relay (turnGames.js) picks the same id for a claim that fits and is free.
 */
const claimOf = (ids, valid, used) => ids.find((x) => valid.includes(x) && !used.has(x)) ?? ids[0] ?? null;

/** One player per cell (Kuhn's augmenting paths): cell → id, or null when nine distinct players do not exist. */
function assign(candidates) {
  const owner = new Map(); // id → cell
  const take = (cell, seen) => {
    for (const id of candidates[cell]) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (!owner.has(id) || take(owner.get(id), seen)) { owner.set(id, cell); return true; }
    }
    return false;
  };
  for (let c = 0; c < 9; c++) if (!take(c, new Set())) return null;
  const out = [];
  for (const [id, cell] of owner) out[cell] = id;
  return out;
}

const isQuestion = (b) => b && typeof b === 'object' && !Array.isArray(b) && b.game === 'tictactoe' && Array.isArray(b.rows) && Array.isArray(b.cols) && Array.isArray(b.valid) && b.valid.length === 9;

/** The criteria labels the board shows: { cols, rows }. */
const readLabels = (page) => page.evaluate(() => ({
  cols: [...document.querySelectorAll('.playing-wrap .ttt-crit--col')].map((e) => e.textContent.trim()),
  rows: [...document.querySelectorAll('.playing-wrap .ttt-crit--row')].map((e) => e.textContent.trim()),
}));

/** Per cell: { name, mine, revealed, selected } from the board. */
const readCells = (page) => page.evaluate(() => [...document.querySelectorAll('.playing-wrap .ttt-cell')].map((c) => ({
  name: (c.querySelector('.ttt-cell-name')?.textContent || '').trim(),
  mine: c.classList.contains('is-mine'),
  revealed: c.classList.contains('is-revealed'),
  selected: c.classList.contains('is-selected'),
})));

/** The visible feedback popup: { text, color } | null. */
const popup = (page) => page.evaluate(() => {
  const el = [...document.querySelectorAll('.feedback-slot > *')].find((e) => e.getBoundingClientRect().height > 0);
  return el ? { text: el.textContent.replace(/\s+/g, ' ').trim(), color: getComputedStyle(el).color } : null;
});

export default {
  id: 'tictactoe',
  path: '/tictactoe',
  longest: [{ selector: '.playing-wrap .ttt-cell-name', text: 'Shai Gilgeous-Alexander' }],
  online: true,
  lives: null,
  partialMisses: 2, // `partial`: two misses on the board, then the whole board
  timerMs: 180_000,
  next: [{ selector: '.playing-wrap .ttt-cell', what: 'the first square' }, { selector: '.playing-wrap .gf-inputrow input', what: 'the answer field', after: 'wrong' }],
  // Its field is live only once a square is picked: GM-SAME-01 compares it in that state.
  ready: (page) => L(page, 'games.tttCells').first().click(),
  timeoutAfter: 5, // `timeout`: right, right, then one miss of each kind, then the clock runs out
  timeoutPlan: (t) => t < 2,
  pointsPerCorrect: CELL_POINTS,
  feedback: {
    selector: '.feedback-slot > *',
    // (turn, record, colours) → problems. meta: { kind: 'right' | 'last' | 'fit' | 'index' | 'used', name }.
    copy: (t, r, colors) => {
      const k = t.meta && t.meta.kind;
      const want = COPY[k];
      if (!want) return [`unknown turn kind ${k}`];
      const problems = [];
      if (r.text !== want[0]) problems.push(`"${r.text}" instead of "${want[0]}"`);
      if (want[1] && r.color !== colors[want[1]]) problems.push(`${r.color} instead of ${colors[want[1]]}`);
      return problems;
    },
  },
  scenarios: {
    perfect: true, // nine valid players, one per cell
    wrong: 'a wrong name costs nothing and nothing else can lose: the game ends only on a full board or the clock, so misses are driven inside `timeout` (a miss of each kind) and `partial`',
    partial: true, // two misses ("Not a fit here", "Player not found"), then the whole board
    timeout: true, // two cells solved, one miss of each kind, then the clock runs out (page.clock) with two cells
    giveup: 'Tic-Tac-Toe has no give-up control (only Close game, which abandons without an end state)',
    'daily-lock': 'not a daily game (any number of plays per day)',
  },
  labels: {
    perfect: 'fill all nine cells with valid players',
    partial: 'two misses, then fill all nine cells',
    timeout: 'two cells, three kinds of miss, then the 3-minute clock runs out',
  },

  expectedScore(turns) {
    return tttScore(turns.filter((t) => t.correct).length, CELL_POINTS);
  },

  async answer(page, ctx, { correct }) {
    const st = ctx.state;
    if (!st.q) {
      const labels = await readLabels(page);
      const same = (q) => q.rows.map((c) => c.label).join('|') === labels.rows.join('|') && q.cols.map((c) => c.label).join('|') === labels.cols.join('|');
      st.names = await capNames(ctx);
      st.resolve = lookupIds(st.names);
      st.nameOf = new Map(st.names.map((n) => [n.id, n.full_name]));
      st.q = await answerFrom(ctx, `board ${labels.rows.join(' / ')} x ${labels.cols.join(' / ')}`,
        async () => {
          for (const e of (await ctx.cap.entries(/./)).reverse()) if (isQuestion(e.body) && same(e.body)) return e.body;
          return null;
        },
        async () => {
          const f = await fiberRound(ctx, 'gameInfo');
          const q = f && f.rows[0];
          return isQuestion({ game: 'tictactoe', ...q }) && same(q) ? q : null;
        });
      // Typing nameOf(id) into `cell` makes the game claim `id` (no namesake who fits the cell comes first).
      st.resolves = (id, cell) => st.nameOf.has(id) && claimOf(st.resolve(st.nameOf.get(id)), st.q.valid[cell], st.used) === id;
      st.used = new Set();
      st.solvedName = {};
      st.misses = 0;
      st.guessNo = 0;
    }
    const q = st.q;
    const cells = await readCells(page);
    const cell = cells.findIndex((c) => !c.mine);
    if (cell < 0) throw new Error('tictactoe: every cell is already solved');
    let guess, kind, display, id = null;
    if (correct) {
      if (!st.plan) {
        st.plan = assign(q.valid.map((ids, c) => ids.filter((id) => st.resolves(id, c))));
        if (!st.plan) {
          const why = 'no set of nine distinct, resolvable players fits the nine cells (valid lists / names list)';
          return noTruth(ctx, `board ${q.qid}`, why);
        }
      }
      id = st.plan[cell];
      guess = display = st.nameOf.get(id);
      kind = cells.filter((c) => c.mine).length === 8 ? 'last' : 'right';
    } else {
      kind = MISS_KINDS[st.misses % MISS_KINDS.length];
      if (kind === 'used' && !st.used.size) kind = 'fit'; // nobody is solved yet: nothing to reuse
      if (kind === 'fit') {
        // Not a namesake of anyone who fits the cell (the game would claim him instead), and the name claims this player.
        const miss = st.names.find((n) => !q.valid[cell].includes(n.id) && !st.used.has(n.id) && st.resolves(n.id, cell)
          && !st.resolve(n.full_name).some((x) => q.valid[cell].includes(x)) && !(st.tried && st.tried.has(n.id)));
        if (!miss) throw new Error('tictactoe: no player outside the cell\'s valid list');
        (st.tried ||= new Set()).add(miss.id);
        guess = display = miss.full_name;
      } else if (kind === 'index') {
        guess = syntheticNames(1)[0];
        display = guess;
      } else {
        // A solved player whose name, typed here, claims him again (no unused namesake fits this cell).
        const reuse = [...st.used].find((x) => claimOf(st.resolve(st.nameOf.get(x)), q.valid[cell], st.used) === x);
        if (reuse == null) throw new Error('tictactoe: no solved player whose name claims only a used player in this cell');
        guess = display = st.nameOf.get(reuse);
      }
      st.misses++;
    }
    // Select the cell (a click on the selected one would deselect it: a miss leaves it selected), type, Confirm.
    if (!cells[cell].selected) await L(page, 'games.tttCells').nth(cell).click();
    await typeAndConfirm(page, guess, { confirm: L(page, 'games.tttConfirm') });
    st.guessNo++;
    if (correct) {
      st.used.add(id);
      st.solvedName[cell] = display;
      // Returning as soon as the cell is .mine is fine: that is the commit that mounts the popup, and the driver's feedback
      // recorder (MutationObserver + frame sample, armFeedback/readFeedback in lib/game-driver.mjs) stamps it. Do not add a sleep here.
      const until = Date.now() + 10_000;
      while (Date.now() < until) {
        if (await shellIsOver(page)) break;
        if ((await readCells(page))[cell].mine) break;
        await sleep(100);
      }
      if (kind === 'last') {
        const over = Date.now() + 5000;
        while (Date.now() < over && !(await shellIsOver(page))) await sleep(100);
      }
    } else {
      const want = COPY[kind][0];
      const until = Date.now() + 5000;
      while (Date.now() < until && (await popup(page))?.text !== want) await sleep(80);
    }
    return { over: await shellIsOver(page), truth: null, meta: { kind, name: display } };
  },

  isOver: shellIsOver,

  /** Clock out: still running with time left right before the jump; 181 s later (Date shifted) the game is over, and nothing announces it (Rule 6.3). */
  async timeout(page, ctx) {
    const clock = (await L(page, 'games.tttClock').first().textContent({ timeout: 2000 }).catch(() => '')) || '';
    const m = /^(\d+):(\d\d)$/.exec(clock.trim());
    ctx.state.clockBefore = m ? +m[1] * 60 + +m[2] : null;
    ctx.state.overBefore = await shellIsOver(page);
    // Shift the system time (Date), not the whole clock: the game reads Date.now() on a 500 ms interval. clock.fastForward /
    // runFor also jump performance.now(), and framer-motion starts its native (WAAPI) animations at performance.now(), so after
    // a 180 s jump every exit/enter animation (SwapText, EndSequence, the popup) would wait 180 s of real time.
    await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 180_000 + 1000);
    const until = Date.now() + 8000;
    while (Date.now() < until && !(await shellIsOver(page))) await sleep(80);
    if (!(await shellIsOver(page))) ctx.audit.violation('never-ended', { selector: '.ttt-clock', measured: 'still playing 8 s after the clock ran out', expected: 'the clock running out ends the game' });
    const pop = await popup(page);
    // The last miss may still be inside its own 1.4 s (hidden by the shell, Rule 6.4): only another text is a violation.
    if (pop && !Object.values(COPY).some(([text]) => text === pop.text)) ctx.audit.violation('feedback-copy', { selector: '.feedback-slot > *', measured: `"${pop.text}" shows after the clock ran out`, expected: 'no message: the clock stands at 0:00 and the missed answers appear' });
  },

  /**
   * Online duel (the multiplayer suite, lib/mp-play.mjs playDuel). Not the solo board: OnlineMatch renders TicTacToe with
   * `multiplayer` and the relay owns the game (multiplayer_server/src/turnGames.js): turns alternate, the first drawn by the relay, 25 s per
   * turn (a turn that runs out passes to the other player), 3 steals each, three cells in a line win (300 vs 45; a full
   * board without a line is a draw, 180 each). The board shows only the criteria labels; the cells' valid players come
   * from the published question with the same labels (ctx.pool('tictactoe'), lib/mp-pool.mjs), names resolve through
   * the page's own names list (capNames + lookupIds, as solo; the relay claims the namesake who fits and is free).
   *   move(page, ctx, { correct, cell? }) — ONE move, on this player's turn:
   *     correct → claim `cell` (default: the next free cell of the top row) with its player in a one-player-per-cell
   *               matching of the whole board (the same on both pages, so the two players never name the same person);
   *     wrong   → claim a free cell (the bottom-right first) with a listed player who does NOT fit it: the relay refuses
   *               it ("<name> doesn't fit that square.", a warn notice) and the turn stays until its clock passes it.
   *   → { cell, name, kind: 'claim' | 'miss' }
   */
  online: {
    turnBased: true,
    myTurn: (page) => L(page, 'games.tttTurnYou').first().isVisible({ timeout: 300 }).catch(() => false),
    async move(page, ctx, { correct, cell: want = null }) {
      const st = ctx.state;
      if (!st.q) {
        const labels = await readLabels(page);
        st.names = await capNames(ctx);
        st.resolve = lookupIds(st.names);
        st.nameOf = new Map(st.names.map((n) => [n.id, n.full_name]));
        // The page sends nameOf(toId(typed)) (= the first of resolveIds for a full name), the relay resolves that and
        // claims the namesake who fits the cell and is free: typing nameOf(id) must send that same name and claim `id`.
        st.sends = (id) => { const name = st.nameOf.get(id); return name != null && st.nameOf.get(st.resolve(name)[0]) === name; };
        st.resolves = (id, cell) => st.sends(id) && claimOf(st.resolve(st.nameOf.get(id)), st.q.valid[cell], st.used) === id;
        st.q = await answerFrom(ctx, `duel board ${labels.rows.join(' / ')} x ${labels.cols.join(' / ')}`,
          async () => (await ctx.pool('tictactoe'))[0] || null,
          async () => null); // the online renderer holds no `valid` lists: the published question is the only source
        st.used = new Set();
        st.tried = new Set();
      }
      const q = st.q;
      const cells = await readCells(page);
      const free = (i) => !cells[i].name;
      let cell, name;
      if (correct) {
        cell = want ?? [0, 1, 2].find(free);
        if (cell == null) throw new Error('tictactoe online: the top row is already full');
        if (!free(cell)) throw new Error(`tictactoe online: cell ${cell + 1} is already taken`);
        // One player per cell over the WHOLE board (the same deterministic matching on both pages, from the same question
        // and names list), so the two players never name the same person (the relay refuses "already on the board").
        if (st.plan === undefined) st.plan = assign(q.valid.map((ids, c) => ids.filter((id) => st.resolves(id, c))));
        const id = st.plan ? st.plan[cell] : q.valid[cell].find((x) => st.resolves(x, cell) && !st.used.has(x));
        if (id == null) return noTruth(ctx, `cell ${cell + 1} of ${q.qid}`, 'no unused, resolvable player fits it');
        st.used.add(id);
        name = st.nameOf.get(id);
      } else {
        cell = [8, 7, 6, 5, 4, 3].find(free);
        if (cell == null) throw new Error('tictactoe online: no free cell for a miss');
        // The relay refuses a name none of whose players fits the cell ("doesn't fit that square.").
        const miss = st.names.find((n) => !q.valid[cell].includes(n.id) && st.sends(n.id)
          && !st.resolve(n.full_name).some((x) => q.valid[cell].includes(x)) && !st.tried.has(n.id) && !st.used.has(n.id));
        if (!miss) throw new Error('tictactoe online: no listed player outside the cell\'s valid list');
        st.tried.add(miss.id);
        name = miss.full_name;
      }
      await L(page, 'games.tttCells').nth(cell).click();
      await typeAndConfirm(page, name, { confirm: L(page, 'games.tttConfirmMove') });
      return { cell, name, kind: correct ? 'claim' : 'miss' };
    },
  },

  /** In place: the final board stays, every cell shows a player that fits it (unsolved ones revealed), solved cells keep theirs. */
  async endReveal(page, ctx, turns) {
    const problems = [];
    const st = ctx.state;
    const timedOut = ctx.scenario === 'timeout';
    if (timedOut) {
      if (st.overBefore) problems.push('the game was already over before the clock was run out');
      if (!(st.clockBefore > 5)) problems.push(`the clock showed ${st.clockBefore}s right before it was run out, expected more than 5`);
    }
    // The reveal fills one unsolved cell every 260 ms after a 300 ms beat: wait for all nine names.
    let cells = await readCells(page);
    for (let i = 0; i < 40 && !cells.every((c) => c.name); i++) { await sleep(250); cells = await readCells(page); }
    const solved = turns.filter((t) => t.correct).length;
    cells.forEach((c, i) => {
      if (!c.name) { problems.push(`cell ${i + 1} shows no player at the end`); return; }
      if (!st.resolve(c.name).some((id) => st.q.valid[i].includes(id))) problems.push(`cell ${i + 1} shows "${c.name}", who does not fit it`);
      if (c.mine && st.solvedName[i] !== c.name) problems.push(`solved cell ${i + 1} changed from "${st.solvedName[i]}" to "${c.name}" (Rule 7.2: earned answers are not re-revealed)`);
      if (!c.mine && !c.revealed) problems.push(`unsolved cell ${i + 1} is not marked as revealed`);
    });
    if (cells.filter((c) => c.mine).length !== solved) problems.push(`${cells.filter((c) => c.mine).length} solved cells on the board for ${solved} right answers`);
    const end = await page.evaluate(() => ({
      label: (document.querySelector('.playing-wrap .gf-status-left .gf-label, .playing-wrap .gf-status-left')?.textContent || '').replace(/\s+/g, ' ').trim(),
      clock: (document.querySelector('.playing-wrap .ttt-clock')?.textContent || '').trim(),
    }));
    if (end.label !== `FILLED ${solved}/9`) problems.push(`the status label reads "${end.label}", expected "FILLED ${solved}/9"`);
    if (timedOut && end.clock !== '0:00') problems.push(`the clock reads ${end.clock} after the time ran out, expected 0:00`);
    return problems;
  },
};
