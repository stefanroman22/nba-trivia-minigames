import { useEffect } from "react";
import type { OnScore } from "../types/types";

/** Tells the shell a solo game's points so far, so leaving halfway saves them. */
export function useReportScore(score: number, onScore?: OnScore) {
  useEffect(() => { onScore?.(score); }, [score, onScore]);
}
