// The one "keep it in view" behaviour of the games (GAME_DESIGN_CONSTRAINTS Rule 4.9). Pure DOM helpers, called only
// from effects and event handlers, never during render. No game scrolls the page itself.
//
// `scrollIntoView` is not used: it knows neither the sticky nav (it parks things under it) nor the on-screen keyboard.
import { durations } from "../motion/tokens";
import { expectedKeyboardPx, keyboardPx } from "./answerKeyboard";
import { stageEnter } from "../motion/variants";

/** A vertical span in client coordinates (what getBoundingClientRect returns). */
export interface Span { top: number; bottom: number }

/** Air kept between the thing brought in and the edge of the band. */
const MARGIN = 12;
/** The same air when the game is taller than the band and every pixel shows more of it. */
const TIGHT = 4;
/** The message line between the lifted answer row and the keyboard (ui.css --kb-line). */
const LINE_PX = 28;
/** Gap between a field and its list. */
export const LIST_GAP = 8;
/** How long the layout must hold still before it is measured. */
const STILL_MS = 80;
/** Give up waiting for a layout that never settles. */
const SETTLE_CAP_MS = 1500;

/** What the player can really see: from the bottom of the sticky nav to the bottom of the visual viewport, so the
 *  on-screen keyboard is left out. */
export function visibleBand(): Span {
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  // The keyboard either shrinks the visual viewport or lies over the page (answerKeyboard.ts).
  const bottom = Math.min(top + (vv?.height ?? window.innerHeight), window.innerHeight - keyboardPx());
  const nav = document.querySelector("nav.nav3");
  return { top: nav ? Math.max(top, nav.getBoundingClientRect().bottom) : top, bottom };
}

/** Pixels to scroll so `span` sits in `band`: 0 when it is already visible, else the least that shows it. A span
 *  taller than the band aligns its `anchor` edge. */
export function deltaFor(span: Span, band: Span, anchor: "top" | "bottom"): number {
  if (span.top >= band.top - 0.5 && span.bottom <= band.bottom + 0.5) return 0;
  const room = band.bottom - band.top - (span.bottom - span.top);
  const margin = Math.min(MARGIN, Math.max(0, room / 2));
  const toTop = span.top - (band.top + margin);
  const toBottom = span.bottom - (band.bottom - margin);
  if (room < 0) return anchor === "top" ? toTop : toBottom;
  return span.top < band.top ? toTop : toBottom;
}

/** Smooth; at once under reduced motion ("instant" names it: "auto" would follow the page's scroll-behavior, unset now, UI-25). */
function scrollByY(delta: number) {
  if (Math.abs(delta) < 1) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollBy({ top: delta, behavior: reduce ? "instant" : "smooth" });
}

/** Brings an element (or a span) into the visible band with the least scrolling. No-op when it is visible. */
export function bringIntoView(target: Element | Span, anchor: "top" | "bottom" = "top") {
  const span = target instanceof Element ? target.getBoundingClientRect() : target;
  scrollByY(deltaFor(span, visibleBand(), anchor));
}

/**
 * Runs `run` once `el` holds still (position in the page, height, page length, the keyboard), so a glide or an entrance is measured
 * at its end. Dropped the moment the player scrolls, presses or types: the page is theirs then. Returns a cancel function.
 */
function whenSettled(el: Element, run: () => void, minMs: number): () => void {
  const start = performance.now();
  let stillSince = start;
  let last: number[] = [];
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const type of ["wheel", "touchmove", "pointerdown", "keydown"] as const) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (!el.isConnected) return stop();
    const r = el.getBoundingClientRect();
    const now = performance.now();
    const next = [r.top + window.scrollY, r.height, document.documentElement.scrollHeight, keyboardPx()];
    if (last.length === 0 || next.some((v, i) => Math.abs(v - last[i]) > 0.5)) { stillSince = now; last = next; }
    if ((now - start >= minMs && now - stillSince >= STILL_MS) || now - start > SETTLE_CAP_MS) {
      stop();
      run();
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  for (const type of ["wheel", "touchmove", "pointerdown", "keydown"] as const) window.addEventListener(type, stop, { capture: true, passive: true });
  raf = requestAnimationFrame(tick);
  return stop;
}

/** Where the message line of a frame rests: the end of its rail (the line itself may be stuck to the screen's edge). */
const messageLine = (scope: Element) => scope.querySelector(".feedback-rail");

/**
 * A game just mounted (start, Play again, an online round): show all of it when it fits the band. When it does not,
 * the answer row with its message line ends at the band's bottom; a game without an answer row shows its top.
 * An online round counts with what stands under it (timer, opponents, the way out). When only that makes it too
 * tall, it shows from the game's top: the whole game, and as much of the rest as the band takes.
 * On touch, a game with an answer field also gives the keyboard its room now, because the page does not move for it later:
 * the board clears it as far as the game's top allows.
 * A board that dealt itself (GameArea's dealOnMount) moves nothing: nobody asked for it.
 */
export function bringGameIntoView(frame: Element): () => void {
  if (frame.closest("[data-untouched]")) return () => {};
  const round = frame.closest(".om-stage--play");
  const game = round ?? frame.closest(".playing-wrap") ?? frame;
  return whenSettled(game, () => {
    const band = visibleBand();
    const box = game.getBoundingClientRect();
    const row = frame.querySelector(".gf-inputrow");
    const whole = round ? frame.getBoundingClientRect() : box;
    if (!row) return bringIntoView(box);
    const rowBox = row.getBoundingClientRect();
    const line = messageLine(game)?.getBoundingClientRect();
    const delta = whole.height <= band.bottom - band.top
      ? deltaFor(box, band, "top")
      : Math.max(rowBox.bottom, line?.bottom ?? 0) - (band.bottom - TIGHT);
    const keyboard = expectedKeyboardPx();
    const board = frame.querySelector(".gf-board")?.getBoundingClientRect();
    if (!keyboard || !board) return scrollByY(delta);
    const covered = board.bottom + rowBox.height + LINE_PX - (window.innerHeight - keyboard);
    scrollByY(Math.max(delta, Math.min(covered, whole.top - band.top - MARGIN)));
  }, stageEnter.duration * 1000);
}

/**
 * A game ended in place: the whole game when it fits, else its frame, else the score panel (result and buttons) with as much of the
 * board above it as the band takes.
 */
export function bringEndIntoView(panel: Element): () => void {
  return whenSettled(panel, () => {
    const band = visibleBand();
    const box = panel.getBoundingClientRect();
    const game = panel.closest(".playing-wrap, .om-stage--play, .om-stage--results")?.getBoundingClientRect() ?? box;
    if (game.height <= band.bottom - band.top) return bringIntoView(game);
    // Only "Report a problem" under it makes it too tall (a rank up on a phone held sideways): the frame alone, score to buttons.
    const frame = panel.closest(".playing-wrap .gf")?.getBoundingClientRect();
    if (frame && frame.height <= band.bottom - band.top) return bringIntoView(frame);
    const shown = box.top >= band.top && box.bottom <= band.bottom;
    // Shown with room to spare under the game while the board is cut above: scrolled too far, come back up.
    if (shown && (game.top >= band.top || game.bottom >= band.bottom - MARGIN)) return;
    bringIntoView(game, "bottom");
  }, durations.base * 1000);
}

/** A line joined a result that is already shown (RankUpLine): its score panel, or the online results, stays in view. */
export function keepEndInView(line: Element): () => void {
  return bringEndIntoView(line.closest(".gf")?.querySelector(".endseq-score") ?? line);
}
