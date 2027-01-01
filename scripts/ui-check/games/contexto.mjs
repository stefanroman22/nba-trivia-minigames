// Adapter: LeContexto (src/Game Renderers/Contexto.tsx). A hidden secret player; any number of guesses, each shows its
// similarity rank (#1 = the secret); Give up reveals the secret. Score 350, −10 per guess past the tenth, floor 100; a
// give-up scores 0. Ends in place: the secret card flips to the name, the guess list stays, input → 1.5 s loader → ScorePanel
// (Close game ONLY, like Wordle: solo Contexto is once per day, a replay would hit the 423 lock).
//
// Server gate (backend/trivia/wordle_daily.py + views.contexto_daily_play): ONE solo play per Europe/Paris day per account OR
// per device id (the same localStorage `nba-mg:wordle-device-id` Wordle uses; a fresh browser context = a fresh device);
// Play reads `GET daily-status` `{ locked, next_reset_at, day }`, loads that day's question, and only then records the
// play (`POST daily-play` → `{ day, next_reset_at }`, 423 when another tab won the race). Throttle `contexto-play`
// 20/h (account, or IP for guests). So every scenario runs as its own brand-new account (`freshAccount: true`), like
// Wordle. Online Contexto (the relay deals the round) has no lock.
//
// Feedback copy: a miss pops `#<rank>` in good (≤ 25) / brand (≤ 100) / bad colour (accepted deviation: the rank is
// the answer), the solve `Correct! +<score>` in good, a give-up `It was <name>` in bad. The driver's Rule 6.0 text check is
// replaced by `feedback.copy` below (the game's own copy).
//
// Right answer: the question payload `{ schema, game: 'contexto', qid, day, secret, ranking: [[person_id, rank], …] }`
// the page received (dev questions store / prod manifest-v3 host; online the round the relay dealt, helpers payloads):
// the secret AND the whole ranking are in the captured data. Fallback: fiber — Contexto props `gameInfo[0]`. The typed text must resolve through the game's own name
// lookup (the captured autocomplete list: resolveIds, then pickGuessId prefers the round's secret, so a secret that shares its name with
// another player is still typed); the secret is typed only when pickGuessId(resolveIds(text), secret) is the secret.
// Misses are players ranked 20 / 80 / 400 / 5 … in the ranking whose name resolves to exactly themselves (never an ambiguous
// name, so a miss can not turn into the secret or a namesake); never repeated.
import { contextoScore } from '../../../src/utils/gameScoring.ts';
import { L } from '../lib/pagemap.mjs';
import { answerFrom, capNames, fiberRound, lookupIds, nextTurn, normAnswer, payloads, pickGuessId, pressGiveUp, scoreProblem, shellIsOver, typeAndConfirm } from './helpers.mjs';

const bucket = (rank) => (rank <= 25 ? 'good' : rank <= 100 ? 'brand' : 'bad');
/** Ranks the misses aim for (clamped to the pool): one per colour bucket first. */
const TARGETS = [20, 80, 400, 5, 150, 40, 700, 10, 250, 60];

/** Guess rows so far; null once the solve row is up (the game is ending: nextTurn waits for the end). */
const readState = (page) => page.evaluate(() => {
  if (document.querySelector('.playing-wrap .cx-row.is-win')) return null;
  if (!document.querySelector('.playing-wrap .gf-inputrow input')) return null;
  return `rows ${document.querySelectorAll('.playing-wrap .cx-row').length}`;
});

const isQuestion = (b) => b && typeof b === 'object' && !Array.isArray(b) && b.game === 'contexto' && b.secret && Array.isArray(b.ranking);

/** In the page, from before the guess: when its row first stood whole in the list (`ms`; 3px over the edge is whole: on a screen with
 *  one dot per pixel followRow's last steps round away). `tops`: time, scroll, row top, row height, list height per frame. */
function watchRow(name) {
  cancelAnimationFrame(window.__cxSeen?.raf);
  const w = (window.__cxSeen = { ms: null, tops: [], raf: 0 }), start = performance.now();
  const look = () => {
    const list = document.querySelector('.playing-wrap .cx-list'), row = list && [...list.querySelectorAll('.cx-row')].find((r) => r.querySelector('.cx-row-name')?.textContent.trim() === name);
    if (row) {
      const a = list.getBoundingClientRect(), b = row.getBoundingClientRect(), t = Math.round(performance.now() - start);
      if (w.tops.length < 12) w.tops.push([t, Math.round(list.scrollTop), Math.round(b.top - a.top), Math.round(b.height), Math.round(a.height)]);
      if (b.height >= (parseFloat(getComputedStyle(list).getPropertyValue('--list-row')) || 44) - 1 && b.top >= a.top - 3 && b.bottom <= a.bottom + 3) { w.ms = t; return; }
    }
    w.raf = requestAnimationFrame(look);
  };
  look();
}

/**
 * The guess list after a miss: at most one row taller than before, no taller once it is full (then it scrolls inside), and the new row,
 * wherever its rank puts it, is whole in the list with its rank in the rank's colour (it stays there 1.5 s, hooks/useGlideList.ts followRow).
 */
async function checkList(page, ctx, guess, rank) {
  if (!ctx.audit) return; // played by a check of something else
  const st = ctx.state, bad = (measured, expected) => ctx.audit.violation('guess-list', { selector: '.cx-list', measured: `${measured} after guess ${st.guesses}`, expected });
  const inView = await page.waitForFunction(() => window.__cxSeen.ms !== null, null, { timeout: 1500, polling: 100 }).then(() => true, () => false);
  if (!inView) bad(`"${guess}" was never whole in the list (${await page.evaluate(() => JSON.stringify(window.__cxSeen))})`, 'the newest guess in sight');
  await page.waitForTimeout(450); // the row has opened
  const row = await page.evaluate(([name, token]) => {
    const r = [...document.querySelectorAll('.playing-wrap .cx-row')].find((e) => e.querySelector('.cx-row-name')?.textContent.trim() === name), num = r?.querySelector('.cx-row-rank');
    const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: `color: var(--${token})` })), want = getComputedStyle(probe).color;
    probe.remove();
    return { text: num?.textContent.trim() ?? null, colour: num && getComputedStyle(num).color, want };
  }, [guess, bucket(rank)]);
  if (row.text !== `#${rank}` || row.colour !== row.want) bad(`"${guess}" stands there with ${row.text} in ${row.colour}`, `#${rank} in var(--${bucket(rank)}) ${row.want}`);
  const now = await page.evaluate(() => {
    const list = document.querySelector('.playing-wrap .cx-list'), [a, b] = [...list.querySelectorAll('.cx-row')].map((r) => r.getBoundingClientRect());
    return { h: list.clientHeight, full: list.scrollHeight > list.clientHeight + 2, step: b ? b.top - a.top : a.height };
  });
  const was = st.list;
  st.list = now;
  if (was && now.h - was.h > now.step + 1) bad(`the list grew ${now.h - was.h}px`, `one row (${Math.round(now.step)}px) at most`);
  if (was?.full && now.h !== was.h) bad(`the full list went from ${was.h} to ${now.h}px`, 'a full list keeps its height and scrolls inside');
  if (st.guesses > 7 && !now.full) bad(`${st.guesses} rows and nothing to scroll`, 'at most 7 rows at once, the rest scrolls inside');
  if (now.full && !was?.full) await ctx.audit.inView('with a full guess list', [{ selector: '.playing-wrap .gf-inputrow input', what: 'the answer field' }, { selector: '.playing-wrap .gf-inputrow button', what: 'the submit button' }], { typing: true });
}

export default {
  id: 'contexto',
  path: '/contexto',
  growsPerTurn: true, // the guess list opens one row per guess until it is full (accepted deviation from Rule 6.2; checkList: no more than that)
  online: true,
  lives: null,
  partialMisses: 3, // three misses (one per rank colour), then the secret
  giveUpAfter: 9, // `giveup`: more misses than the list shows at once (3 to 7 rows), then Give up
  latencyPlan: (t) => t === 2, // two misses, then the secret (played to the end)
  timerMs: null,
  pointsPerCorrect: null,
  playAgain: false, // the locked result: Close game only
  idleAfterPlay: 'games.idleNote', // Close game lands on "Next secret player available in …", not on Play
  freshAccount: true, // every scenario is its own account + fresh device id (once-per-day gate)
  feedback: {
    selector: '.feedback-slot > *',
    // `truth` of a miss is `#<rank>`, of the solve `Correct! +<score>`. Both are only heard: a miss shows its rank in its row (checkList).
    copy: (t, r) => [
      ...(r.text === t.truth ? [] : [`"${r.text}" instead of "${t.truth}"`]),
      ...(!t.correct && r.drawn ? [`"${r.text}" is drawn under the field, where the row in the list shows it already`] : []),
    ],
  },
  scenarios: {
    perfect: true, // the secret on the first guess → 350
    wrong: 'every miss is only a rank and the game never ends on its own: the only loss path is Give up, driven by `giveup` (nine misses, then Give up)',
    partial: true, // three misses (rank colours good / brand / bad), then the secret → 350
    timeout: 'no clock in Contexto',
    giveup: true, // nine misses, then Give up: the secret is revealed (Rule 7.3), 0 points
    'daily-lock': true, // after a finished play (nine misses, Give up): reload → countdown note, no Play, rail item disabled
  },
  labels: { giveup: 'nine misses, then give up (the secret is revealed)', partial: 'three misses, then the secret' },

  expectedScore(turns) {
    return turns.some((t) => t.correct) ? contextoScore(turns.length) : 0;
  },

  async answer(page, ctx, { correct }) {
    const st = ctx.state;
    const keyOf = () => readState(page);
    if (!st.key) st.key = (await nextTurn(page, keyOf, null, shellIsOver)).key;
    if (!st.q) {
      st.names = await capNames(ctx);
      st.resolve = lookupIds(st.names);
      st.tried = new Set();
      st.guesses = 0;
      st.q = await answerFrom(ctx, 'the secret player',
        async () => {
          for (const b of (await payloads(ctx, 'contexto')).reverse()) if (isQuestion(b)) return b;
          return null;
        },
        async () => {
          const f = await fiberRound(ctx, 'gameInfo');
          const q = f && f.rows[0];
          return isQuestion({ game: 'contexto', ...q }) ? q : null;
        });
      st.ranks = [...st.q.ranking].sort((a, b) => a[1] - b[1]);
    }
    const { secret } = st.q;
    let guess, truth, rank;
    if (correct) {
      const inRanking = new Set(st.q.ranking.map((e) => e[0]));
      guess = [secret.full_name, ...(secret.aliases || [])].find((c) => pickGuessId(st.resolve(c), secret.person_id, (id) => inRanking.has(id)) === secret.person_id);
      if (guess == null) throw new Error(`contexto: no text resolves to the secret (${secret.full_name}) in the game's name lookup`);
      rank = 1;
    } else {
      const want = Math.min(TARGETS[st.guesses % TARGETS.length], st.ranks.length);
      const nameOf = new Map(st.names.map((n) => [n.id, n.full_name]));
      const ok = ([pid, r]) => r > 1 && !st.tried.has(pid) && nameOf.has(pid) && ((ids) => ids.length === 1 && ids[0] === pid)(st.resolve(nameOf.get(pid)));
      const pick = st.ranks.find((e) => e[1] >= want && ok(e)) || st.ranks.find(ok);
      if (!pick) throw new Error('contexto: no resolvable non-secret player in the captured ranking and names list');
      st.tried.add(pick[0]);
      guess = nameOf.get(pick[0]);
      rank = pick[1];
    }
    st.guesses++;
    await page.evaluate(watchRow, guess);
    await typeAndConfirm(page, guess, { confirm: L(page, 'games.cxSubmit') });
    const next = await nextTurn(page, keyOf, st.key, shellIsOver, { timeout: 20_000 });
    st.key = next.key;
    if (!next.over) await checkList(page, ctx, guess, rank);
    return correct
      ? { over: next.over, truth: `Correct! +${contextoScore(st.guesses)}`, meta: { bucket: 'good' } }
      : { over: next.over, truth: `#${rank}`, meta: { bucket: bucket(rank) } };
  },

  isOver: shellIsOver,

  /** Give up: the popup names the secret in the bad colour, then the end sequence runs. */
  async giveUp(page, ctx) {
    const top = await page.waitForFunction(() => document.querySelector('.playing-wrap .cx-list').scrollTop < 1, null, { timeout: 3000 }).then(() => true, () => false);
    if (!top && ctx.audit) ctx.audit.violation('guess-list', { selector: '.cx-list', measured: 'still scrolled down 3 s after the last guess', expected: 'back at its top, the best guesses' });
    await pressGiveUp(page, ctx, ctx.state.q.secret.full_name);
  },

  /** In place: the secret card names the player (visible), the guess list stays (one row per guess), no Play again. */
  async endReveal(page, ctx, turns) {
    const problems = [];
    const { secret } = ctx.state.q;
    const won = turns.some((t) => t.correct);
    const points = await scoreProblem(page, ctx, this.expectedScore(turns));
    if (points) problems.push(points);
    const end = await page.evaluate(() => {
      const card = document.querySelector('.playing-wrap .cx-reveal');
      const name = card && card.querySelector('.cx-row-name');
      const label = card && card.querySelector('.cx-reveal-label');
      const vis = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden' && +getComputedStyle(el).opacity > 0.5;
      return {
        card: !!card, good: card ? card.classList.contains('is-good') : false, brand: card ? card.classList.contains('is-brand') : false,
        name: name ? name.textContent.trim() : null, nameVisible: vis(name), label: label ? label.textContent.trim() : null,
        rows: document.querySelectorAll('.playing-wrap .cx-row').length,
        again: [...document.querySelectorAll('.stage-inner button')].some((b) => /^Play again$/.test((b.textContent || '').trim()) && b.getBoundingClientRect().height > 0),
      };
    });
    if (!end.card) problems.push('no secret-player card at the end');
    else {
      if (normAnswer(end.name || '') !== normAnswer(secret.full_name)) problems.push(`the secret card shows "${end.name}", the secret was ${secret.full_name}`);
      else if (!end.nameVisible) problems.push(`the secret's name "${end.name}" is not visible`);
      if (end.label !== 'The secret player') problems.push(`the secret card is still labelled "${end.label}"`);
      if (won ? !end.good : !end.brand) problems.push(`the secret card is not in its ${won ? 'won (is-good)' : 'given-up (is-brand)'} state`);
    }
    if (end.rows !== turns.length) problems.push(`${end.rows} guess rows stay on the board for ${turns.length} guesses`);
    if (end.again && !ctx.online) problems.push('the end screen offers Play again, but a replay only hits the daily lock (423)');
    return problems;
  },

  /** After the finished play and a reload (the driver's daily-lock scenario): countdown note, disabled rail item. */
  async checkLocked(page) {
    const problems = [];
    const note = await L(page, 'games.idleNote').first().textContent({ timeout: 2000 }).catch(() => null);
    if (!/^\s*Next secret player available in (\d+h( \d+m)?|\d+m|a moment)\.\s*$/.test(note || '')) problems.push(`idle note reads "${(note || '').trim()}", expected "Next secret player available in <n>h <n>m."`);
    const railState = () => page.evaluate(() => {
      const vis = (el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
      const items = [...document.querySelectorAll('button.rail-item, button.rail-chip')].filter((b) => /Contexto/i.test(b.textContent || '') && vis(b));
      return items.map((b) => ({ cls: b.className, disabled: b.disabled }));
    });
    let items = await railState();
    for (let i = 0; i < 20 && !(items.length && items.every((b) => b.disabled)); i++) { await page.waitForTimeout(250); items = await railState(); }
    if (!items.length) problems.push('no visible LeContexto item in the game rail');
    else if (!items.every((b) => b.disabled)) problems.push('the LeContexto rail item is still enabled after the daily play');
    return problems;
  },
};
