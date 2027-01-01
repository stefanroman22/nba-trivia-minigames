// A series of online games as the relay sends it (multiplayer_server/src/series.js viewFor), and its words.
import type { Difficulty } from "../types/types";

export type SeriesLevel = Difficulty | "random";
export const SERIES_LENGTHS = [3, 5, 10] as const;
export type SeriesLength = (typeof SERIES_LENGTHS)[number];

export interface SeriesTotals { points: number; wins: number }
export interface SeriesGame {
  id: string;
  name: string;
  /** Null for a game without levels. */
  level: Difficulty | null;
  result: { you: number; them: number; winner: "you" | "them" | "tie"; winnerName?: string } | null;
}
/** One player's row in a series of three or more, best first. */
export interface SeriesRow extends SeriesTotals { id?: string | null; username?: string; you: boolean }
export interface SeriesView {
  level: SeriesLevel;
  /** The game being played, or the next one while the standings are up. */
  at: number;
  done: boolean;
  you: SeriesTotals;
  /** The opponent, or the best of them. */
  them: SeriesTotals;
  /** Everyone, when more than two play. */
  table?: SeriesRow[];
  outcome: "win" | "loss" | "tie" | null;
  /** Time until the next game starts; null while one is played and at the end. */
  nextInMs: number | null;
  games: SeriesGame[];
}

/** The standings follow a game's own result after this; the relay holds the next game back for both (SERIES_HOLD_MS). */
export const SERIES_RESULT_MS = 3500;

const LEVEL_NAMES: Record<SeriesLevel, string> = { easy: "Easy", medium: "Medium", hard: "Hard", random: "Random" };
export const levelName = (level: SeriesLevel): string => LEVEL_NAMES[level];
export const SERIES_LEVELS = (["easy", "medium", "hard", "random"] as const).map((key) => ({ key, label: LEVEL_NAMES[key] }));
export const playedIn = (s: SeriesView): number => s.games.filter((g) => g.result).length;
/** The line over the standings between two games. */
export const standingsText = (left: number): string => `Standings, ${left} ${left === 1 ? "game" : "games"} left`;

/** What a game's score counts for in a series (multiplayer_server/src/series.js countsFor). */
export const outOf100 = (score: number, max: number): number => Math.min(100, Math.round((100 * score) / Math.max(1, max)));

export type ProposalKind = "again" | "switch" | "random" | "series";
export interface ProposalDetails { type: ProposalKind; gameName?: string; level?: SeriesLevel; games?: number }

/** What a request is for: "Alex <wants ...>". */
export function proposalText({ type, gameName, level, games }: ProposalDetails): string {
  switch (type) {
    case "switch": return `wants to switch to ${gameName || "another game"}`;
    case "random": return "wants to play a random game";
    case "series": return `wants to play a series of ${games} games, ${level === "random" ? "each on a random level" : `level ${levelName(level ?? "easy")}`}`;
    default: return "wants a rematch";
  }
}
/** The same request, from the side that sent it. */
export function sentText({ type, gameName, games }: ProposalDetails): string {
  switch (type) {
    case "switch": return `Switch to ${gameName || "new game"} sent`;
    case "random": return "Random game request sent";
    case "series": return `Series of ${games} request sent`;
    default: return "Rematch request sent";
  }
}
