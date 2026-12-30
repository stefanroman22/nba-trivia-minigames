import type { Difficulty, Game } from "../types/types";
import { randomLevel } from "./randomLevel";
import randomBg from "../assets/Games Backrounds/random_game.jpg";
import randomBgRail from "../assets/Games Backrounds/rail/random_game.jpg";

/** The "Random game" card and its page. It is not a game (no board, no points of its own), so it stays out of `games`:
 *  the lists of games place it themselves (last before Coming soon on the grids, first beside a game and in the pickers). */
export const RANDOM_CARD = {
  id: "random",
  urlPath: "/random-game",
  name: "Random game",
  description: "Can't choose? It's random every time.",
  /** The small line under the name, where a game shows its points. */
  note: "random every time",
  tag: "SURPRISE",
  backgroundImage: `url('${randomBg.src}')`,
  railImage: `url('${randomBgRail.src}')`,
  intro: "Press Play and you get one of our games, picked at random.",
  rules: [
    { n: "1", t: "Every game has the same chance, and you never get the same game twice in a row." },
    { n: "2", t: "If the game has levels, the level is random too: 6 times out of 10 it is Easy, 3 times Medium and once Hard." },
    { n: "3", t: "You earn that game's normal points. When it ends, press Random again for a new one." },
    { n: "4", t: "A daily puzzle you already played today is left out." },
  ],
};

/** One of these games, each with the same chance. */
export const pickRandom = (from: readonly Game[]): Game | undefined => from[Math.floor(Math.random() * from.length)];

/** What Play on the random page starts: a game, on a random level where it has levels. */
export interface RandomDraw { game: Game; level?: Difficulty }
export function drawRandom(from: readonly Game[]): RandomDraw | null {
  const game = pickRandom(from);
  return game ? { game, level: game.difficulties ? randomLevel() : undefined } : null;
}
