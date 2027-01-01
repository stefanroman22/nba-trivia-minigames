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

/** A duel's `turnState`, as far as the screens around the board read it. */
type DuelState = { winnerUid?: string | null; draw?: boolean; idle?: boolean; forfeitUid?: string | null } | null | undefined;

/** Won or drawn on the board, whose final position stands for a moment. Not a duel the opponent left: its result is there at once. */
export const duelDecided = (state: unknown): boolean => {
  const s = state as DuelState;
  return Boolean(s && (s.winnerUid || s.draw) && !s.forfeitUid);
};

/** The draw of a duel nobody played. */
export const duelIdle = (state: unknown): boolean => (state as DuelState)?.idle === true;

/** Why a duel nobody played has no result: no move at all, or none for the four turns that end it. */
export const idleWhy = (state: unknown): string =>
  ((state as { board?: unknown[] } | null | undefined)?.board ?? []).some(Boolean)
    ? "Nobody moved for four turns, so no points."
    : "Nobody made a move, so no points.";

/** What a decided duel was for `uid`; null when nobody played. */
export const duelOutcome = (state: unknown, uid: string): "win" | "draw" | "loss" | null => {
  const s = state as DuelState;
  return !s || s.idle ? null : s.draw ? "draw" : s.winnerUid === uid ? "win" : "loss";
};

/** The starter plays X. A relay from before "duelMoves" names no starter: the first seat it lists. */
export const markOf = (state: { starterUid?: string; stealsLeft: Record<string, number> }, uid: string): Mark =>
  uid === (state.starterUid ?? Object.keys(state.stealsLeft)[0]) ? "x" : "o";
