import { useEffect, useRef, type RefObject } from "react";

// Bringing online play into view (MP-17): the stage when a new screen of a match begins (the round's own board is
// GameFrame's, src/utils/bringIntoView.ts), and the Multiplayer card when the code entry opens in it. The screens swap
// and glide to their height after the state change, so the page is steered for a short while instead of scrolled once.

/** Height of the sticky .nav3 header (Navigation.css). */
const NAV_H = 64;
/** The desktop layout: the card sits beside the stage and the page normally stays at the top (MiniGame.css). */
const DESKTOP_QUERY = "(min-width: 1200px)";
/** Space left around what is brought into view, when there is that much to spare. */
const ROOM = 10;
/** Space above a stage that doesn't fit: its border and the title's gap stay visible. */
const STAGE_GAP = 16;
/** The swap (0.34 s out, then in) and the height glide (0.3 s) are over well within this. */
const SETTLE_MS = 1200;
/** Never steer longer than this, even if the page is still moving. */
const MAX_MS = 2500;
const SAMPLE_MS = 80;
/** A smooth scroll that hasn't moved the page after this long isn't running (any more). */
const SCROLL_START_MS = 160;
const TEXT_FIELD = "input, textarea, select, [contenteditable]";
/** Input that scrolls the page by itself, as opposed to a press or a key. */
const scrolls = (e: Event) => e.type === "wheel" || e.type === "touchmove";

const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

/** Layout position on the page (offsetTop chain, as sectionTop does): a box that is still sliding or
 *  scaling in reports where it will end up. */
function layoutTop(el: HTMLElement): number {
  let top = 0;
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}

/** How far an AutoHeight box still has to glide: its content already has the final height. */
function glideLeft(box: Element | null | undefined): number {
  const inner = box?.firstElementChild;
  return box instanceof HTMLElement && inner instanceof HTMLElement ? inner.offsetHeight - box.offsetHeight : 0;
}
/** The stage's shell, plus the match screen inside it (.om-body), which the shell follows. */
const stageGlideLeft = (root: Element | null | undefined) =>
  glideLeft(root?.querySelector(".stage-inner")?.parentElement?.parentElement) + glideLeft(root?.querySelector(".om-body"));

/** The visible height: without the on-screen keyboard (a pinch zoom doesn't count). */
function viewHeight(): number {
  const vv = window.visualViewport;
  return vv && Math.abs(vv.scale - 1) < 0.01 ? vv.height : window.innerHeight;
}

/** `y`, moved just enough that a text field focused inside `box` stays visible. */
function withFocusedField(box: HTMLElement, y: number): number {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !box.contains(field) || !field.matches(TEXT_FIELD)) return y;
  const top = layoutTop(field);
  return Math.min(Math.max(y, top + field.offsetHeight + ROOM - viewHeight()), top - NAV_H - ROOM);
}

/** The scroll position with the stage's title just under the nav. */
function titleAtTop(root: Element | null, room = ROOM): number {
  const title = root?.querySelector<HTMLElement>(".stage-title");
  return title ? layoutTop(title) - NAV_H - room : 0;
}

/** Where the page should be for the stage, seen from scroll position `from` (`from` itself = leave it). */
function stageTarget(shell: HTMLElement, from: number): number {
  const column = shell.closest(".stage-col");
  const top = layoutTop(shell);
  const bottom = top + shell.offsetHeight + stageGlideLeft(column);
  const view = viewHeight();
  if (top >= from + NAV_H - 1 && (isDesktop() || bottom <= from + view + 1)) return from;
  const start = titleAtTop(column, 0);
  const spare = view - (bottom - start);
  const y = spare >= 0 ? start - Math.min(ROOM, spare / 2) : top - NAV_H - STAGE_GAP;
  return withFocusedField(shell, y);
}

/** Where the page should be for the Multiplayer card. `keepEnd`: a card that doesn't fit shows its end (the actions), not its top. */
function cardTarget(card: HTMLElement, glide: Element | null, from: number, keepEnd: boolean): number {
  // Stacked, the card also moves with whatever the stage above it still has to glide. Beside the stage (desktop) it
  // is sticky, so it only needs the page when that is scrolled past the end of its column: then up to its top.
  const beside = isDesktop();
  const top = layoutTop(card) + (beside ? 0 : stageGlideLeft(card.closest(".game-grid")));
  const bottom = top + card.offsetHeight + glideLeft(glide);
  const view = viewHeight();
  if (top >= from + NAV_H - 1 && (beside || bottom <= from + view + 1)) return from;
  const spare = view - NAV_H - (bottom - top);
  const room = Math.min(ROOM, Math.max(0, spare / 2));
  const endShown = bottom + room - view;
  if (spare < 0) return withFocusedField(card, keepEnd && !beside ? Math.max(from, endShown) : top - NAV_H);
  return withFocusedField(card, Math.min(Math.max(from, endShown), top - NAV_H - room));
}

/** Ends the steer that is running: two at once would pull against each other, so the latest one wins. */
let endActive: (() => void) | null = null;

/**
 * Scrolls to `target` and keeps correcting while the screen settles (about a second). The player's first
 * scroll, touch, press or key ends it on the spot, a running glide included. `onEnd` runs however it ends.
 * Returns the cleanup.
 */
function steer(target: (from: number) => number, onEnd?: () => void): () => void {
  // Every scroll names its behavior: "auto" would follow the page's scroll-behavior, which stays unset (UI-25).
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  endActive?.();
  let goal: number | null = null; // where a scroll of ours is heading
  let y = window.scrollY;
  let frame = 0;
  let last = performance.now();
  let age = 0, sinceSample = SAMPLE_MS, sinceGoal = 0;

  /** One look at the page; true while it is still moving. */
  const sample = (): boolean => {
    const now = window.scrollY;
    const moved = Math.abs(now - y) > 0.5;
    y = now;
    if (goal !== null && !moved && sinceGoal >= SCROLL_START_MS) goal = null;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const clamp = (v: number) => Math.min(max, Math.max(0, v));
    const from = clamp(goal ?? now);
    const next = clamp(target(from));
    if (Math.abs(next - from) > 2) {
      goal = next;
      sinceGoal = 0;
      window.scrollTo({ top: next, behavior: reduce ? "instant" : "smooth" });
    }
    return moved || goal !== null;
  };

  const tick = (t: number) => {
    // Counted in frames shown, not wall time: in a background tab the screen doesn't settle either.
    const dt = Math.min(50, Math.max(0, t - last));
    last = t;
    age += dt; sinceSample += dt; sinceGoal += dt;
    if (sinceSample >= SAMPLE_MS) {
      sinceSample = 0;
      const moving = sample();
      if (age >= (moving ? MAX_MS : SETTLE_MS)) { end(); return; }
    }
    frame = requestAnimationFrame(tick);
  };

  const onInput = (e: Event) => {
    stop();
    // A press or a key halts the glide under it; a wheel or a drag takes the page over by itself.
    if (goal !== null && !scrolls(e)) window.scrollTo({ top: window.scrollY, behavior: "instant" });
    onEnd?.();
  };
  const inputs = ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"];
  const stop = () => {
    cancelAnimationFrame(frame);
    inputs.forEach((n) => window.removeEventListener(n, onInput, true));
    if (endActive === end) endActive = null;
  };
  const end = () => { stop(); onEnd?.(); };
  endActive = end;
  inputs.forEach((n) => window.addEventListener(n, onInput, { capture: true, passive: true }));
  frame = requestAnimationFrame(tick);
  return stop;
}

/**
 * Brings the online stage into view whenever `stage` changes to a new screen (null = none), first mount included.
 * `omRef` is the `.om` box. `board`: this screen is the round itself, which `GameFrame` brings into view (Rule 4.9:
 * the answer row before the board's top), so the page is left alone here.
 */
export function useStageInView(omRef: RefObject<HTMLElement | null>, stage: string | null, board: boolean) {
  useEffect(() => {
    const shell = omRef.current?.closest<HTMLElement>(".stage-shell");
    if (!stage || board || !shell) return;
    return steer((from) => stageTarget(shell, from));
  }, [omRef, stage, board]);
}

/**
 * Brings the card into view when the code entry opens in it (`entering`); on desktop, where it is sticky beside the
 * stage, only when its top is under the nav. Below the desktop layout, where it sits under the game, it then keeps
 * its actions in view when it grows (an error under the code) if they were in view before.
 */
export function useCardInView(cardRef: RefObject<HTMLElement | null>, entering: boolean) {
  const running = useRef(false);
  const stopSteer = useRef<(() => void) | null>(null);

  useEffect(() => {
    const card = cardRef.current;
    const glide = card?.querySelector(".mp-glide");
    const content = glide?.firstElementChild;
    if (!entering || !card || !glide || !(content instanceof HTMLElement)) return;

    const start = (keepEnd: boolean) => {
      stopSteer.current = steer((from) => cardTarget(card, glide, from, keepEnd), () => { running.current = false; });
      running.current = true;
    };
    start(false);

    // The last action button and where it ended, from the card's top, as of the last look: before a change.
    let action: HTMLElement | undefined;
    let actionsEnd = 0;
    let height = 0;
    const ro = new ResizeObserver(() => {
      const top = layoutTop(card);
      // Another view's buttons don't count: the card swapped, it didn't grow.
      const wereShown = !!action?.isConnected && top + actionsEnd <= window.scrollY + viewHeight() + 1;
      const grew = content.offsetHeight > height + 1;
      action = [...content.querySelectorAll<HTMLElement>(".fp-body .btn")].pop();
      height = content.offsetHeight;
      actionsEnd = action ? layoutTop(action) + action.offsetHeight - top : 0;
      if (!running.current && grew && wereShown) start(true);
    });
    ro.observe(content);
    return () => { ro.disconnect(); stopSteer.current?.(); stopSteer.current = null; running.current = false; };
  }, [cardRef, entering]);
}
