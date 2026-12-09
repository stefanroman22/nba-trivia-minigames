import { useLayoutEffect, useState } from "react";
import type { Difficulty, Game } from "../types/types";

/** The levels every game's switch shows: always these three, in this order, with these labels. */
export const DIFFICULTY_LEVELS: readonly { key: Difficulty; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "medium", label: "Medium" },
  { key: "hard", label: "Hard" },
];

// A game with difficulties starts on Medium; the player's last pick is remembered per game under
// this key + the game id.
const DEFAULT_DIFFICULTY: Difficulty = "medium";
const DIFFICULTY_KEY = "sq:difficulty:";

function readSaved(gameId: string): Difficulty {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(DIFFICULTY_KEY + gameId);
  } catch {
    // storage blocked: the default
  }
  return DIFFICULTY_LEVELS.find((l) => l.key === saved)?.key ?? DEFAULT_DIFFICULTY;
}

/**
 * The difficulty of a game that declares `difficulties` (the shell's DifficultySwitch, and what Play
 * deals): Medium unless the player picked another level for this game before.
 *
 * The server and the first client render use Medium (no hydration mismatch) with `ready` false. The
 * saved level is read in a layout effect, so it lands in the same commit as hydration, before the
 * first client paint: `ready` turns true already holding the saved level, and a switch that mounts
 * its thumb only once `ready` creates it at that level, never sliding from Medium. A change of game
 * resets `ready` until that game's level is read.
 */
export function useDifficulty(game: Game | undefined) {
  const [picked, setPicked] = useState<{ gameId: string; level: Difficulty } | null>(null);

  useLayoutEffect(() => {
    if (!game?.difficulties) return;
    setPicked({ gameId: game.id, level: readSaved(game.id) });
  }, [game]);

  const current = game?.difficulties && picked?.gameId === game.id ? picked : null;

  const setDifficulty = (level: Difficulty) => {
    if (!game) return;
    setPicked({ gameId: game.id, level });
    try {
      localStorage.setItem(DIFFICULTY_KEY + game.id, level);
    } catch {
      // storage blocked: the pick holds for this visit only
    }
  };

  return { difficulty: current?.level ?? DEFAULT_DIFFICULTY, setDifficulty, ready: current !== null };
}
