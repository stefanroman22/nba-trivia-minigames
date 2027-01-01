import type { Difficulty } from "../types/types";

/** A level the app picks by itself: of ten, six easy, three medium, one hard (owner, 2026-12-29). The game server draws
 *  by the same odds (multiplayer_server/src/onlineGames.js; its test fails when the two differ). Type imports only, so
 *  that test can load this file. */
export const LEVEL_ODDS: Record<Difficulty, number> = { easy: 0.6, medium: 0.3, hard: 0.1 };

const LEVELS: readonly Difficulty[] = ["easy", "medium", "hard"];

/** `used`: the levels a series already has. The next one is drawn among the others, by the same odds between them; once
 *  all three are used it starts over. */
export function randomLevel(rand: () => number = Math.random, used: readonly Difficulty[] = []): Difficulty {
  const free = LEVELS.filter((l) => !used.includes(l));
  const from = free.length ? free : LEVELS;
  // All three make 1, which adding them up in floating point just misses.
  const r = rand() * (from.length === LEVELS.length ? 1 : from.reduce((n, l) => n + LEVEL_ODDS[l], 0));
  let upTo = 0;
  return from.find((l) => r < (upTo += LEVEL_ODDS[l])) ?? from[from.length - 1];
}
