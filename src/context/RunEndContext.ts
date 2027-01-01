import { createContext } from "react";

/** What the end of a solo run offers besides its own Share and Close game (ScoreActions). */
export interface RunEnd {
  /** The main button, where it is not Play again: a random game, a daily game or a series. */
  again?: { label: string; onPlay: () => void };
  onChangeGame?: () => void;
  onSeries?: () => void;
  /** Where the series this run belongs to stands. Such a run offers only the next step and Close game. */
  series?: string;
}
export const RunEndContext = createContext<RunEnd>({});
