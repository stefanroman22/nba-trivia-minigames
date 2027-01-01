import { useEffect, useState } from "react";
import { REEL_MS, REEL_BUILD_MS } from "../utils/onlineWire";

/** Where a reel (GameReel) is: before its start, its box building itself, rolling, or on its game. */
export type ReelStage = "wait" | "build" | "roll" | "landed";

const stageAt = (startAt: number | null): ReelStage => {
  if (startAt === null) return "landed";
  const at = Date.now() - startAt;
  return at < 0 ? "wait" : at < REEL_BUILD_MS ? "build" : at < REEL_MS ? "roll" : "landed";
};

/** The stage of a reel that starts at `startAt` (this device's clock); null: nothing to reveal. */
export function useReel(startAt: number | null): ReelStage {
  const [seen, setSeen] = useState(() => ({ startAt, stage: stageAt(startAt) }));
  // A new start is read in the same render, so the reel is never a frame ahead with the name it is about to reveal.
  const stage = seen.startAt === startAt ? seen.stage : stageAt(startAt);
  if (seen.startAt !== startAt) setSeen({ startAt, stage });
  useEffect(() => {
    if (startAt === null || stage === "landed") return;
    const [ms, after]: [number, ReelStage] = stage === "wait" ? [0, "build"] : stage === "build" ? [REEL_BUILD_MS, "roll"] : [REEL_MS, "landed"];
    const id = window.setTimeout(() => setSeen({ startAt, stage: after }), Math.max(0, startAt + ms - Date.now()));
    return () => window.clearTimeout(id);
  }, [startAt, stage]);
  return stage;
}
