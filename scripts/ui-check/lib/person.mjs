// Tapping like a person: scroll only until the thing is just on the screen, then tap it. Playwright's own click centres
// what it scrolls to, which hides how far down the page the player really is after the tap (and so what they cannot see).
export async function tap(loc, opts = {}) {
  await loc.first().waitFor({ state: 'visible', timeout: opts.timeout ?? 15_000 });
  await loc.first().evaluate((el) => {
    const r = el.getBoundingClientRect(), vh = document.documentElement.clientHeight;
    const bar = [...document.querySelectorAll('nav')].reduce((m, n) => { const b = n.getBoundingClientRect(); return /sticky|fixed/.test(getComputedStyle(n).position) && b.top <= 1 ? Math.max(m, b.bottom) : m; }, 0);
    const by = r.bottom > vh - 8 ? r.bottom - vh + 8 : r.top < bar + 8 ? r.top - bar - 8 : 0;
    if (by) window.scrollBy({ top: by, behavior: 'instant' });
  });
  await loc.click(opts);
}
