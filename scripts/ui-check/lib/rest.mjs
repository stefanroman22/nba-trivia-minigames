// Where the page rests when a game's board or its result comes in (GAME_DESIGN_CONSTRAINTS Rule 4.9 "One place to rest", MP-17), solo and
// online.
const GAP = 8; // between the header and a card that does not fit
const AIR = 12; // under a result's buttons, at most: less where a score at the top has to stay on the screen too
const LOW = 480; // under this height the answer row (Wordle: its keys) comes first
const OFF = 3; // px

function measure() {
  const shell = document.querySelector('.stage-shell'), inner = shell.querySelector('.stage-inner') || shell, y = window.scrollY;
  const at = (e) => { const r = e.getBoundingClientRect(); return { top: r.top + y, bottom: r.bottom + y, h: r.height }; };
  const controls = [...shell.querySelectorAll('button, a[href]')].map(at).filter((r) => r.h > 0).map((r) => r.bottom);
  const row = shell.querySelector('.gf-inputrow, .wk'), rail = shell.querySelector('.feedback-rail');
  const result = shell.querySelector('.endseq-score, .scorepanel-actions, .om-result-actions');
  return {
    y, view: Math.min(innerHeight, document.documentElement.clientHeight), max: document.documentElement.scrollHeight - innerHeight,
    nav: document.querySelector('nav.nav3')?.offsetHeight ?? 0, top: at(shell).top,
    end: Math.min(at(inner).bottom - (parseFloat(getComputedStyle(inner).paddingBottom) || 0), Math.max(...controls, 0) || Infinity),
    row: row && { bottom: at(row).bottom, with: Math.max(at(row).bottom, rail ? at(rail).bottom : 0) + 4 },
    result: result && { bottom: at(result).bottom },
  };
}

function problem(m, result) {
  const fits = m.end <= m.view + 1, top = Math.max(0, m.top - m.nav - GAP);
  const must = result ? m.result && { bottom: m.result.bottom, with: m.result.bottom + AIR } : m.view < LOW ? m.row : null;
  const late = !fits && must && must.bottom > top + m.view;
  const want = Math.min(fits ? 0 : late ? must.with - m.view : top, m.max);
  if (Math.abs(m.y - want) <= OFF || (late && result && m.y <= want && m.y >= want - AIR - OFF)) return null;
  return {
    measured: `the page rests at ${Math.round(m.y)}px (the card runs from ${Math.round(m.top)} to its last control at ${Math.round(m.end)}, the screen is ${m.view}px high)`,
    expected: fits ? 'the page at its very top: the card fits from there' : `${Math.round(want)}px: ${late ? `${result ? "the result's buttons" : 'the answer row with its message line'} at the screen's end` : `the card's top ${GAP}px under the header`}`,
  };
}

/** Once the page holds still: it stands where the rule says. At its very top when the card fits from there down to its last control,
 *  else with the card's top just under the header; what has to be on the screen (sideways the answer row, on a `result` its buttons)
 *  moves it on. `min`: the app may wait 1.5 s for the card to settle before it moves, so not before that. A slow machine gets some time to get there. → null, or { measured, expected }. */
export async function restProblem(page, { result = false, min = 2000 } = {}) {
  const start = Date.now(), until = start + min + 3500;
  for (let last = null, still = 0, bad = null; ; await page.waitForTimeout(200)) {
    const m = await page.evaluate(measure), key = JSON.stringify(m);
    still = key === last ? still + 1 : 0;
    last = key;
    if (still >= 3 && Date.now() - start >= min) { bad = problem(m, result); if (!bad) return null; }
    if (Date.now() > until) return bad ?? problem(m, result) ?? null;
  }
}
