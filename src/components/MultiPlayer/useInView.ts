import { useEffect, useRef, type RefObject } from "react";

// Bringing online play into view (MP-17): the stage when a new screen of a match begins (the round's own board is
// GameFrame's, src/utils/bringIntoView.ts), the Multiplayer
// card when a room, the code entry or a message in it opens, and a notice under the stage. The
// screens swap and glide to their height after the state change, so the page is steered for a short while
// instead of scrolled once.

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
/** A notice often comes with a swap inside the stage (the "request sent" prompt back to the buttons: 0.22 s out,
 *  0.3 s glide). Before that is over the notice still measures too low. */
const NOTICE_WAIT_MS = 600;
/** A smooth scroll that hasn't moved the page after this long isn't running (any more). */
const SCROLL_START_MS = 160;
/** A press on the size stepper is answered by the relay within this. */
const STEPPER_FOLLOW_MS = 1500;

const TEXT_FIELD = "input, textarea, select, [contenteditable]";
/** Input that scrolls the page by itself, as opposed to a press or a key. */
const scrolls = (e: Event) => e.type === "wheel" || e.type === "touchmove";

const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

/** Layout position on the page (offsetTop chain, as scrollToSection does): a box that is still sliding or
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

/** `from`, or just far enough down to show the notice under the stage. A notice never pushes the stage's first
 *  line (the headline, the game's top row) under the nav: then the page is left alone. Unless it is `urgent`: an
 *  error stays until it is dismissed, so it has to be seen. */
function noticeTarget(om: HTMLElement, from: number, urgent: boolean): number {
  const slot = om.querySelector<HTMLElement>(":scope > .om-noticeslot");
  const height = slot ? slot.offsetHeight + glideLeft(slot) : 0;
  if (!slot || height === 0) return from;
  const bottom = layoutTop(slot) + glideLeft(om.querySelector(".om-body")) + height;
  const view = viewHeight();
  if (bottom <= from + view + 1) return from;
  const y = bottom + ROOM - view;
  return urgent || y <= layoutTop(om) - NAV_H ? y : from;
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

/** `from`, or where the message at the end of the card (.mp-hint) shows, with as much of the card as fits. */
function hintTarget(card: HTMLElement, glide: Element | null, from: number): number {
  const hint = card.querySelector<HTMLElement>(".mp-hint");
  if (!hint) return from;
  // Beside the stage (desktop) the card doesn't move with the stage's glide, as in cardTarget.
  const beside = isDesktop();
  const top = layoutTop(hint) + (beside ? 0 : stageGlideLeft(card.closest(".game-grid")));
  const above = top < from + NAV_H - 1;
  if (!above && top + hint.offsetHeight <= from + viewHeight() + 1) return from;
  // Stacked and above the screen: seen from the card's top, or a card that doesn't fit would keep its end up there.
  return cardTarget(card, glide, above && !beside ? layoutTop(card) - NAV_H - ROOM : from, true);
}

/** For a room that was just collapsed: up, so the slim card ends just above the bottom of the screen and the game
 *  shows over it, but never past the stage's title. */
function slimTarget(card: HTMLElement, glide: Element | null, from: number): number {
  const grid = card.closest(".game-grid");
  const bottom = layoutTop(card) + stageGlideLeft(grid) + card.offsetHeight + glideLeft(glide);
  return Math.min(from, Math.max(bottom + ROOM - viewHeight(), titleAtTop(grid)));
}

/** Ends the steer that is running: two at once would pull against each other, so the latest one wins. */
let endActive: (() => void) | null = null;

/**
 * Scrolls to `target` and keeps correcting while the screen settles (about a second). The player's first
 * scroll, touch, press or key ends it on the spot, a running glide included. `target` also gets the time since
 * the start (ms). `onEnd` gets that event, or nothing when the screen settled or another steer took over.
 * Returns the cleanup.
 */
function steer(target: (from: number, age: number) => number, onEnd?: (by?: Event) => void): () => void {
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
    const next = clamp(target(from, age));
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
    onEnd?.(e);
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
 * Brings the online stage into view whenever `stage` changes to a new screen (null = none), first mount
 * included, and a `notice` under it when it appears below the screen (null = none; `urgent`: an error, shown even
 * if the stage's first line has to go, but only as it appears: left open, it doesn't pull the next screens down).
 * `omRef` is the `.om` box. `board`: this screen is the round itself, which `GameFrame` brings into view (Rule 4.9:
 * the answer row before the board's top), so here only a notice that comes in during it moves the page.
 */
export function useStageInView(
  omRef: RefObject<HTMLElement | null>, stage: string | null, board: boolean, notice: string | null, urgent: boolean,
) {
  const seen = useRef<string | null>(null);
  const seenNotice = useRef<string | null>(null);
  const settling = useRef(false); // `stage` is still being brought into view

  useEffect(() => {
    const om = omRef.current;
    const shell = om?.closest<HTMLElement>(".stage-shell");
    if (seen.current !== stage) settling.current = !board;
    seen.current = stage;
    const newNotice = seenNotice.current !== notice;
    const mustShow = urgent && newNotice;
    seenNotice.current = notice;
    if (!stage || !om || !shell || (!settling.current && !(board ? newNotice && notice : notice))) return;
    // One steer for both, so they never pull against each other.
    const withStage = settling.current;
    return steer((from, age) => {
      const y = withStage ? stageTarget(shell, from) : from;
      return notice && age >= NOTICE_WAIT_MS ? noticeTarget(om, y, mustShow) : y;
    }, () => { settling.current = false; });
  }, [omRef, stage, board, notice, urgent]);
}

interface CardSteer { target: (from: number) => number; onEnd?: (by?: Event) => void }

/** Steers to `target` for the Multiplayer card, with the message at its end in view while there is a `hint` to show. */
function steerCard(
  running: RefObject<CardSteer | null>, hint: RefObject<string | null>, card: HTMLElement, glide: Element, next: CardSteer,
) {
  const stop = steer((from) => (hint.current ? hintTarget(card, glide, next.target(from)) : next.target(from)), (by) => {
    running.current = null;
    next.onEnd?.(by);
  });
  running.current = next;
  return stop;
}

/**
 * Brings the card into view when `view` opens (null = nothing to show); on desktop, where it is sticky beside the
 * stage, only when its top is under the nav. Below the desktop layout, where it sits under the game, it then keeps
 * its actions in view when it grows (a seat added) if they were in view before.
 * "slim", the collapsed room, brings the game above it back into view instead. `hint` is the message at the card's
 * end, when it answers the player (null = none, or one that should leave the page alone): it is brought into view.
 */
export function useCardInView(
  cardRef: RefObject<HTMLElement | null>, view: "lobby" | "enter" | "slim" | null, hint: string | null,
) {
  const running = useRef<CardSteer | null>(null);
  const stopSteer = useRef<(() => void) | null>(null);
  const hintRef = useRef(hint);
  useEffect(() => { hintRef.current = hint; }, [hint]); // first, so the steers below start with it

  useEffect(() => {
    const card = cardRef.current;
    const glide = card?.querySelector(".mp-glide");
    const content = glide?.firstElementChild;
    if (!view || !card || !glide || !(content instanceof HTMLElement)) return;

    let followUntil = 0;
    const start = (keepEnd: boolean) => {
      if (isDesktop() && view === "slim") return;
      stopSteer.current = steerCard(running, hintRef, card, glide, {
        target: (from) => (view === "slim" ? slimTarget(card, glide, from) : cardTarget(card, glide, from, keepEnd)),
        onEnd: (by) => {
          // Pressing + again while the card is still gliding after the first press: the next seat is followed too.
          const onStepper = !!by && !scrolls(by) && by.target instanceof Element && !!by.target.closest(".fp-size");
          followUntil = onStepper ? performance.now() + STEPPER_FOLLOW_MS : 0;
        },
      });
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
      if (!running.current && grew && (wereShown || performance.now() < followUntil)) start(true);
    });
    ro.observe(content);
    return () => { ro.disconnect(); stopSteer.current?.(); stopSteer.current = null; running.current = null; };
  }, [cardRef, view]);

  // After the effect above: a view that opens together with its message is one steer, not two.
  useEffect(() => {
    const card = cardRef.current;
    const glide = card?.querySelector(".mp-glide");
    // Not on desktop: the sticky card stays on screen there, and a view that opens brings its message along (above).
    if (!hint || !card || !glide || isDesktop()) return;
    stopSteer.current = steerCard(running, hintRef, card, glide, running.current ?? { target: (from) => from });
  }, [cardRef, hint]);

  useEffect(() => () => { stopSteer.current?.(); stopSteer.current = null; running.current = null; }, []);
}
