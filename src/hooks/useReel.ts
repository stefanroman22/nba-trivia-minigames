import { useEffect, useState } from "react";
import { GAME_REEL_MS } from "../utils/onlineWire";

/** Where a reel (GameReel) is: before its start, rolling, or on its game. */
export type ReelStage = "wait" | "roll" | "landed";

const stageAt = (startAt: number | null): ReelStage => {
  if (startAt === null) return "landed";
  const now = Date.now();
  return now < startAt ? "wait" : now < startAt + GAME_REEL_MS ? "roll" : "landed";
};

/** The stage of a reel that starts rolling at `startAt` (this device's clock); null: nothing to reveal. */
export function useReel(startAt: number | null): ReelStage {
  const [seen, setSeen] = useState(() => ({ startAt, stage: stageAt(startAt) }));
  // A new start is read in the same render, so the reel is never a frame ahead with the name it is about to reveal.
  const stage = seen.startAt === startAt ? seen.stage : stageAt(startAt);
  if (seen.startAt !== startAt) setSeen({ startAt, stage });
  useEffect(() => {
    if (startAt === null || stage === "landed") return;
    const next = stage === "wait" ? startAt : startAt + GAME_REEL_MS;
    const id = window.setTimeout(() => setSeen({ startAt, stage: stage === "wait" ? "roll" : "landed" }), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(id);
  }, [startAt, stage]);
  return stage;
}
