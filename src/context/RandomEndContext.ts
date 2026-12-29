import { createContext } from "react";

/** A game played from the random page ends with these two instead of Play again (or a daily game's Next). */
export interface RandomEnd { onAgain: () => void; onChangeGame: () => void }
export const RandomEndContext = createContext<RandomEnd | null>(null);
