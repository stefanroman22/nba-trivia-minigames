// Where the page rests when a game's board comes in (GAME_DESIGN_CONSTRAINTS Rule 4.9 "One place to rest", MP-17), solo and online.
const GAP = 8; // between the header and a card that does not fit
const LOW = 480; // under this height the answer row comes first
const OFF = 3; // px

function measure() {
  const shell = document.querySelector('.stage-shell'), inner = shell.querySelector('.stage-inner') || shell, y = window.scrollY;
  const at = (e) => { const r = e.getBoundingClientRect(); return { top: r.top + y, bottom: r.bottom + y, h: r.height }; };
  const controls = [...shell.querySelectorAll('button, a[href]')].map(at).filter((r) => r.h > 0).map((r) => r.bottom);
  const row = shell.querySelector('.gf-inputrow');
  return {
    y, view: Math.min(innerHeight, document.documentElement.clientHeight), max: document.documentElement.scrollHeight - innerHeight,
    nav: document.querySelector('nav.nav3')?.offsetHeight ?? 0, top: at(shell).top,
    end: Math.min(at(inner).bottom - (parseFloat(getComputedStyle(inner).paddingBottom) || 0), Math.max(...controls, 0) || Infinity),
    row: row ? at(row).bottom : null,
  };
}

/** The page stands where the rule says: at its very top when the card fits from there down to its last control, else with the card's
 *  top just under the header; sideways it goes on until the answer row is on the screen. → null, or { measured, expected }. */
export async function restProblem(page) {
  const m = await page.evaluate(measure);
  const fits = m.end <= m.view + 1, top = Math.min(Math.max(0, m.top - m.nav - GAP), m.max);
  const want = fits ? 0 : top;
  if (Math.abs(m.y - want) <= OFF) return !fits && m.view < LOW && m.row !== null && m.row > m.y + m.view + OFF ? { measured: `the answer row ends ${Math.round(m.row - m.y - m.view)}px under the screen`, expected: 'sideways the answer row is on the screen' } : null;
  if (!fits && m.view < LOW && m.row > top + m.view && m.y > top && m.row <= m.y + m.view + 1 && m.row > m.y + m.view - 80) return null;
  return { measured: `the page rests at ${Math.round(m.y)}px (the card runs from ${Math.round(m.top)} to its last control at ${Math.round(m.end)}, the screen is ${m.view}px high)`, expected: fits ? 'the page at its very top: the card fits from there' : `${Math.round(top)}px: the card's top ${GAP}px under the header` };
}
