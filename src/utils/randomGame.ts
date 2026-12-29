import type { Game } from "../types/types";
import randomBg from "../assets/Games Backrounds/random_game.jpg";
import randomBgRail from "../assets/Games Backrounds/rail/random_game.jpg";

/** The "Random game" card. It is not a game (no page, no rules, no points), so it stays out of `games`: the lists of
 *  games place it themselves (last before Coming soon on the grids, first beside a game and in the pickers). */
export const RANDOM_CARD = {
  id: "random",
  name: "Random game",
  description: "Can't choose? It's random every time.",
  /** The small line under the name, where a game shows its points. */
  note: "random every time",
  tag: "SURPRISE",
  backgroundImage: `url('${randomBg.src}')`,
  railImage: `url('${randomBgRail.src}')`,
} as const;

/** One of these games, each with the same chance. */
export const pickRandom = (from: readonly Game[]): Game | undefined => from[Math.floor(Math.random() * from.length)];
