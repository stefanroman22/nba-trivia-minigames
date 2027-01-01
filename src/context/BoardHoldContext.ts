import { createContext, useContext } from "react";

/**
 * Online only (OnlineMatch provides it, null everywhere else): a game calls it the moment its last answer stands on
 * the board. The clock stops there, and the board stays up for BOARD_HOLD_MS (utils/onlineWire.ts), whenever the score
 * goes in. A game whose board needs longer to be read says how long (`ms`).
 */
export type AnswersShown = (ms?: number) => void;

export const BoardHoldContext = createContext<AnswersShown | null>(null);

export const useAnswersShown = () => useContext(BoardHoldContext);
