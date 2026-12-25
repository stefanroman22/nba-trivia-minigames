import { useEffect, type RefObject } from "react";

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Dialogs that lock the page's scroll. Counted: when one modal opens another, both are mounted while the
// first animates out, and the page must stay locked until the last one is gone (and be free after it).
let scrollLocks = 0;
let unlockedOverflow = "";
function lockPageScroll() {
  if (scrollLocks++ === 0) {
    unlockedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  return () => { if (--scrollLocks === 0) document.body.style.overflow = unlockedOverflow; };
}

/**
 * Dialog keyboard behaviour: moves focus into `ref` on activation, wraps Tab /
 * Shift+Tab inside it, calls `onClose` on Escape, optionally locks background
 * scroll, and restores focus to the previously focused element on cleanup (or, if that element
 * has been unmounted meanwhile, to the first visible `[data-focus-fallback]`).
 * `onClose` must be referentially stable (it is an effect dependency).
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  { active = true, lockScroll = true }: { active?: boolean; lockScroll?: boolean } = {},
) {
  useEffect(() => {
    if (!active) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = ref.current;

    const focusables = () =>
      panel
        ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
        : [];

    // Move focus into the dialog: the element marked `data-autofocus` (a confirm's safe choice), else the
    // first focusable, else the panel itself.
    (panel?.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0] ?? panel)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        panel?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (activeEl === first || activeEl === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && activeEl === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    const unlock = lockScroll ? lockPageScroll() : undefined;
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock?.();
      // The trigger can be gone by now (the header swaps "Log in" for the user chip after a login):
      // fall back to the visible element that replaced it, marked `data-focus-fallback`.
      if (prevFocus && !prevFocus.isConnected) {
        Array.from(document.querySelectorAll<HTMLElement>("[data-focus-fallback]"))
          .find((el) => el.offsetParent !== null)
          ?.focus();
        return;
      }
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, [ref, onClose, active, lockScroll]);
}
