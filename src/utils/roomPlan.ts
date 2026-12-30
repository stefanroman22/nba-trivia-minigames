// What a private room plays next, as the relay keeps it (multiplayer_server/src/index.js cleanPlan).
import type { Difficulty, Game } from "../types/types";
import type { ChallengeWhat, SeriesWant } from "./challenge";
import type { SeriesLength, SeriesLevel } from "./seriesView";

export interface RoomPlan {
  /** A random game, on a random level. */
  any?: boolean;
  series?: SeriesWant | null;
  /** The level of the one game it names; null for a random one. */
  level?: Difficulty | null;
}

export type What = "random" | "game" | "series";
/** The choices on Play online: which of the three, and each one's own settings. */
export interface Ask { what: What; game: Game; games: SeriesLength; level: SeriesLevel }

export const whatOf = ({ what, game, games, level }: Ask): ChallengeWhat =>
  what === "series" ? { series: { games, level } }
    : what === "game" ? { game, level: game.difficulties && level !== "random" ? level : undefined } : {};

export const planOf = ({ what, games, level }: Ask): RoomPlan => ({
  any: what === "random",
  series: what === "series" ? { games, level } : null,
  level: what === "game" && level !== "random" ? level : null,
});

export const askOf = (plan: RoomPlan | undefined, game: Game): Ask => ({
  what: plan?.series ? "series" : plan?.any ? "random" : "game",
  game,
  games: plan?.series?.games ?? 3,
  level: plan?.series?.level ?? plan?.level ?? "random",
});
