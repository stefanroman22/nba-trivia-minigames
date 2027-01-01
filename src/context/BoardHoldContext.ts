import { createContext, useContext } from "react";

/**
 * Online only (OnlineMatch provides it, null everywhere else): a game calls it the moment its last answer stands on
 * the board. The clock stops there, and the board stays up for BOARD_HOLD_MS (utils/onlineWire.ts), whenever the score
 * goes in. A game whose board needs longer to be read says how long (`ms`). `readOn`: the player turned the finished
 * board over (Career Path), so it stays `ms` from now; not in a series, whose pace the game server keeps.
 */
export type AnswersShown = (ms?: number, readOn?: boolean) => void;

export const BoardHoldContext = createContext<AnswersShown | null>(null);

export const useAnswersShown = () => useContext(BoardHoldContext);
