// The Tic-Tac-Toe duel's board, for the live game and for its answer review.

/** The rows, columns and diagonals of the 3x3 board. */
const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export type Mark = "x" | "o";

/** The lines `held` has whole: one, or two when a single square closed both. */
export const wonLines = (held: (index: number) => boolean) => LINES.filter((line) => line.every(held));

/** The starter plays X. A relay from before "duelMoves" names no starter: the first seat it lists. */
export const markOf = (state: { starterUid?: string; stealsLeft: Record<string, number> }, uid: string): Mark =>
  uid === (state.starterUid ?? Object.keys(state.stealsLeft)[0]) ? "x" : "o";
