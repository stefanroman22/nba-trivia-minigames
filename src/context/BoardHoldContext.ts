import { createContext, useContext } from "react";

/**
 * Online only (OnlineMatch provides it, null everywhere else): a game calls it the moment its last answer stands on
 * the board. From then on the board stays up for BOARD_HOLD_MS (utils/onlineWire.ts), whenever the score goes in.
 * Give the points only when the game has no score panel of its own: the bar under the board shows them.
 */
export type AnswersShown = (points?: number) => void;

export const BoardHoldContext = createContext<AnswersShown | null>(null);

export const useAnswersShown = () => useContext(BoardHoldContext);
