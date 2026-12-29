// What counts as the same guess again, so a repeat costs nothing (Starting Five, NBA Grid, Wordle). Pure, so
// scripts/test-answer-accept.mjs can test it.
import { nameKey } from "./answerMatch";

/** A typed player name as it is remembered: nameKey (case, accents, punctuation, spaces ignored). Exact key only,
 *  no suffix forgiveness: "Tim Hardaway" and "Tim Hardaway Jr." stay two players. */
export const guessKey = (typed: string): string => nameKey(typed);

/** NBA Grid: one player on one cell. `cell` is the renderer's cellKey(r, c). */
export const cellGuessKey = (cell: string, playerName: string): string => `${cell}|${nameKey(playerName)}`;

/** Wordle: `word` is already one of the submitted rows (case ignored; null rows skipped). */
export const wordTried = (word: string, rows: ReadonlyArray<string | null>): boolean => {
  const upper = word.toUpperCase();
  return rows.some((row) => row?.toUpperCase() === upper);
};
