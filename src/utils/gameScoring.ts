// Pure scoring rules shared by the renderers — type imports only, so scripts/test-game-scoring.mjs can load it
// under `node --experimental-strip-types`. The backend caps each game at the same maxima
// (backend/trivia/awarding.py GAME_MAX_POINTS).
//
// Change a game's points HERE and nowhere else. The texts players read are computed from these numbers
// (utils/GameUtils.tsx, utils/gameContext.ts); `npm run points:sync` rewrites the copies that cannot be (the server
// caps, the guides), and runs by itself after an edit made with Claude Code; `npm run check:game-points` (lint)
// fails when a place still disagrees. See the game-points skill.
import type { Difficulty, Game } from "../types/types";

/** Guess the Series Winner: points per right pick, by the level of the series (utils/seriesDifficulty.ts). Solo
 *  deals one level a game; an online round mixes levels, and each series pays its own. */
export const SERIES_POINTS: Record<Difficulty, number> = { easy: 10, medium: 20, hard: 40 };
export const SERIES_ROUNDS = 5;

/** Games that pay a fixed number per right answer and ask five a game. */
export const ANSWER_POINTS = { "name-logo": 10, "guess-mvps": 20, "starting-five": 60 };
export const ANSWERS_PER_GAME = 5;

/** What a game pays on one level: per right answer and for a perfect game. Null when its levels all pay the same. */
export function levelPoints(game: Pick<Game, "maxPoints" | "difficulties"> | undefined, level: Difficulty): { each: number; max: number } | null {
  const paid = game?.difficulties?.map((d) => d.points ?? 0) ?? [];
  const each = game?.difficulties?.find((d) => d.key === level)?.points;
  return game && each ? { each, max: (game.maxPoints * each) / Math.max(...paid) } : null;
}

/** Career Path: solved = 200 minus 40 per wrong guess, floor 40; out of guesses = 0 (the renderer). */
export const CAREER_PATH_MAX = 200;
export const CAREER_PATH_COST = 40;
export const CAREER_PATH_MIN = 40;
export function careerPathScore(wrong: number): number {
  return Math.max(CAREER_PATH_MIN, CAREER_PATH_MAX - CAREER_PATH_COST * wrong);
}

/** Who Are Ya?: 250 minus 30 per wrong guess (8 guesses, so the lowest win is 40). */
export const WHO_ARE_YA_MAX = 250;
export const WHO_ARE_YA_COST = 30;
export function whoAreYaScore(wrong: number): number {
  return Math.max(0, WHO_ARE_YA_MAX - WHO_ARE_YA_COST * wrong);
}

/** Fan Favorites: the board's share of 200. */
export const FAN_FAVORITES_MAX = 200;
export function fanFavoritesScore(found: number, total: number): number {
  return total > 0 ? Math.round((FAN_FAVORITES_MAX * found) / total) : 0;
}

/** Wordle: first try = 500 solo / 200 online, one step less per used attempt. Online has no daily
 *  lock, so it can't pay the daily jackpot. */
export const WORDLE_MAX_GUESSES = 5;
export const WORDLE_SOLO_PER_GUESS = 100;
export const WORDLE_ONLINE_PER_GUESS = 40;
export function wordlePoints(attemptIndex: number, multiplayer: boolean): number {
  return (WORDLE_MAX_GUESSES - attemptIndex) * (multiplayer ? WORDLE_ONLINE_PER_GUESS : WORDLE_SOLO_PER_GUESS);
}

/** Tic-Tac-Toe solo: points per claimed cell by the level played; a cleared board pays one cell extra. */
export const TTT_POINTS: Record<Difficulty, number> = { easy: 10, medium: 20, hard: 40 };
export const TTT_CELLS = 9;
export function tttScore(cells: number, perCell: number): number {
  return perCell * (cells + (cells === TTT_CELLS ? 1 : 0));
}
/** The online duel, on any level: fixed by the relay (multiplayer_server/src/turnGames.js), repeated here for the texts. */
export const TTT_ONLINE = { win: 300, draw: 180, loss: 45 };

/** LeContexto: 350 through the tenth guess, minus 10 per guess after it and minus 30 per hint, floor 100. */
export const CONTEXTO_MAX = 350;
export const CONTEXTO_FREE_GUESSES = 10;
export const CONTEXTO_COST = 10;
export const CONTEXTO_HINT_COST = 30;
export const CONTEXTO_MIN = 100;
export function contextoScore(guesses: number, hints = 0): number {
  const lost = CONTEXTO_COST * Math.max(0, guesses - CONTEXTO_FREE_GUESSES) + CONTEXTO_HINT_COST * hints;
  return Math.max(CONTEXTO_MIN, CONTEXTO_MAX - lost);
}
