// "We must not have games that are not consistent" (owner, 2026-12-25). The same part of every game, measured in the
// same state and compared: the value most games have is the standard, a game that differs is the odd one out.
//   partsInPage(state)  runs in the page (audit page.evaluate) → { '<part>': value }   state: idle | playing | wrong | end
//   oddOnes(rows, exceptions) → [{ part, value, standard, games }]   rows: [{ id, parts }]
// A game that rightly differs is listed in CONSISTENCY_EXCEPTIONS with its reason; a part a game does not have (Wordle has
// no answer field) is not compared, unless every game must have it (EVERY_GAME: then its absence is the finding). Numbers are px and may differ by TOL.

export const TOL = 1;

/** { game, part, why }: approved differences only. `part` as measured below. Adding one is an owner decision. */
export const CONSISTENCY_EXCEPTIONS = [
  { game: 'wordle', part: 'end: buttons', why: 'one word a day, so there is no Play again (GAME_DESIGN_CONSTRAINTS, accepted deviations)' },
  { game: 'contexto', part: 'end: buttons', why: 'one player a day, so there is no Play again (same row)' },
  // Not confirmed by the owner yet (asked 2026-12-25); without his yes the game writes its points like the others.
  { game: 'fan-favorites', part: 'right answer: how the points are written', why: '"+34 fans said it!" tells the player where the points come from, which is what the game is about' },
];

/** Every game has these; a part that disappears is a difference too, not a part that is left out. */
export const EVERY_GAME = ['idle: title size', 'idle: Play label', 'playing: title size', 'playing: status row left text size', 'playing: status row right text size', 'playing: exit label',
  'wrong: message text size', 'end: kind of end screen', 'end: buttons', 'end: how the points are written'];
/** { game, part, why }: a part the game does not have by design. */
export const WITHOUT_PART = [
  { game: 'wordle', part: 'wrong: message text size', why: 'the colours of the tiles are the answer to a wrong word' },
  { game: 'who-would-win', part: 'wrong: message text size', why: 'a vote cannot be wrong; a miss here is Skip' },
];

/** "Correct! +20" → "+N": how a right answer's message writes its points; null when it names none. */
export const pointsIn = (text) => { const m = /\+\d.*$/.exec(String(text || '').trim()); return m ? m[0].replace(/\d[\d.,]*/g, 'N') : null; };

/** Runs in the page. */
export function partsInPage(state) {
  const out = {};
  const shown = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const first = (sel, root = document) => [...root.querySelectorAll(sel)].find(shown) || null;
  const h = (el) => Math.round(el.getBoundingClientRect().height * 2) / 2;
  const fs = (el) => Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10;
  const words = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const type = (el) => { const s = getComputedStyle(el); return `${s.fontFamily.split(',')[0].replace(/["']/g, '')} ${s.fontWeight}${s.textTransform === 'none' ? '' : ` ${s.textTransform}`}`; };
  const put = (part, value) => { if (value != null && value !== '') out[`${state}: ${part}`] = value; };

  const title = first('.stage-col h1, main h1');
  if (title) { put('title size', fs(title)); put('title type', type(title)); }

  if (state === 'idle') {
    const play = first('.stage-col .idle button.btn-primary');
    if (play) { put('Play label', words(play)); put('Play height', h(play)); put('Play text size', fs(play)); }
    return out;
  }

  const wrap = document.querySelector('.playing-wrap');
  if (state === 'playing' && wrap) {
    const status = first('.gf-status', wrap);
    if (status) for (const [side, sel] of [['left', '.gf-status-left'], ['right', '.gf-status-right']]) {
      const el = first(sel, status);
      if (el) { put(`status row ${side} text size`, fs(el)); put(`status row ${side} type`, type(el)); }
    }
    const field = first('input:not([type="hidden"])', wrap);
    if (field) {
      put('answer field height', h(field));
      put('answer field text size', fs(field));
      // "Guess the player…" and "Guess the team…" are one pattern: the noun belongs to the game.
      if (field.placeholder) put('answer field hint', field.placeholder.replace(/\b(?:the|an?) (?:player|team|club|answer|winner)\b/i, 'the <noun>'));
      let host = field.parentElement, btn = null;
      while (host && host !== wrap && !(btn = first('button.btn', host))) host = host.parentElement;
      if (btn) {
        put('submit label', words(btn));
        put('submit height', h(btn));
        const f = field.getBoundingClientRect(), b = btn.getBoundingClientRect();
        const beside = b.left >= f.right - 1 || b.right <= f.left + 1;
        put('answer field and button', !beside ? 'button under the field' : Math.abs(f.height - b.height) <= 1 ? 'side by side, one height' : 'side by side, two heights');
      }
    }
    const exit = first('.exit-link');
    if (exit) { put('exit label', words(exit)); put('exit text size', fs(exit)); }
  }

  if (state === 'wrong') {
    const msg = first('.feedback-slot > *');
    if (msg) { put('message text size', fs(msg)); put('message type', type(msg));
      const field = wrap && first('input:not([type="hidden"])', wrap);
      if (field) put('message place', msg.getBoundingClientRect().top >= field.getBoundingClientRect().bottom - 1 ? 'under the answer field' : 'above the answer field');
    }
  }

  if (state === 'end') {
    const place = wrap && first('.scorepanel-line', wrap);
    put('kind of end screen', place ? 'in place, the board stays' : 'a screen of its own');
    const root = document.querySelector('.stage-inner') || document;
    const btns = [...(first('.scorepanel-actions', root) || root).querySelectorAll('button.btn, a.btn')].filter(shown);
    if (btns.length) {
      put('buttons', btns.map(words).join(' · '));
      put('button height', Math.max(...btns.map(h)));
      put('button text size', fs(btns[0]));
    }
    // The points: the biggest number on the end screen (the clock and the round counter are smaller).
    const num = first('.scorepanel-line .tnum', root) || [...root.querySelectorAll('.tnum')].filter(shown).sort((a, b) => fs(b) - fs(a))[0];
    if (num) put('how the points are written', words(num.closest('.scorepanel-pts') || num.parentElement).replace(/\d[\d.,]*/g, 'N'));
    if (num) put(place ? 'score text size (in place)' : 'score text size (screen of its own)', fs(num));
  }
  return out;
}

/** `parts` of EVERY_GAME a game does not show → [{ part, games }]. */
export function missingParts(rows, { every = EVERY_GAME, without = WITHOUT_PART } = {}) {
  return every.map((part) => ({ part, games: rows.filter((r) => !(part in r.parts) && !without.some((x) => x.game === r.id && x.part === part)).map((r) => r.id) })).filter((m) => m.games.length);
}

/** The odd ones out per part. A part fewer than 3 games have is not compared; without a majority every value is listed. */
export function oddOnes(rows, exceptions = CONSISTENCY_EXCEPTIONS) {
  const parts = new Map();
  for (const { id, parts: p } of rows) for (const [part, value] of Object.entries(p)) {
    if (exceptions.some((x) => x.game === id && x.part === part)) continue;
    if (!parts.has(part)) parts.set(part, []);
    parts.get(part).push({ id, value });
  }
  const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= TOL : a === b);
  const odd = [];
  for (const [part, list] of parts) {
    if (list.length < 3) continue;
    const votes = list.map((x) => ({ value: x.value, n: list.filter((y) => same(x.value, y.value)).length }));
    const top = votes.reduce((a, b) => (b.n > a.n ? b : a));
    if (top.n === list.length) continue;
    const groups = new Map();
    for (const x of list) if (!same(x.value, top.value)) groups.set(x.value, [...(groups.get(x.value) || []), x.id]);
    for (const [value, games] of groups) odd.push({ part, value, standard: top.value, games, share: `${top.n} of ${list.length} games` });
  }
  return odd;
}
