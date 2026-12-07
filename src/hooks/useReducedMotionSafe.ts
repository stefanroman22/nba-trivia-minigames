import { useReducedMotion } from "framer-motion";
import { useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * framer-motion's `useReducedMotion`, made safe for server rendering.
 *
 * The original returns `null` on the server but the real preference during
 * hydration, so any markup derived from it (an `initial` prop, an inline
 * `animation`) differs between the two for reduced-motion users. This returns
 * `null` until the component has hydrated, then framer's value — the first
 * client render matches the server, and the preference applies from the next.
 */
export function useReducedMotionSafe(): boolean | null {
  const reduce = useReducedMotion();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return hydrated ? reduce : null;
}

/**
 * Whether this component mounted on the client after hydration (a client-side navigation, a later state
 * change) rather than in the server HTML / its hydration. Fixed at mount. Entrance animations that start
 * hidden (opacity 0) gate on it: server-rendered content must be visible without JS, so it starts at its
 * final state and only content mounted later plays the entrance. (Not PageTransitionContext's
 * `hasNavigated`: that stays false for everything mounted later on the first page, e.g. a search result.)
 */
export function useClientMount(): boolean {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [atMount] = useState(hydrated);
  return atMount;
}
