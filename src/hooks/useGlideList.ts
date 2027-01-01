import { useLayoutEffect, type RefObject } from "react";

/** Past `--list-glide` (ui.css .glide-list). */
const GLIDE_MS = 400;

/** While a guess list (.glide-list) grows by a row, its box says so (`data-gliding`): the stage then hugs it instead of
 *  trailing behind (AutoHeight). `change`: what makes it grow; 0 or false at the start. */
export function useGlideList(box: RefObject<HTMLElement | null>, change: number | boolean) {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !change) return;
    el.setAttribute("data-gliding", "");
    const done = setTimeout(() => el.removeAttribute("data-gliding"), GLIDE_MS);
    return () => clearTimeout(done);
  }, [box, change]);
}

/** How long a new row that opened below the best ones stays in sight: as long as its message. */
const SHOWN_MS = 1500;

/** Keeps row `index` of a full list in sight while it opens, then the list goes back to its top, the best guesses, unless the
 *  player has scrolled or touched it. The list alone moves, never the page. Returns a cancel function. */
export function followRow(list: HTMLElement, index: number, reduce: boolean): () => void {
  const start = performance.now();
  let last = start;
  let raf = 0;
  const back = setTimeout(() => list.scrollTo({ top: 0, behavior: reduce ? "instant" : "smooth" }), SHOWN_MS);
  const types = ["wheel", "touchstart", "pointerdown"] as const;
  const stop = () => {
    cancelAnimationFrame(raf);
    clearTimeout(back);
    for (const type of types) list.removeEventListener(type, stop);
  };
  for (const type of types) list.addEventListener(type, stop, { passive: true });
  const tick = () => {
    const row = list.querySelectorAll<HTMLElement>(".glide-row")[index];
    const now = performance.now();
    if (!row) return;
    const top = row.offsetTop;
    const goal = Math.max(Math.min(list.scrollTop, top), top + row.offsetHeight - list.clientHeight);
    const left = goal - list.scrollTop;
    const over = now - start >= GLIDE_MS;
    // scrollTop is whole pixels on some screens: the last small steps would round away, so they go at once.
    if (left !== 0) list.scrollTop = reduce || over || Math.abs(left) < 3 ? goal : goal - left * Math.exp(-(now - last) / 60);
    last = now;
    if (!over) raf = requestAnimationFrame(tick);
  };
  tick();
  return stop;
}
