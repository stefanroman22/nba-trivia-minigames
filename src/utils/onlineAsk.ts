// What Play online opens with. A game's page passes its game and level in the address, so a refresh or the way back
// keeps them and the plain /online from the menu starts fresh. The page is not indexed (app/online), whatever its query.
import { DIFFICULTY_LEVELS } from "../hooks/useDifficulty";
import type { Game } from "../types/types";
import { ONLINE_PATH } from "./challenge";
import { playableGames } from "./GameUtils";
import { askOf, type Ask, type RoomPlan } from "./roomPlan";
import type { SeriesLength, SeriesView } from "./seriesView";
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

interface Played {
  phase: string;
  game: Game | null;
  level: Ask["level"] | null;
  random: boolean;
  series: Pick<SeriesView, "games" | "level"> | null;
  lobby: { game: Game; next?: RoomPlan } | null;
}

/** The choices that fit what is searched or played now, so the page shows them again afterwards. `now` itself when they
 *  already do, or while nothing is known yet (a search for any game). */
export function askPlayed({ phase, game, level, random, series, lobby }: Played, now: Ask): Ask {
  let next = now;
  if (phase === "lobby") {
    if (lobby) next = { ...askOf(lobby.next, lobby.game), games: lobby.next?.series?.games ?? now.games };
  } else if (series) next = { ...now, what: "series", games: series.games.length as SeriesLength, level: series.level };
  else if (random) next = { ...now, what: "random" };
  else if (game) {
    // A level that was left to chance stays that way.
    const drawn = now.what === "game" && now.game === game && now.level === "random";
    next = { ...now, what: "game", game, level: drawn ? now.level : level ?? now.level };
  }
  const same = next.what === now.what && next.game === now.game && next.games === now.games && next.level === now.level;
  return same ? now : next;
}
