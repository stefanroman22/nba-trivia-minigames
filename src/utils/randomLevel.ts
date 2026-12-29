import type { Difficulty } from "../types/types";

/** A level the app picks by itself: of ten, six easy, three medium, one hard (owner, 2026-12-29). The game server draws
 *  by the same odds (multiplayer_server/src/onlineGames.js; its test fails when the two differ). Type imports only, so
 *  that test can load this file. */
export const LEVEL_ODDS: Record<Difficulty, number> = { easy: 0.6, medium: 0.3, hard: 0.1 };

export function randomLevel(rand: () => number = Math.random): Difficulty {
  const r = rand();
  if (r < LEVEL_ODDS.easy) return "easy";
  return r < LEVEL_ODDS.easy + LEVEL_ODDS.medium ? "medium" : "hard";
}
