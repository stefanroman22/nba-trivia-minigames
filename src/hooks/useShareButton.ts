import { useCallback, useEffect, useRef, useState } from "react";
import { shareResult } from "../utils/shareResult";

const SHARE_LABEL = "Share result";
const COPIED_LABEL = "Copied!";
/** How long the button reads "Copied!" after a copy (as in the daily Wordle and Contexto). */
const COPIED_MS = 1800;

/**
 * The end panel's Share result action for the non-daily games: `share(text)` opens the share sheet on
 * phones, else copies the text, and the label reads "Copied!" for a moment after a copy only (a closed
 * sheet changes nothing). Pass `shareLabel` and an `onShare` that calls `share` to `ScorePanel` /
 * `ScoreActions` / `GameResult`. The timer is cleared on unmount.
 */
export function useShareButton() {
  const [shareLabel, setShareLabel] = useState(SHARE_LABEL);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const share = useCallback((text: string) => {
    void shareResult(text).then((outcome) => {
      if (outcome !== "copied") return;
      setShareLabel(COPIED_LABEL);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setShareLabel(SHARE_LABEL), COPIED_MS);
    });
  }, []);

  return { shareLabel, share };
}
