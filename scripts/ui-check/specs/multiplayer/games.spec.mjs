// Multiplayer: one full online match per online-capable visible game (catalogue `online`: utils/roomSizes.ts
// NOT_ONLINE excludes who-would-win and coming-soon), pair A only (playwright config). A friend room on Play
// online, planned on the game → Start → the host plays the whole round right (`perfect`), then the joiner wrong (`wrong`, or `giveup` where
// that is the game's only loss), both with the single-player adapters (games/<id>.mjs) driven online by
// lib/mp-play.mjs: ctx.online, answers from the round the relay sent over the socket (lib/mp-pool.mjs). Tic-Tac-Toe is
// a turn duel (the adapter's `online` section). Asserted on both sides: layout of the playing screen, snap / CLS
// while playing, feedback after every answer, the waiting screen, results (headline, scores from the answers given,
// mirrored), the answer review. That friend rooms never credit points is Logic Check's (LC-ROOMS-08).
import { test, expect } from '../../lib/fixtures.mjs';
import { realUserAgent } from '../../lib/game-driver.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { checkResults, finishBoth, layoutBoth, openPair, releasePair, reviewRoundTrip, roomWithBoth, shotBoth, startRoom } from '../../lib/mp.mjs';
import { TTT_SCORES, lossScenario, playBoth, playDuel } from '../../lib/mp-play.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const ONLINE = playableGames().filter((g) => g.online);

/**
 * Stage snaps while playing online that are the same renderer resize the games suite already reports in single player
 * (notes/games.md "REAL findings"): the violation gets a note naming that check, so the judges merge them. Tic-Tac-Toe's
 * jump (final board → results) is online-only and gets no note.
 */
const GM_SAME = {
  'starting-five': 'same as GM-starting-five-perfect / -partial (the stage grows ~79 px in one frame as the EndSequence mounts)',
  'who-are-ya': 'same as GM-who-are-ya-* (the feedback feed adds a row per guess and grows the stage)',
  contexto: 'same as GM-contexto-* (the guess list grows the stage per guess)',
  'fan-favorites': 'same as GM-fan-favorites-perfect (a revealed long answer wraps and grows the stage)',
};
function markSameAsGames(game, p) {
  if (!GM_SAME[game]) return;
  for (const v of p.audit.violations) {
    if (v.rule === 'snap' && /stage-shell/.test(v.selector) && !/same as GM-/.test(v.note || '')) v.note = [v.note, GM_SAME[game]].filter(Boolean).join(' · ');
  }
}

/** In-page, per frame: what can be pressed on the opponent's turn (three frames in a row, so not a change under way), and the line
 *  through the winning three: how long it was on the board, its squares, and whether "See answers" has it too. */
function watchDuel() {
  const w = (window.__mpDuel = { theirTurns: 0, live: [], first: null, last: null, drawn: false, squares: [], review: false });
  const PARTS = { squares: '.ttt-cell', 'the field': '.gf-inputrow input', submit: '.gf-inputrow-actions button', Steal: '.ttt-steal' };
  const run = {};
  const tick = () => {
    const play = document.querySelector('.stage-inner .om-stage--play');
    const theirs = play?.querySelector('.ttt-turn:not(.is-you)')?.textContent.trim() === 'THEIR TURN' && !play.querySelector('.ttt-banner'); // decided: the old label is still leaving
    if (theirs) w.theirTurns++;
    for (const [name, sel] of Object.entries(PARTS)) {
      const els = theirs ? [...play.querySelectorAll(sel)] : [];
      run[name] = theirs && (!els.length || els.some((e) => !e.disabled)) ? (run[name] || 0) + 1 : 0;
      if (run[name] === 3 && !w.live.includes(name)) w.live.push(name);
    }
    const line = play?.querySelector('.ttt-won line');
    if (line) {
      w.first ??= performance.now();
      w.last = performance.now();
      w.drawn = +getComputedStyle(line).opacity > 0.9 && parseFloat(getComputedStyle(line).strokeDasharray) > 0.99;
      w.squares = [...play.querySelectorAll('.ttt-cell')].flatMap((c, i) => (c.classList.contains('is-on-line') ? [i + 1] : []));
    }
    if (document.querySelector('.modal-panel .ttt-won line')) w.review = true;
    requestAnimationFrame(tick);
  };
  tick();
}
/** In-page, per frame: the place of the player's photo on Wordle's finished board, at its largest: { w, h, whole on the screen }. */
function watchPhoto() {
  window.__mpPhoto = null;
  const tick = () => {
    const r = document.querySelector('.stage-inner .om-stage--play .wordle-photo:not(.player-photo-pending)')?.getBoundingClientRect(); // pending: its place is there, unseen
    if (r?.width && r.width * r.height >= (window.__mpPhoto?.w ?? 0) * (window.__mpPhoto?.h ?? 0)) window.__mpPhoto = { w: r.width, h: r.height, whole: r.top >= -1 && r.bottom <= innerHeight + 1 };
    requestAnimationFrame(tick);
  };
  tick();
}
/** In-page, per frame: a message drawn while Career Path's answer is on the board (from 0.3 s on: the one before may still fade). With
 *  `press`, "See full career" is pressed one second in, if a tap there would reach it: every card turns over and stays up long enough to
 *  read (`read`, ms; `up` of `cards`, `before`: turned over at the press). */
function watchAnswer(press) {
  const w = (window.__mpLastMiss = { answer: null, said: null, pressed: null, before: 0, read: 0, up: 0, cards: 0 });
  const tick = () => {
    const play = document.querySelector('.stage-inner .om-stage--play');
    if (play?.querySelector('.cp-reveal-name')) {
      w.answer ??= performance.now();
      const line = play.querySelector('.gf-feedback');
      if (line && performance.now() - w.answer > 300 && +getComputedStyle(line).opacity > 0.1) w.said = line.textContent.trim();
      const toggle = play.querySelector('.cp-toggle');
      if (press && w.pressed === null && toggle && performance.now() - w.answer > 1000) {
        const r = toggle.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && toggle.contains(hit)) { w.before = play.querySelectorAll('.cp-flip.is-flipped').length; w.pressed = performance.now(); toggle.click(); }
      }
      const rail = play.querySelector('.cp-rail.is-active');
      if (rail && w.pressed !== null && getComputedStyle(play).opacity === '1') {
        w.read = Math.round(performance.now() - w.pressed);
        w.cards = rail.querySelectorAll('.cp-card').length;
        w.up = Math.max(w.up, rail.querySelectorAll('.cp-flip.is-flipped').length);
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
}
const LINE_FLOOR_MS = 2200; // 2.7 s is meant: 0.95 s until it is drawn, then time to look at it

async function checkDuel(p) {
  const w = await p.page.evaluate(() => window.__mpDuel);
  const bad = (selector, measured, expected) => p.audit.violation('duel', { selector, measured: `${measured} on the ${p.label}'s screen`, expected });
  expect(w.theirTurns, `${p.label}: the opponent was on turn`).toBeGreaterThan(0);
  if (w.live.length) bad('.ttt-grid', `${w.live.join(', ')} not switched off on the opponent's turn`, 'squares, field, submit and Steal disabled until it is your turn (MP-3)');
  const ms = w.first === null ? 0 : Math.round(w.last - w.first);
  if (!ms) bad('.ttt-won', 'no line through the winning three', 'a line through the top row, which the host claimed (MP-23)');
  else {
    if (w.squares.join() !== '1,2,3') bad('.ttt-cell.is-on-line', `the line runs through squares ${w.squares.join(', ') || 'none'}`, 'squares 1, 2, 3: the top row, which the host claimed');
    if (!w.drawn) bad('.ttt-won', 'the line was not whole before the board went', 'drawn from end to end');
    if (ms < LINE_FLOOR_MS) bad('.ttt-won', `the won board stood ${ms} ms`, `about 2700 ms, at least ${LINE_FLOOR_MS}`);
  }
  if (!w.review) bad('.modal-panel .ttt-won', 'no line in See answers', 'the same line in See answers (MP-23)');
}

for (const g of ONLINE) {
  const adapter = adapterFor(g.id);
  const turnBased = !!(adapter && adapter.online && adapter.online.turnBased);
  const joinerScenario = adapter && (turnBased ? 'wrong' : lossScenario(adapter));
  const reason = !adapter ? 'no adapter for this game'
    : adapter.scenarios.perfect !== true ? `the adapter cannot play it right: ${adapter.scenarios.perfect}`
      : !joinerScenario ? 'the adapter has no losing scenario (wrong / giveup) for the joiner'
        : null;
  test.describe(() => {
    test.skip(!!reason, reason || '');
    // @catalog-family MP-GAME-<game>
    test(`[MP-GAME-${g.id}] ${g.name}: one full online match in a friend room (host all right, joiner ${turnBased ? 'only misses' : joinerScenario === 'giveup' ? 'gives up' : 'all wrong'}), results on both`, async ({ mp }) => {
      test.setTimeout(turnBased ? 300_000 : 420_000);
      const pair = await openPair(mp, '/online');
      const { host, joiner } = pair;
      await roomWithBoth(pair, g);
      await shotBoth(pair, 'lobby');
      await startRoom(pair);

      let want;
      if (turnBased) {
        for (const p of [host, joiner]) await p.page.evaluate(watchDuel);
        const duel = await playDuel(pair, adapter);
        host.audit.metrics.push({ kind: 'note', label: 'duel moves', value: duel.moves.map((m) => `${m.who}:${m.kind}@${m.cell + 1}`).join(' '), unit: '', route: host.audit.route });
        duel.passes.forEach((ms, i) => joiner.audit.metrics.push({ kind: 'timing', label: `turn ${i + 1} passed after`, value: ms, unit: 'ms', budget: 25_000 + 8000, route: joiner.audit.route }));
        want = { host: { outcome: 'win', score: TTT_SCORES.win }, joiner: { outcome: 'loss', score: TTT_SCORES.loss }, times: false };
      } else {
        if (g.id === 'wordle') for (const p of [host, joiner]) await p.page.evaluate(watchPhoto);
        if (g.id === 'career-path') { await host.page.evaluate(watchAnswer, true); await joiner.page.evaluate(watchAnswer, false); }
        const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: joinerScenario });
        expect(h.expected, 'the host\'s perfect round must outscore the joiner\'s').toBeGreaterThan(j.expected);
        if (g.id === 'wordle') for (const p of [host, joiner]) {
          const at = await p.page.evaluate(() => window.__mpPhoto);
          if (!at || at.w < 60 || at.h < 40 || !at.whole) p.audit.violation('answer-photo', { selector: '.wordle-photo', measured: at ? `${Math.round(at.w)}×${Math.round(at.h)}px${at.whole ? '' : ', partly off the screen'}` : 'no photo of the player on the finished board', expected: 'his photo (or its stand-in) in the keyboard\'s place, at least 60×40px and whole on the screen' });
        }
        if (g.id === 'career-path') {
          const last = await joiner.page.evaluate(() => window.__mpLastMiss);
          expect(last.answer, 'the answer came on the board after the last miss').not.toBeNull();
          if (last.said) joiner.audit.violation('feedback-drawn', { selector: '.gf-feedback', measured: `"${last.said}" under the name of the answer`, expected: 'nothing: after the last miss the message is only spoken (Rule 6.4)' });
          const read = await host.page.evaluate(() => window.__mpLastMiss);
          if (read.read < 3500 || !read.cards || read.up !== read.cards) host.audit.violation('career-read', { selector: '.cp-toggle', measured: read.pressed === null ? 'no toggle that can be pressed on the finished board' : `${read.up} of ${read.cards} cards turned over (${read.before} before the press), up for ${read.read} ms after it`, expected: '"See full career" turns every card over and keeps the board about 4 s' });
        }
        want = { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } };
      }
      await checkResults(pair, want);
      for (const p of [host, joiner]) markSameAsGames(g.id, p);
      // A friend room never credits points: Logic Check's LC-ROOMS-08 (spec §5 no-overlap).
      await layoutBoth(pair);
      await shotBoth(pair, 'results');
      await reviewRoundTrip(host, want.host.score);
      await reviewRoundTrip(joiner, want.joiner.score);
      if (turnBased) for (const p of [host, joiner]) await checkDuel(p);
      await finishBoth(pair);
    });
  });
}
