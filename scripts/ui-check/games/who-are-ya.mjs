// Adapter: Who Are Ya (src/Game Renderers/WhoAreYa.tsx). A blurred headshot of a mystery player, 8 guesses; every
// guess must be a player from the shared names list (anything else, or a repeat, costs nothing and is not used here).
// A miss adds a feedback row of chips and sharpens the photo; a right guess scores by its misses (whoAreYaScore) ("Correct! +N",
// N varies, so the answer result carries `points`); the 8th miss scores 0. Wrong copy is "Not him" (FEEDBACK.notHim; the
// 8th too: the ordinary wrong copy, Rule 6.3). Ends in place: reveal card + EndSequence loader (1.5 s) → ScorePanel.
//
// Right answer: the question payload `{ schema, game: 'who-are-ya', qid, player }` the page received (capQuestions:
// dev from the questions store, prod from the manifest-v3 host). The photo is a Wikimedia Commons file (or the
// silhouette), whose URL carries no person_id, so the newest payload is taken.
// Fallback: fiber — WhoAreYa props `gameInfo`. The typed text must resolve through the game's own name lookup
// (utils/questions.ts buildNameLookup over the captured autocomplete list, canonical names and aliases): the adapter
// rebuilds resolveIds + pickGuessId (a name shared by two players resolves to the round's mystery, WhoAreYa.tsx), types the
// mystery's full name (or an alias) only when pickGuessId(resolveIds(text), mystery) is the mystery, and a wrong guess is a
// player whose name resolves to exactly HIMSELF (never an ambiguous name), never repeated.
// End reveal: the revealed name is always checked; the sharp photo too, unless (a) the mystery has no free photo
// (person_id in public/photos/player-photos.json `none`, or in neither `nba` nor `commons`: PlayerPhoto shows the
// documented .waya-silhouette--none from the first frame and makes no request, noPhotoFor), or (b) the mystery's own
// headshot request failed at the connection level on the runner (cdn.nba.com / Commons, ctx.failedRequests): then
// the silhouette is accepted, the blur is not checkable and a note metric says so (photoEndProblem).
import { whoAreYaScore } from '../../../src/utils/gameScoring.ts';
import { isRunnerNetworkFailure } from '../lib/fixtures.mjs';
import { L } from '../lib/pagemap.mjs';
import { answerFrom, capNames, capQuestions, fiberRound, lookupIds, nextTurn, normAnswer, pickGuessId, pressGiveUp, scoreProblem, shellIsOver, typeAndConfirm } from './helpers.mjs';

const MAX_GUESSES = 8;
const NBA_HEADSHOT = /^\/headshots\/nba\/latest\/\d+x\d+\/(\d+)\.png$/;

/** A failed request (`{ url, error }`, game-driver watchFailedRequests) shows the runner's network blocked this
 *  mystery's headshot: a connection-level error (lib/fixtures.mjs isRunnerNetworkFailure, the same list the console
 *  audit downgrades) on cdn.nba.com for THIS person_id (the id parsed from the path, never a substring), or on a
 *  *.wikimedia.org host (the Commons fallback: its file path carries no person_id, so any Commons failure counts).
 *  An HTTP 404/5xx (a response, not a failed request), a DNS or certificate error, another id or host: not blocked. */
export function isBlockedHeadshot(failed, personId) {
  return (failed || []).some(({ url, error } = {}) => {
    if (!isRunnerNetworkFailure(error)) return false;
    let u;
    try { u = new URL(url); } catch { return false; }
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'cdn.nba.com') {
      const m = NBA_HEADSHOT.exec(u.pathname);
      return !!m && personId != null && Number(m[1]) === Number(personId);
    }
    return /(^|\.)wikimedia\.org$/.test(u.hostname);
  });
}

/** True when the mystery has no free photo, so PlayerPhoto shows the silhouette by design (mirrors
 *  src/utils/playerPhotos.ts photoSource: `nba` wins, then `none`, then a `commons` entry; an id in none of them has
 *  no photo either). `map` is the parsed /photos/player-photos.json `{ nba: number[], commons: {id: …}, none: number[] }`.
 *  A missing or malformed map or id is false: a failed read must never excuse a silhouette. */
export function noPhotoFor(map, personId) {
  const id = Number(personId);
  if (!map || typeof map !== 'object' || personId == null || !Number.isFinite(id)) return false;
  if (!Array.isArray(map.nba) || !map.commons || typeof map.commons !== 'object') return false; // not the photo map
  const has = (list) => Array.isArray(list) && list.includes(id);
  if (has(map.nba)) return false;
  if (has(map.none)) return true;
  return !Object.prototype.hasOwnProperty.call(map.commons, String(id));
}

/** The photo half of endReveal (pure). `filter`: computed filter of .waya-photo, null when the frame is gone;
 *  `silhouette`: the "no photo" silhouette (not the pending placeholder) is shown; `noPhoto`: the mystery has no free
 *  photo (noPhotoFor), so the silhouette is the documented picture. null = fine, else the problem. */
export function photoEndProblem({ filter, silhouette, failed, personId, noPhoto = false }) {
  if (filter != null) return /^(none|blur\(0(px)?\))$/.test(filter) ? null : `the photo is still blurred at the end (${filter})`;
  const blocked = isBlockedHeadshot(failed, personId);
  if (silhouette && (noPhoto || blocked)) return null; // no free photo, or the runner's network blocked the headshot: blur not checkable, name checked
  return blocked
    ? 'no .waya-photo and no silhouette at the end, although the headshot request failed: the photo frame is gone'
    : 'no .waya-photo at the end and no failed headshot request: the headshot is missing from the photo map or the silhouette replaced it, so the blur could not be checked';
}

/** Feedback rows so far; null once the reveal card is up (the game is ending: nextTurn waits for the end). */
const readState = (page) => page.evaluate(() => {
  if (document.querySelector('.playing-wrap .waya-reveal')) return null;
  if (!document.querySelector('.playing-wrap .gf-inputrow input')) return null;
  return `rows ${document.querySelectorAll('.playing-wrap .waya-row').length}`;
});

export default {
  id: 'who-are-ya',
  growsPerTurn: true, // the guess list opens one row per guess (accepted deviation from Rule 6.2)
  path: '/who-are-ya',
  online: true,
  lives: MAX_GUESSES, // 8 guesses: partial = 7 would end the game on the 8th, so partialMisses says how many to spend
  partialMisses: 2,
  giveUpAfter: 2, // `giveup`: two misses on the board, then Give up
  latencyPlan: (t) => t === 2, // two misses, then the right player
  timerMs: null,
  pointsPerCorrect: null, // varies: the answer result carries `points`
  scenarios: {
    perfect: true, // right first guess
    wrong: true, // eight misses → the mystery is revealed, 0 points
    partial: true, // two misses, then the right player
    timeout: 'no clock in Who Are Ya',
    giveup: true, // two misses, then Give up: the mystery is revealed, 0 points
    'daily-lock': 'not a daily game (any number of plays per day)',
  },

  expectedScore(turns) {
    return turns.some((t) => t.correct) ? whoAreYaScore(turns.filter((t) => !t.correct).length) : 0;
  },

  async answer(page, ctx, { correct }) {
    const st = ctx.state;
    const keyOf = () => readState(page);
    if (!st.key) st.key = (await nextTurn(page, keyOf, null, shellIsOver)).key;
    if (!st.mystery) {
      const src = (await L(page, 'games.wayaPhoto').first().getAttribute('src', { timeout: 1000 }).catch(() => null)) || '';
      const id = Number((/\/(\d+)\.png/.exec(src) || [])[1]) || null;
      // Id-space assumption: the autocomplete list's `id` is the question payload's `player.person_id` (buildNameLookup
      // keys on NamesEntry.id; the game itself compares guessed.person_id === mystery.person_id). A mismatch would show
      // up as a right answer that the game scores wrong, or as no-wrong-player.
      st.names = await capNames(ctx);
      st.resolve = lookupIds(st.names);
      st.wrong = 0;
      st.tried = new Set();
      st.mystery = await answerFrom(ctx, `mystery ${id ?? '(no photo)'}`,
        async () => {
          const qs = await capQuestions(ctx, 'who-are-ya');
          const hit = id == null ? qs[qs.length - 1] : qs.filter((q) => q.player.person_id === id).pop();
          return hit ? hit.player : null;
        },
        async () => {
          const f = await fiberRound(ctx, 'gameInfo');
          const q = f && f.rows[0];
          const p = q && (q.player || q);
          return p && p.full_name && (id == null || p.person_id === id) ? p : null;
        });
    }
    const m = st.mystery;
    let guess;
    if (correct) {
      guess = [m.full_name, ...(m.aliases || [])].find((c) => pickGuessId(st.resolve(c), m.person_id) === m.person_id);
      if (guess == null) throw new Error(`who-are-ya: no text resolves to the mystery (${m.full_name}) in the game's name lookup`);
    } else {
      const pick = st.names.find((n) => n.id !== m.person_id && !st.tried.has(n.id) && ((ids) => ids.length === 1 && ids[0] === n.id)(st.resolve(n.full_name)));
      if (!pick) throw new Error('who-are-ya: no guaranteed-wrong player available (no captured autocomplete list)');
      st.tried.add(pick.id);
      guess = pick.full_name;
    }
    const points = correct ? whoAreYaScore(st.wrong) : null;
    if (!correct) st.wrong++;
    await typeAndConfirm(page, guess, { confirm: L(page, 'games.confirmGuess') });
    const next = await nextTurn(page, keyOf, st.key, shellIsOver, { timeout: 20_000 });
    st.key = next.key;
    return { over: next.over, truth: correct ? m.full_name : 'Not him', points };
  },

  isOver: shellIsOver,

  /** Give up: the same end as running out of guesses, with the name in the message. */
  async giveUp(page, ctx) {
    await pressGiveUp(page, ctx, ctx.state.mystery.full_name);
  },

  /** In place: the reveal card names the mystery, the photo is sharp (or the silhouette, when the mystery has no free
   *  photo or the runner's network blocked its headshot), one feedback row per guess (the right one marked). */
  async endReveal(page, ctx, turns) {
    const problems = [];
    const m = ctx.state.mystery;
    const won = turns.some((t) => t.correct);
    const points = await scoreProblem(page, ctx, this.expectedScore(turns));
    if (points) problems.push(points);
    const card = await page.evaluate(() => {
      const e = document.querySelector('.playing-wrap .waya-reveal');
      const img = document.querySelector('.playing-wrap .waya-photo');
      return {
        reveal: e ? { name: (e.querySelector('.waya-reveal-name')?.textContent || '').trim(), visible: e.getBoundingClientRect().height > 0, won: e.classList.contains('is-won') } : null,
        filter: img ? getComputedStyle(img).filter : null,
        silhouette: !!document.querySelector('.playing-wrap .waya-silhouette--none:not(.player-photo-pending)'),
        rows: document.querySelectorAll('.playing-wrap .waya-row').length,
        correctRows: document.querySelectorAll('.playing-wrap .waya-row.is-correct').length,
      };
    });
    if (!card.reveal || !card.reveal.visible) problems.push('no reveal card with the mystery player at the end');
    else if (normAnswer(card.reveal.name) !== normAnswer(m.full_name)) problems.push(`the reveal card names "${card.reveal.name}", the mystery was ${m.full_name}`);
    else if (card.reveal.won !== won) problems.push(`reveal card is-won=${card.reveal.won} after a ${won ? 'win' : 'loss'}`);
    // The app's own photo map, read once per play through the page (same origin, no runner-network host); a failed
    // read stays null and means noPhoto false.
    if (ctx.state.photoMap === undefined) {
      ctx.state.photoMap = await page.evaluate(() => fetch('/photos/player-photos.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)).catch(() => null);
    }
    const noPhoto = noPhotoFor(ctx.state.photoMap, m.person_id);
    const photoProblem = photoEndProblem({ filter: card.filter, silhouette: card.silhouette, failed: ctx.failedRequests || [], personId: m.person_id, noPhoto });
    if (photoProblem) problems.push(photoProblem);
    else if (card.filter == null) ctx.audit.metrics.push({ kind: 'note', label: noPhoto ? 'who-are-ya mystery has no free photo (silhouette accepted, blur not checked)' : 'who-are-ya headshot blocked by the runner network (silhouette accepted, blur not checked)', value: m.person_id, unit: '', route: '/who-are-ya' });
    if (card.rows !== turns.length) problems.push(`${card.rows} feedback rows for ${turns.length} guesses`);
    if (card.correctRows !== (won ? 1 : 0)) problems.push(`${card.correctRows} rows marked correct after a ${won ? 'win' : 'loss'}`);
    return problems;
  },
};
