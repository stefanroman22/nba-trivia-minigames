// The one "keep it in view" behaviour of the games (GAME_DESIGN_CONSTRAINTS Rule 4.9). Pure DOM helpers, called only
// from effects and event handlers, never during render. No game scrolls the page itself.
//
// `scrollIntoView` is not used: it knows neither the sticky nav (it parks things under it) nor the on-screen keyboard.
import { durations } from "../motion/tokens";
import { keyboardPx } from "./answerKeyboard";
import { stageEnter } from "../motion/variants";

/** A vertical span in client coordinates (what getBoundingClientRect returns). */
export interface Span { top: number; bottom: number }

/** Air kept between the thing brought in and the edge of the band. */
const MARGIN = 12;
/** The same air when the game is taller than the band and every pixel shows more of it. */
const TIGHT = 4;
/** Air between the sticky header and the top of a card that does not fit the screen. */
const CARD_GAP = 8;
/** What the lifted answer row paints around itself (ui.css `[data-kb] .gf-action`). */
const ROW_EDGE = 8;
/** A smooth scroll of this distance is over well within this. */
const GLIDE_MS = 700;
/** Under this height (a phone held sideways) the answer row can start below the screen: then it comes first. */
const LOW_SCREEN = 480;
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

/** Something that has to be on the screen: where it ends, and where what comes with it ends (its message line, some air). */
export interface Must { bottom: number; with: number }

/** Pixels to scroll so `span` sits in `band`: 0 when it is already visible, else the least that shows it. A span
 *  taller than the band shows its top. */
export function deltaFor(span: Span, band: Span): number {
  if (span.top >= band.top - 0.5 && span.bottom <= band.bottom + 0.5) return 0;
  const room = band.bottom - band.top - (span.bottom - span.top);
  const margin = Math.min(MARGIN, Math.max(0, room / 2));
  return span.top < band.top || room < 0 ? span.top - (band.top + margin) : span.bottom - (band.bottom - margin);
}

/**
 * Where the page rests for a game's card (Rule 4.9), in page coordinates: at the very top when the card fits the
 * screen from there down to its last control (`bottom`), else with the card's top just under the header and never
 * further. Only when `must` would be off the screen from there (the answer row sideways, a result's buttons) does the
 * page go on until `must.with` is on it too.
 */
export function restFor(card: Span, view: number, nav: number, must?: Must): number {
  if (card.bottom <= view) return 0;
  const top = Math.max(0, card.top - nav - CARD_GAP);
  return must && must.bottom > top + view ? must.with - view : top;
}

/** Layout position on the page (offsetTop chain): a box that is still sliding or scaling in reports where it will end up. */
export function layoutTop(el: HTMLElement): number {
  let top = 0;
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}

/** How far an AutoHeight box still has to glide: its content already has the final height. */
export function glideLeft(box: Element | null | undefined): number {
  const inner = box?.firstElementChild;
  return box instanceof HTMLElement && inner instanceof HTMLElement ? inner.offsetHeight - box.offsetHeight : 0;
}

const layoutBottom = (el: HTMLElement) => layoutTop(el) + el.offsetHeight;
/** Where the header ends when it is stuck to the top. */
const navHeight = () => document.querySelector<HTMLElement>("nav.nav3")?.offsetHeight ?? 0;
/** The screen as it is with the page at its top: a phone browser's bar is back then, whatever it does now. */
const restView = () => Math.min(window.innerHeight, document.documentElement.clientHeight);

/** The card on the page once its glides are over: its top, and the end of its last control (its own padding left out). */
function cardSpan(shell: HTMLElement): Span {
  const inner = shell.querySelector<HTMLElement>(".stage-inner");
  const padding = inner ? parseFloat(getComputedStyle(inner).paddingBottom) || 0 : 0;
  const end = layoutBottom(inner ?? shell) + glideLeft(shell.querySelector(".om-body")) - padding;
  const controls = [...shell.querySelectorAll<HTMLElement>("button, a[href]")].map(layoutBottom);
  return { top: layoutTop(shell), bottom: controls.length > 0 ? Math.min(end, Math.max(...controls)) : end };
}

/** The scroll position with the card's top just under the header. */
const cardTopY = (shell: HTMLElement) => Math.max(0, layoutTop(shell) - navHeight() - CARD_GAP);

/** `restFor`, measured on a stage's card (`.stage-shell`). */
export function restingY(shell: HTMLElement, must?: Must): number {
  const span = cardSpan(shell);
  const view = restView();
  // On the home page other content stands around the card: seen whole where it is, it stays there.
  if (!shell.closest(".game-page") && layoutTop(shell) >= window.scrollY + navHeight() && span.bottom <= window.scrollY + view) return window.scrollY;
  return restFor(span, view, navHeight(), must);
}

/** The buttons of a result: solo in place, solo on its own screen, online. */
const RESULT = ".endseq-score, .scorepanel-actions, .om-result-actions";
/** A result's buttons with air under them, or `fallback` when this card has none. */
export function resultMust(shell: Element, fallback?: HTMLElement): Must | undefined {
  const panel = shell.querySelector<HTMLElement>(RESULT) ?? fallback;
  if (!panel) return undefined;
  const bottom = layoutBottom(panel);
  // A score at the top of the game (Career Path) stays on screen with the buttons when the two fit.
  const game = shell.querySelector<HTMLElement>(".gf");
  const room = game ? restView() - navHeight() - (bottom - layoutTop(game)) : -1;
  return { bottom, with: bottom + (room < 0 ? MARGIN : Math.min(MARGIN, room / 2)) };
}

/** Smooth; at once under reduced motion ("instant" names it: "auto" would follow the page's scroll-behavior, unset now, UI-25). */
function scrollToY(y: number) {
  if (Math.abs(y - window.scrollY) < 1) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: y, behavior: reduce ? "instant" : "smooth" });
}

/** Brings an element into the visible band with the least scrolling. No-op when it is visible. */
export function bringIntoView(target: Element) {
  scrollToY(window.scrollY + deltaFor(target.getBoundingClientRect(), visibleBand()));
}

/** A run is loading in the card: up to its top when the page stands lower, never down. The board that follows decides where
 *  the page rests, so a tall game does not go up for its loader and down again. */
export function bringCardTopIntoView(shell: HTMLElement) {
  scrollToY(Math.min(window.scrollY, cardTopY(shell)));
}

/**
 * The phone's keyboard is up and has lifted the answer `row` (answerKeyboard.ts): the page glides up until the board ends above it,
 * at most to the card's top. Returns the glide back to where it rested, which does nothing once the player has scrolled;
 * null when the row covers nothing.
 */
export function clearBoardOf(row: HTMLElement): (() => void) | null {
  const shell = row.closest<HTMLElement>(".stage-shell");
  const board = row.closest(".gf")?.querySelector<HTMLElement>(".gf-board");
  if (!shell || !board) return null;
  const from = window.scrollY;
  const longest = document.documentElement.scrollHeight - window.innerHeight;
  const goal = Math.min(from + layoutBottom(board) + ROW_EDGE - layoutTop(row), cardTopY(shell), longest);
  if (goal - from < 1) return null;
  const start = performance.now();
  scrollToY(goal);
  return () => {
    const y = window.scrollY;
    const gliding = performance.now() - start < GLIDE_MS && y >= from - 1 && y <= goal + 1;
    if (gliding || Math.abs(y - goal) <= 2) scrollToY(withMessage(row, from));
  };
}

/** Where a game takes its answer: the row with the field, or Wordle's own keys. */
const ANSWER_ROW = ".gf-inputrow, .wk";
/** `y`, moved down just enough that the message under the game is on screen, or its place when the list shows it (IN_LIST). */
function withMessage(inGame: Element, y: number): number {
  const game = inGame.closest(".playing-wrap, .om-stage--play");
  const rail = game?.querySelector<HTMLElement>(".feedback-rail");
  const line = rail?.firstElementChild;
  if (!rail || !(line instanceof HTMLElement) || !line.querySelector(".gf-feedback, .gf-feedback-heard.is-followed")) return y;
  return Math.max(y, layoutBottom(rail) + TIGHT - window.innerHeight);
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

/** The page's next place on its way down from `y` to `goal`, `ms` after the last one: what the board grew meanwhile (`grown`) at
 *  once, so the answer row holds still, and the rest gliding, nearly there when the message has faded in. */
export function followY(y: number, goal: number, grown: number, ms: number): number {
  const at = Math.min(goal, y + Math.max(0, grown));
  const left = (goal - at) * Math.exp((-4 * ms) / (durations.base * 1000));
  return left < 1 ? goal : goal - left;
}

/**
 * A message came in under the game, below the screen: the page moves the least that shows it. When the guess makes the board
 * longer (Who Are Ya's new row) the page grows along with it, frame by frame, so the answer row holds still and there is one
 * movement, not a second scroll once the board has stopped. Only down, and never against the player: a scroll, press or key
 * ends it, and so does a page that stands higher than it was put. Not with the keyboard up: the row and its line stand above
 * that. Returns a cancel function.
 */
export function bringMessageIntoView(line: HTMLElement): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let put = window.scrollY; // where the page was left last
  let place = layoutBottom(line); // where the line stands on the page: it moves while the board grows
  let last = start;
  let stillSince = start;
  let still = 0; // frames without a change: on a slow phone one frame can last longer than STILL_MS
  let raf = 0;
  const types = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const type of types) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    const now = performance.now();
    const y = window.scrollY;
    if (!line.isConnected || y < put - 1) return stop();
    const grown = layoutBottom(line) - place;
    if (grown !== 0) { place += grown; stillSince = now; still = 0; } else still++;
    if (keyboardPx() === 0) {
      const goal = withMessage(line, y);
      if (goal > y) window.scrollTo({ top: reduce ? goal : followY(y, goal, grown, now - last), behavior: "instant" });
    }
    put = window.scrollY;
    last = now;
    if ((now - start >= 2 * durations.base * 1000 && still >= 3 && now - stillSince >= STILL_MS) || now - start > SETTLE_CAP_MS) return stop();
    raf = requestAnimationFrame(tick);
  };
  for (const type of types) window.addEventListener(type, stop, { capture: true, passive: true });
  tick();
  return stop;
}

/**
 * A game just mounted (start, Play again, an online round): the page rests where `restFor` says. On a phone held sideways an
 * answer row that would be off the screen from there ends, with its message line, at the screen's bottom.
 * A board that dealt itself (GameArea's dealOnMount) moves nothing: nobody asked for it.
 */
export function bringGameIntoView(frame: Element): () => void {
  const shell = frame.closest<HTMLElement>(".stage-shell");
  if (!shell || frame.closest("[data-untouched]")) return () => {};
  return whenSettled(shell, () => {
    const row = restView() < LOW_SCREEN ? frame.querySelector<HTMLElement>(ANSWER_ROW) : null;
    // The rail, not the line in it: that may be stuck to the screen's edge.
    const line = shell.querySelector<HTMLElement>(".feedback-rail");
    const bottom = row ? layoutBottom(row) : 0;
    scrollToY(restingY(shell, row ? { bottom, with: Math.max(bottom, line ? layoutBottom(line) : 0) + TIGHT } : undefined));
  }, stageEnter.duration * 1000);
}

/** A result, or the bar under a finished online board (`panel`), is in: the same rest, with the result's buttons on screen.
 *  `swapping`: the stage is still fading the board out, so what stands there now is not the result yet. */
export function bringEndIntoView(panel: HTMLElement, swapping = false): () => void {
  const shell = panel.closest<HTMLElement>(".stage-shell");
  if (!shell) return () => {};
  return whenSettled(shell, () => scrollToY(restingY(shell, resultMust(shell, panel))), (swapping ? 2 * stageEnter.duration : durations.base) * 1000);
}
