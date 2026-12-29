import "../styles/Series.css";
import { levelName } from "../utils/seriesView";
import type { Difficulty } from "../types/types";

/** The level a round is on, where the player did not pick it: online, in a series and in a random game. */
export default function LevelTag({ level }: { level: Difficulty | null }) {
  return level && <span className={`sb-level is-${level}`}>{levelName(level)}</span>;
}
