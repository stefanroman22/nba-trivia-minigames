// Adapter: Guess the Series Winner (src/Game Renderers/PlayOffSeries.tsx). 5 rounds, pick one of two
// team buttons; the round reveals the winner (green/red card + "Correct! +N" / "It was the <winner>")
// and advances after 1.8 s; after the last round the game ends in place (RoundRecap + ScorePanel).
//
// Right answer: ctx.pool('playoff') (single player: captured HTTP JSON, capPool). The pool is `playoff`
// (GameUtils fetchGamePool("playoff", 5)): the bundled /data/playoff.json in dev, the manifest-v3 host's
// `playoff` chunks + `teams` lookup in prod. The round is the eyebrow "<round> · <season>" plus the two team
// names on the buttons (sides are swapped at random per round, so the pair is matched unordered); the row's
// `winner` is the answer. Fallback: fiber — PlayOffSeries props `seriesList` + hook 0 `currentIndex`.
// An empty pool fails loudly (`no-truth`): a round is only accepted when it matches a pool row.
//
// Points come from the app under test (appRepo()), never from the harness checkout: an app with
// src/utils/seriesDifficulty.ts pays by the level of the series (its SERIES_POINTS, gameScoring.ts); one without
// pays its catalogue `pointsPerCorrect` for every right pick.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appRepo } from '../../check-core/lib/stack.mjs';
import { visibleGames } from '../lib/games-catalog.mjs';
import { L } from '../lib/pagemap.mjs';
import { answerFrom, exactly, fiberRound, nextTurn, noTruth, recapReveal, shellIsOver } from './helpers.mjs';

const POOL = 'playoff';

const appUtil = (file) => path.join(appRepo(), 'src', 'utils', file);
const SCORING_FILE = appUtil('gameScoring.ts');
const DIFFICULTY_FILE = appUtil('seriesDifficulty.ts');
const hasLevels = existsSync(DIFFICULTY_FILE);
const hasPoints = existsSync(SCORING_FILE) && /^export const SERIES_POINTS\b/m.test(readFileSync(SCORING_FILE, 'utf8'));
/** What every right pick pays in an app without levels; null in one that pays by level. */
const flat = hasLevels ? null : visibleGames().find((g) => g.id === 'series-winner')?.pointsPerCorrect ?? null;

let scoring = null;
/** → the app's points for one series row, or null when it pays `flat`. Faults fail here, not at import: every suite imports this adapter. */
function loadScoring() {
  scoring ??= (async () => {
    if (hasLevels !== hasPoints) throw new Error(`series-winner: ${appRepo()} has only one of seriesDifficulty.ts and gameScoring.ts SERIES_POINTS`);
    if (!hasLevels) {
      if (!(flat > 0)) throw new Error(`series-winner: no numeric pointsPerCorrect in ${appRepo()}'s catalogue entry`);
      return null;
    }
    const { SERIES_POINTS } = await import(pathToFileURL(SCORING_FILE).href);
    const { seriesDifficulty } = await import(pathToFileURL(DIFFICULTY_FILE).href);
    return (row) => SERIES_POINTS[seriesDifficulty(row)];
  })();
  return scoring;
}

/** What the round shows: eyebrow + both team names, as a key and parts. */
async function readRound(page) {
  return page.evaluate(() => {
    const eb = document.querySelector('.playing-wrap .gf-eyebrow');
    const btns = [...document.querySelectorAll('.playing-wrap .gf-board button')];
    if (!eb || btns.length !== 2 || btns.some((b) => b.disabled || b.getAttribute('aria-disabled') === 'true')) return null;
    const names = btns.map((b) => (b.querySelector('span.font-display')?.textContent || '').trim());
    const eyebrow = eb.textContent.replace(/\s+/g, ' ').trim();
    if (!eyebrow || names.some((n) => !n)) return null;
    return { eyebrow, names, key: `${eyebrow}|${names.join('|')}` };
  });
}

/** The captured row for a shown round: same season, same unordered team pair. */
function matchRow(rows, r) {
  const season = r.eyebrow.split('·').map((s) => s.trim())[1];
  const pair = [...r.names].sort().join('|');
  return rows.find((x) => x.season === season && [x.team_a, x.team_b].sort().join('|') === pair) || null;
}

export default {
  id: 'series-winner',
  path: '/series-winner',
  typed: false, // no text field: not played at keyboard-390
  longest: [{ selector: '.playing-wrap .pos-team-name', text: 'Minnesota Timberwolves' }],
  next: [{ selector: '.playing-wrap .gf-board button', what: 'the first team to pick' }],
  online: true,
  lives: null,
  timerMs: null,
  pointsPerCorrect: flat, // null when the app pays by the level of the series: the answer result then carries `points`
  scenarios: {
    perfect: true,
    wrong: true,
    partial: true, // no lives: finish with a mix of right and wrong picks
    timeout: 'no clock in Series Winner (rounds wait for a pick)',
    giveup: 'Series Winner has no give-up control (only Close game, which abandons without an end state)',
    'daily-lock': 'not a daily game (any number of plays per day)',
  },

  async answer(page, ctx, { correct }) {
    const st = ctx.state;
    const levelPoints = await loadScoring();
    // Without the pool nothing can validate a round or know its winner: fail loudly, never accept any key.
    if (!(await ctx.pool(POOL)).length) noTruth(ctx, `${POOL} pool`, 'no playoff series in the round data');
    // A round is ready once its eyebrow and both names match one captured series: the eyebrow and the names
    // are separate SwapTexts, so a half-swapped round (new season, old teams) never counts as a turn.
    const keyOf = async () => {
      const x = await readRound(page);
      if (!x) return null;
      return matchRow(await ctx.pool(POOL), x) ? x.key : null;
    };
    if (!st.round) {
      await nextTurn(page, keyOf, null, shellIsOver);
      st.round = await readRound(page);
    }
    const r = st.round;
    const winner = await answerFrom(ctx, `series "${r.key}"`,
      async () => {
        const hit = matchRow(await ctx.pool(POOL), r);
        return hit ? hit.winner : null;
      },
      async () => {
        const f = await fiberRound(ctx, 'seriesList');
        const row = f && f.index != null ? f.rows[f.index] : null;
        return row && r.names.includes(row.winner) ? row.winner : null;
      });
    if (!r.names.includes(winner)) throw new Error(`series-winner: winner "${winner}" is not one of the shown teams ${r.names.join(' / ')}`);
    const pick = correct ? winner : r.names.find((n) => n !== winner);
    const btn = L(page, 'games.seriesPicks').filter({ has: page.locator('span.font-display', { hasText: exactly(pick) }) }).first();
    await btn.click();
    const next = await nextTurn(page, keyOf, r.key, shellIsOver);
    st.round = next.over ? null : await readRound(page);
    if (st.round && st.round.key !== next.key) st.round = null; // changed since: the next answer() re-reads it
    const row = matchRow(await ctx.pool(POOL), r);
    return { over: next.over, truth: winner, points: levelPoints && row ? levelPoints(row) : undefined };
  },

  expectedScore(turns) {
    const right = turns.filter((t) => t.correct);
    if (!hasLevels) return right.length * flat;
    return right.every((t) => t.points) ? right.reduce((sum, t) => sum + t.points, 0) : null;
  },

  isOver: shellIsOver,
  endReveal: recapReveal,
};
