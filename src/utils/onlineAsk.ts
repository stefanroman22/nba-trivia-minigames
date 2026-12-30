// What Play online opens with. A game's page passes its game and level in the address, so a refresh or the way back
// keeps them and the plain /online from the menu starts fresh. The page is not indexed (app/online), whatever its query.
import { DIFFICULTY_LEVELS } from "../hooks/useDifficulty";
import type { Game } from "../types/types";
import { ONLINE_PATH } from "./challenge";
import { playableGames } from "./GameUtils";
import type { Ask } from "./roomPlan";
import { NOT_ONLINE } from "./roomSizes";

export const ONLINE_GAMES = playableGames.filter((g) => !NOT_ONLINE.has(g.id));

/** Play online with `game` picked, on `level`; plain (a random game) without one, or for one that can't be played online. */
export function onlinePath(game?: Game, level?: Ask["level"]): string {
  if (!game || !ONLINE_GAMES.includes(game)) return ONLINE_PATH;
  return `${ONLINE_PATH}?game=${game.id}${game.difficulties && level && level !== "random" ? `&level=${level}` : ""}`;
}

/** The address that opens with these choices; plain for a random game or a series. */
export const askPath = (ask: Ask): string => onlinePath(ask.what === "game" ? ask.game : undefined, ask.level);

/** The choices an address opens with. */
export function askFrom(params: { get(name: string): string | null } | null): Ask {
  const game = ONLINE_GAMES.find((g) => g.id === params?.get("game"));
  if (!game) return { what: "random", game: ONLINE_GAMES[0], games: 3, level: "easy" };
  return { what: "game", game, games: 3, level: DIFFICULTY_LEVELS.find((l) => l.key === params?.get("level"))?.key ?? "random" };
}
