import { useEffect, useRef } from "react";
import { navHistory } from "../utils/navHistory";

/** While `active`, the browser's Back closes this window (`close`) and stays on the page (UI-25). */
export function useBackToClose(active: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; }, [close]);
  useEffect(() => {
    if (!active) return;
    return navHistory.registerOverlay(() => closeRef.current());
  }, [active]);
}
