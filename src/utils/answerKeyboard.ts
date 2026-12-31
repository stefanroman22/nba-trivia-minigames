// The phone's keyboard and the answer row (GAME_DESIGN_CONSTRAINTS Rule 4.9): the row is
// lifted just above the keyboard by CSS (position: sticky, ui.css `[data-kb]`) and goes back when it closes. Where the lifted row
// would cover the board, the page glides once with it and back after (KEYBOARD_GLIDE).
//
// Chrome on Android has the VirtualKeyboard API: the keyboard then lies over the page, no viewport resizes, and the
// browser has nothing to scroll. Elsewhere (Safari, older Android) the height is read from the visual viewport, and the
// row is lifted on the press itself, before the browser looks whether the field is covered.
import { durations, easing } from "../motion/tokens";
import { bringMessageIntoView, clearBoardOf } from "./bringIntoView";

/** The page glides up when the lifted answer row covers the board. false: it never moves for the keyboard. */
const KEYBOARD_GLIDE = true;
/** Where the height comes from the visual viewport it can grow in steps: the glide waits this long for the last one. */
const GLIDE_WAIT_MS = 80;

interface VirtualKeyboard extends EventTarget {
  overlaysContent: boolean;
  readonly boundingRect: DOMRectReadOnly;
}
const virtualKeyboard = () => (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard;

/** A keyboard is at least this tall; the browser's own bars sliding away stay well under it. */
const KEYBOARD_MIN = 120;
/** No keyboard came within this after the press (a real one is attached): the row goes back. */
const EXPECT_MS = 700;
/** The first press has no earlier height to go by: about what a phone's keyboard takes, upright and sideways. */
const GUESS = { upright: 0.4, sideways: 0.6 };

let height = 0;
let lastHeight = 0;

/** How much of the page's bottom the keyboard covers, in px. 0 when it is closed or no answer field is on screen. */
export const keyboardPx = () => height;

/** What the keyboard will take when it comes: as last time, else a guess. */
function expectedKeyboardPx(): number {
  return lastHeight || window.innerHeight * (window.innerWidth > window.innerHeight ? GUESS.sideways : GUESS.upright);
}

const TEXT_FIELD = "input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit]), textarea, select, [contenteditable=true]";
const otherField = (target: EventTarget | null, field: Element) =>
  target instanceof Element && target !== field && target.closest(TEXT_FIELD) !== null;

/** Keeps the answer row above the phone's keyboard while `field` is mounted. Touch only. Returns an unsubscribe. */
export function liftAboveKeyboard(field: HTMLElement): () => void {
  const row = field.closest<HTMLElement>(".gf-inputrow");
  const action = field.closest<HTMLElement>(".gf-action");
  if (!row || !action || !window.matchMedia("(pointer: coarse)").matches) return () => {};
  const root = document.documentElement;
  const vk = virtualKeyboard();

  /** What stands under the row in the same block (Contexto's buttons) goes behind the keyboard. */
  const measureUnder = () => {
    if (height > 0) root.style.setProperty("--kb-under", `${Math.round(action.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom)}px`);
  };
  const set = (next: number, glide: boolean) => {
    next = Math.max(0, Math.round(next));
    if (next === height) return;
    const before = row.getBoundingClientRect().top;
    height = next;
    if (vk && next > 0) lastHeight = next;
    if (next > 0) {
      root.dataset.kb = vk ? "over" : "under";
      root.style.setProperty("--kb", `${next}px`);
      measureUnder();
    } else {
      delete root.dataset.kb;
      root.style.removeProperty("--kb");
      root.style.removeProperty("--kb-under");
    }
    const moved = before - row.getBoundingClientRect().top;
    if (!glide || Math.abs(moved) < 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    action.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], {
      duration: durations.fast * 1000, easing: `cubic-bezier(${easing.out.join(",")})`,
    });
  };

  // One glide per keyboard, once its real height is known, and one back when it closes. When the row leaves with the
  // keyboard still up, the game is over: its end decides where the page rests.
  let looked = false;
  let back: (() => void) | null = null;
  let wait: ReturnType<typeof setTimeout> | undefined;
  const glide = () => {
    clearTimeout(wait);
    if (height === 0) {
      if (back) back();
      else if (looked) bringMessageIntoView(row);
      back = null;
      looked = false;
    } else if (KEYBOARD_GLIDE && !looked) {
      const go = () => { looked = true; back = clearBoardOf(row); };
      if (vk) go();
      else wait = setTimeout(go, GLIDE_WAIT_MS);
    }
  };

  const ro = new ResizeObserver(measureUnder);
  ro.observe(action);
  const stop = vk ? overlay(vk, field, set, glide) : follow(field, set, glide);
  return () => {
    ro.disconnect();
    clearTimeout(wait);
    stop();
    set(0, false);
  };
}

/** Answer fields on screen: one may leave while the next is already there. */
let mounted = 0;

type SetHeight = (px: number, glide: boolean) => void;

/** The keyboard lies over the page. Only for the answer field: any other form (a window's) keeps the browser's default. */
function overlay(vk: VirtualKeyboard, field: HTMLElement, set: SetHeight, glide: () => void) {
  mounted += 1;
  vk.overlaysContent = true;
  const onGeometry = () => {
    set(document.activeElement === field || vk.boundingRect.height === 0 ? vk.boundingRect.height : 0, true);
    glide();
  };
  const onOther = (e: Event) => { if (otherField(e.target, field)) { vk.overlaysContent = false; set(0, true); glide(); } };
  const onOwn = () => { vk.overlaysContent = true; };
  const onOut = (e: FocusEvent) => { if (!otherField(e.relatedTarget, field)) vk.overlaysContent = true; };
  vk.addEventListener("geometrychange", onGeometry);
  document.addEventListener("pointerdown", onOther, true);
  document.addEventListener("focusin", onOther);
  document.addEventListener("focusout", onOut);
  field.addEventListener("pointerdown", onOwn);
  return () => {
    vk.removeEventListener("geometrychange", onGeometry);
    document.removeEventListener("pointerdown", onOther, true);
    document.removeEventListener("focusin", onOther);
    document.removeEventListener("focusout", onOut);
    field.removeEventListener("pointerdown", onOwn);
    mounted -= 1;
    if (mounted === 0) vk.overlaysContent = false;
  };
}

/** No such API: the visual viewport shrinks (and Safari may pan it), so the height is what it lost at the bottom. */
function follow(field: HTMLElement, set: SetHeight, glide: () => void) {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const layout = () => document.documentElement.clientHeight;
  let base = { width: vv.width, height: vv.height, layout: layout() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressed = false;
  const read = (e?: Event) => {
    if (vv.scale > 1.01) return;
    if (Math.abs(vv.width - base.width) > 1 || vv.height > base.height) base = { width: vv.width, height: vv.height, layout: layout() };
    const lost = base.height - vv.height;
    if (document.activeElement !== field) {
      if (lost < KEYBOARD_MIN) { set(0, true); glide(); }
      return;
    }
    // Not there yet after a press: the lifted row waits for it.
    if (lost < KEYBOARD_MIN) {
      if (timer === undefined) { set(0, true); glide(); }
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    lastHeight = lost;
    // A browser that shrinks the page itself has moved the row already.
    set(lost - vv.offsetTop - (base.layout - layout()), e?.type === "resize");
    glide();
  };
  const onPress = () => { pressed = true; };
  const onFocus = () => {
    if (!pressed) return;
    set(expectedKeyboardPx(), false);
    clearTimeout(timer);
    timer = setTimeout(() => { timer = undefined; read(); }, EXPECT_MS);
  };
  const onBlur = () => {
    pressed = false;
    clearTimeout(timer);
    timer = undefined;
    read();
  };
  vv.addEventListener("resize", read);
  vv.addEventListener("scroll", read);
  field.addEventListener("pointerdown", onPress);
  field.addEventListener("focus", onFocus);
  field.addEventListener("blur", onBlur);
  return () => {
    clearTimeout(timer);
    vv.removeEventListener("resize", read);
    vv.removeEventListener("scroll", read);
    field.removeEventListener("pointerdown", onPress);
    field.removeEventListener("focus", onFocus);
    field.removeEventListener("blur", onBlur);
  };
}
