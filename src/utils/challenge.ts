// Challenges between friends as the relay sends them (multiplayer_server/src/index.js challengeFriend), and their words.
import type { Difficulty, Game, PlayerInfo } from "../types/types";
import { levelName, type SeriesLength, type SeriesLevel } from "./seriesView";

/** The Online page. */
export const ONLINE_PATH = "/online";

export interface SeriesWant { games: SeriesLength; level: SeriesLevel }
/** What is played: a series, a game, or (neither) a random game. `level`: the game's own; left out, a random one. */
export interface ChallengeWhat { game?: Game; level?: Difficulty; series?: SeriesWant }

interface Asked { gameName: string | null; games: number | null; level: SeriesLevel | null }
export interface WireChallenge extends Asked { id: string; inMs: number }
export interface ReceivedChallenge extends Asked {
  id: string;
  from: PlayerInfo;
  /** When it runs out, on this device's clock. */
  until: number;
  /** Accept was pressed: the match is on its way. */
  answering?: boolean;
}
/** `id` and `until` are null until the game server has taken it. */
export interface SentChallenge extends Asked { id: string | null; to: { id: string; username: string }; until: number | null }
export interface Challenges { received: ReceivedChallenge[]; sent: SentChallenge | null; note: string | null }
export const NO_CHALLENGES: Challenges = { received: [], sent: null, note: null };

export const liveChallenge = ({ id, gameName, games, level, inMs }: WireChallenge) => ({ id, gameName, games, level, until: Date.now() + inMs });

export const ENDED_TEXT = {
  declined: (name: string) => `${name} declined your challenge.`,
  expired: (name: string) => `${name} didn't answer your challenge.`,
  busy: (name: string) => `${name} started another game.`,
};

/** What the challenge is for, in a few words. */
export function challengeText({ gameName, games, level }: Asked): string {
  if (games) return `Series of ${games} games, ${level === "random" ? "random levels" : levelName(level ?? "easy")}`;
  if (!gameName) return "Random game";
  return level && level !== "random" ? `${gameName}, ${levelName(level)}` : gameName;
}
