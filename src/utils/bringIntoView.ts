// The one "keep it in view" behaviour of the games (GAME_DESIGN_CONSTRAINTS Rule 4.9). Pure DOM helpers, called only
// from effects and event handlers, never during render. No game scrolls the page itself.
//
// `scrollIntoView` is not used: it knows neither the sticky nav (it parks things under it) nor the on-screen keyboard.
import { durations } from "../motion/tokens";
import { stageEnter } from "../motion/variants";

/** A vertical span in client coordinates (what getBoundingClientRect returns). */
export interface Span { top: number; bottom: number }

/** Air kept between the thing brought in and the edge of the band. */
const MARGIN = 12;
/** The same air when the game is taller than the band and every pixel shows more of it. */
const TIGHT = 4;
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
  const bottom = top + (vv?.height ?? window.innerHeight);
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
 * Runs `run` once `el` holds still (position in the page, height, page length), so a glide or an entrance is measured
 * at its end. Dropped the moment the player scrolls or types: the page is theirs then. Returns a cancel function.
 */
function whenSettled(el: Element, run: () => void, minMs: number): () => void {
  const start = performance.now();
  let stillSince = start;
  let last: number[] = [];
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const type of ["wheel", "touchmove", "keydown"] as const) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (!el.isConnected) return stop();
    const r = el.getBoundingClientRect();
    const now = performance.now();
    const next = [r.top + window.scrollY, r.height, document.documentElement.scrollHeight];
    if (last.length === 0 || next.some((v, i) => Math.abs(v - last[i]) > 0.5)) { stillSince = now; last = next; }
    if ((now - start >= minMs && now - stillSince >= STILL_MS) || now - start > SETTLE_CAP_MS) {
      stop();
      run();
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  for (const type of ["wheel", "touchmove", "keydown"] as const) window.addEventListener(type, stop, { capture: true, passive: true });
  raf = requestAnimationFrame(tick);
  return stop;
}

/** The message line that belongs to a frame: the shell's slot, or the popup's own inline line online. */
const messageLine = (scope: Element) => scope.querySelector(".feedback-slot, .feedback-inline");

/**
 * A game just mounted (start, Play again, an online round): show all of it when it fits the band. When it does not,
 * the answer row with its message line ends at the band's bottom; a game without an answer row shows its top.
 * An online round counts with what stands under it (timer, opponents, the way out). When only that makes it too
 * tall, it shows from the game's top: the whole game, and as much of the rest as the band takes.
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
    if (whole.height <= band.bottom - band.top || !row) return bringIntoView(box);
    const rowBox = row.getBoundingClientRect();
    const line = messageLine(game)?.getBoundingClientRect();
    scrollByY(Math.max(rowBox.bottom, line?.bottom ?? 0) - (band.bottom - TIGHT));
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

/** A keyboard is at least this tall; the browser's own bars sliding away stay well under it. */
const KEYBOARD_MIN = 120;

/**
 * The on-screen keyboard went away (an answer was sent): the page still sits where the field needed it, with the
 * board half under the nav. Shows the game again, or its result when it ended meanwhile. Returns an unsubscribe.
 */
export function showGameAfterKeyboard(frame: Element): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  let width = vv.width;
  let low = vv.height;
  let cancel: (() => void) | undefined;
  const onResize = () => {
    // Another width is a turned phone or a resized window, not a keyboard.
    if (Math.abs(vv.width - width) > 1) low = vv.height;
    width = vv.width;
    low = Math.min(low, vv.height);
    if (vv.height - low < KEYBOARD_MIN) return;
    low = vv.height;
    cancel?.();
    const end = frame.querySelector(".endseq-score");
    cancel = end ? bringEndIntoView(end) : bringGameIntoView(frame);
  };
  vv.addEventListener("resize", onResize);
  return () => {
    cancel?.();
    vv.removeEventListener("resize", onResize);
  };
}

/** A message line this far under its field shares the space above the keyboard with it. One further down (Contexto's
 *  buttons stand between) would cost the board that room: its own message brings it in. */
const LINE_REACH = 60;

/** Pixels to scroll so `span` (as it stands now) ends where the least scrolling would have put it from where the player
 *  was: `moved` is how far the view has travelled since then, by the browser's own hand. */
export const deltaSince = (span: Span, band: Span, moved: number): number =>
  deltaFor({ top: span.top + moved, bottom: span.bottom + moved }, band, "top") - moved;

/** Where the top of what the player sees stands in the page. */
const viewTop = () => window.scrollY + (window.visualViewport?.offsetTop ?? 0);

/** The answer field, with its message line, just above the keyboard and no higher; as it was at `from` (a viewTop) when
 *  that shows it already. Its list opens over the board, or down where there is room (AutoCompleteInput's placeList). */
function bringFieldIntoView(field: Element, from: number) {
  const { top, bottom } = field.getBoundingClientRect();
  const game = field.closest(".om-stage--play, .playing-wrap") ?? field.closest(".gf");
  const line = (game && messageLine(game)?.getBoundingClientRect().bottom) ?? bottom;
  const end = line > bottom && line - bottom <= LINE_REACH ? line : bottom;
  scrollByY(deltaSince({ top, bottom: end }, visibleBand(), viewTop() - from));
}

/** A keyboard slides in over several resizes and the browser may scroll to the field after it; the last of it is this long ago. */
const KEYBOARD_STILL_MS = 100;
/** The browser's own scroll to the field comes within this. */
const FOLLOW_MS = 1500;

/**
 * The on-screen keyboard came up over a focused answer field: puts the field just above it, measured from where the page
 * stood when the field was pressed, so what the browser scrolled too far by itself is taken back. Only a keyboard counts. The
 * browser's bars sliding, a zoom or a turned phone move nothing, and the first scroll or key makes the page the
 * player's. Returns an unsubscribe.
 */
export function showFieldAboveKeyboard(field: Element): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  let { width, height, scale } = vv;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let from: number | null = null;
  let upAt = -Infinity;
  const following = () => performance.now() - upAt < FOLLOW_MS;
  const settle = () => {
    timer = undefined;
    const turned = Math.abs(vv.width - width) > 1 || vv.scale !== scale;
    const shrunk = height - vv.height;
    ({ width, height, scale } = vv);
    if (turned || shrunk <= -KEYBOARD_MIN) drop();
    else if (shrunk >= KEYBOARD_MIN) upAt = performance.now();
    if (following() && document.activeElement === field) bringFieldIntoView(field, (from ??= viewTop()));
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(settle, KEYBOARD_STILL_MS);
  };
  const onScroll = () => { if (timer !== undefined || following()) wait(); };
  const onPress = () => { from = viewTop(); };
  const onFocus = () => { from ??= viewTop(); };
  const drop = () => { from = null; upAt = -Infinity; };
  vv.addEventListener("resize", wait);
  vv.addEventListener("scroll", onScroll);
  window.addEventListener("scroll", onScroll, { passive: true });
  field.addEventListener("pointerdown", onPress);
  field.addEventListener("focus", onFocus);
  field.addEventListener("blur", drop);
  for (const type of ["wheel", "touchmove", "keydown"] as const) window.addEventListener(type, drop, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    vv.removeEventListener("resize", wait);
    vv.removeEventListener("scroll", onScroll);
    window.removeEventListener("scroll", onScroll);
    field.removeEventListener("pointerdown", onPress);
    field.removeEventListener("focus", onFocus);
    field.removeEventListener("blur", drop);
    for (const type of ["wheel", "touchmove", "keydown"] as const) window.removeEventListener(type, drop, true);
  };
}
