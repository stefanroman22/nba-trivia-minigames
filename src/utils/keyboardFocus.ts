/**
 * The focused control when a keyboard player is on it, else null. Ask it at a press (or right before a
 * control leaves the screen) to decide whether the focus should be moved on: a mouse or touch player gets
 * null, so moving the focus never draws a new ring or opens the on-screen keyboard for them.
 */
export function keyboardFocus(): HTMLElement | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  // A text field always matches :focus-visible, so the pointer decides: on a touch device its Enter is the
  // on-screen keyboard's.
  if (el instanceof HTMLInputElement) return window.matchMedia("(pointer: coarse)").matches ? null : el;
  return el.matches(":focus-visible") ? el : null;
}

// The control a keyboard player is on, or was on until it left the screen; null after a mouse or touch press.
let held: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", () => { held = keyboardFocus(); }, true);
  // Trusted only: framer-motion fires a synthetic pointerdown when Enter presses a motion button.
  document.addEventListener("pointerdown", (e) => { if (e.isTrusted) held = null; }, true);
}

/**
 * Ref for an end-of-game button row. When a keyboard player's control left with the play area (input row,
 * Give up, on-screen keys), the focus lands on the row's main button. A control still on screen keeps it,
 * and a mouse or touch player gets nothing.
 */
export function focusResult(row: HTMLElement | null) {
  if (!row || !held) return;
  if (held.isConnected && !held.closest('[aria-hidden="true"]')) return;
  (row.querySelector<HTMLElement>(".btn-primary, .om-btn--primary") ?? row.querySelector("button"))?.focus({ preventScroll: true });
}
