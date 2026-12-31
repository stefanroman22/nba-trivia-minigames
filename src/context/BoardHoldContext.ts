import { createContext, useContext } from "react";

/**
 * Online only (OnlineMatch provides it, null everywhere else): a game calls it the moment its last answer stands on
 * the board. The clock stops there, and the board stays up until everyone has finished, for BOARD_HOLD_MS at least
 * (utils/onlineWire.ts), whenever the score goes in.
 */
export type AnswersShown = () => void;

export const BoardHoldContext = createContext<AnswersShown | null>(null);

export const useAnswersShown = () => useContext(BoardHoldContext);
