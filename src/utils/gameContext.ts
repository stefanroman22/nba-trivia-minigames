// What every game is, in one place: who can play it, where its questions come from, and whether it has Easy / Medium /
// Hard. The admin panel shows it (components/admin/GameFacts.tsx) and the assign-difficulty skill reads it
// (node scripts/difficulty/run.mjs context). Points, rounds and levels stay in the game's own entry (GameUtils.tsx),
// room sizes in roomSizes.ts: gameFacts() joins them. A new game needs an entry here (npm run check:game-context,
// part of lint). No images or JSX, so Node can read it (scripts/difficulty/lib/ts-imports.mjs).
import type { Game } from "../types/types";
import {
  CAREER_PATH_COST, CAREER_PATH_MAX, CAREER_PATH_MIN, CONTEXTO_COST, CONTEXTO_FREE_GUESSES, CONTEXTO_HINT_COST, CONTEXTO_MAX, CONTEXTO_MIN,
  FAN_FAVORITES_MAX, TTT_CELLS, TTT_ONLINE, TTT_POINTS, WHO_ARE_YA_COST, WHO_ARE_YA_MAX,
  WORDLE_ONLINE_PER_GUESS, WORDLE_SOLO_PER_GUESS, tttScore, wordlePoints,
} from "./gameScoring";
import { NOT_ONLINE, roomBounds } from "./roomSizes";
import { WWW_MAX_POINTS, WWW_POINTS_MAJORITY, WWW_POINTS_MINORITY } from "./whoWouldWinPoints";

export type DifficultyContext =
  /** Players can pick a level. `rule` is the code that decides it, `guide` the owner's guideline in words. */
  | { status: "served"; how: string; rule: string; guide: string }
  /** Levels would make sense; `how` says what could decide them. */
  | { status: "possible"; how: string }
  /** Not looked at yet (a hidden game). */
  | { status: "undecided"; how: string }
  /** Levels would not make sense. */
  | { status: "unsuitable"; how: string };

export interface GameContext {
  /** No solo play: friend rooms only. */
  onlineOnly?: true;
  /** One puzzle a day, the same for everyone. */
  daily?: true;
  /** Online play takes turns on one board; otherwise everyone gets the same round. */
  turns?: true;
  /** The scoring in words, for a game that does not pay a fixed number per right answer. */
  points?: string;
  /** One question of this game. */
  question: string;
  /** Where the questions come from and how new ones arrive. */
  source: string;
  difficulty: DifficultyContext;
}

const GUIDES = ".claude/skills/nba-question-writer/references/difficulty";
const HIDDEN: DifficultyContext = { status: "undecided", how: "The game is hidden: decide when it ships." };

export const GAME_CONTEXT: Record<string, GameContext> = {
  tictactoe: {
    points: `${TTT_POINTS.easy} easy, ${TTT_POINTS.medium} medium, ${TTT_POINTS.hard} hard per cell, one cell extra for a full board, ${tttScore(TTT_CELLS, TTT_POINTS.hard)} at most (online win ${TTT_ONLINE.win}, draw ${TTT_ONLINE.draw}, loss ${TTT_ONLINE.loss})`,
    turns: true,
    question: "A 3 by 3 board: three teams by three facts",
    source: "Question bank. New boards come from the question writer.",
    difficulty: {
      status: "served", how: "The hardest column decides, then how many known players fit each cell. A label by hand always wins.",
      rule: "backend/trivia/questions/games/tictactoe_difficulty.py", guide: `${GUIDES}/tictactoe.md`,
    },
  },
  "series-winner": {
    question: "One real playoff series: which team won",
    source: "NBA records. New series arrive with the data refresh.",
    difficulty: {
      status: "served", how: "How long ago it was and which round, with the Jordan, Kobe and LeBron series as easy.",
      rule: "src/utils/seriesDifficulty.ts", guide: `${GUIDES}/series-winner.md`,
    },
  },
  "name-logo": {
    question: "One team logo, turned and recolored",
    source: "The 30 NBA teams. It never grows.",
    difficulty: { status: "unsuitable", how: "30 logos in three levels would repeat after two games." },
  },
  "guess-mvps": {
    question: "One award in one season: who won it",
    source: "NBA records. Five new ones a season.",
    difficulty: { status: "possible", how: "Which award, how long ago, how famous the winner is." },
  },
  "starting-five": {
    question: "One real game: the winner's five starters",
    source: "NBA box scores since 2010. New games arrive with the data refresh.",
    difficulty: { status: "possible", how: "How many of the five starters are well known, and the season." },
  },
  wordle: {
    points: `${wordlePoints(0, false)} on the first try, ${WORDLE_SOLO_PER_GUESS} less per extra try (online ${wordlePoints(0, true)}, ${WORDLE_ONLINE_PER_GUESS} less)`,
    daily: true,
    question: "The last name of a well-known player, five or six letters",
    source: "A fixed list of well-known players (backend/trivia/data_static/wordle_names.json), one a day.",
    difficulty: { status: "unsuitable", how: "Everyone shares one word a day." },
  },
  "fan-favorites": {
    points: `The share of answers found, of ${FAN_FAVORITES_MAX}`,
    question: "One survey: name the top answers",
    source: "Survey boards. New ones come from the question writer.",
    difficulty: { status: "possible", how: "How many answers there are and how well known they are." },
  },
  heatmap: { question: "One hex board", source: "Boards written by hand.", difficulty: HIDDEN },
  connections: { question: "One board of 16 names in four groups", source: "Boards written by hand.", difficulty: HIDDEN },
  "career-path": {
    points: `${CAREER_PATH_MAX}, minus ${CAREER_PATH_COST} per wrong guess, at least ${CAREER_PATH_MIN} when solved`,
    question: "One player's teams in order: who is he",
    source: "Question bank. New players come from the question writer.",
    difficulty: { status: "possible", how: "How famous the player is, when he played, how many teams he had." },
  },
  "nba-grid": { question: "A 3 by 3 grid of facts", source: "Grids written by hand.", difficulty: HIDDEN },
  "who-are-ya": {
    points: `${WHO_ARE_YA_MAX}, minus ${WHO_ARE_YA_COST} per wrong guess`,
    question: "One mystery player in 8 guesses",
    source: "Question bank. New players come from the question writer.",
    difficulty: { status: "possible", how: "How famous the player is and when he played." },
  },
  bingo: { question: "One card of 16 facts", source: "Cards written by hand.", difficulty: HIDDEN },
  contexto: {
    points: `${CONTEXTO_MAX}, minus ${CONTEXTO_COST} per guess after the first ${CONTEXTO_FREE_GUESSES} and ${CONTEXTO_HINT_COST} per hint, at least ${CONTEXTO_MIN}`,
    daily: true,
    question: "One secret player, found by closeness",
    source: "Question bank, one player a day.",
    difficulty: { status: "unsuitable", how: "Everyone shares one player a day." },
  },
  "pack-five": { question: "11 player cards, higher or lower", source: "Dealt from the player list.", difficulty: HIDDEN },
  superdraft: { question: "One draft against a target", source: "Dealt from the player list.", difficulty: HIDDEN },
  imposter: { onlineOnly: true, turns: true, question: "One mystery player, one player who does not know it", source: "Dealt from the best-known players.", difficulty: HIDDEN },
  "who-would-win": {
    points: `${WWW_POINTS_MAJORITY} with the majority, ${WWW_POINTS_MINORITY} without, ${WWW_MAX_POINTS} at most`,
    question: "Two great teams: vote for one",
    source: "Matchups from the question writer.",
    difficulty: { status: "unsuitable", how: "It is a vote, so there is no right answer." },
  },
};

type GameEntry = Pick<Game, "id" | "pointsPerCorrect" | "maxPoints" | "roundsLabel" | "difficulties" | "hidden">;
export type GameFact = { label: string; value: string };

/** "20", or "10 easy, 20 medium, 40 hard" when the levels pay differently. */
const paid = (game: GameEntry) =>
  game.difficulties?.some((d) => d.points) ? game.difficulties.map((d) => `${d.points ?? game.pointsPerCorrect} ${d.label.toLowerCase()}`).join(", ") : String(game.pointsPerCorrect);

/** The facts of one game in words, for the admin panel and the skill; empty for an id without context. */
export function gameFacts(game: GameEntry): GameFact[] {
  const c = GAME_CONTEXT[game.id];
  if (!c) return [];
  const { min, max } = roomBounds(game.id);
  const solo = c.onlineOnly ? "No" : c.daily ? "Yes, once a day, no account needed" : "Yes, no account needed";
  const online = NOT_ONLINE.has(game.id)
    ? "No"
    : `${min === max ? min : `${min} to ${max}`} players, no account needed, ${c.turns ? "taking turns" : "on the same questions"}`;
  const [levels, howLabel] = {
    served: [(game.difficulties ?? []).map((d) => d.label).join(" / "), "Level decided by"],
    possible: ["None yet", "Could be decided by"],
    undecided: ["None yet", "Why not"],
    unsuitable: ["None, does not fit this game", "Why not"],
  }[c.difficulty.status];
  return [
    ...(game.hidden ? [{ label: "Status", value: "Hidden from players" }] : []),
    { label: "Solo", value: solo },
    { label: "Online", value: online },
    { label: "Points", value: !game.maxPoints ? "None" : c.points ?? `${paid(game)} per right answer, ${game.maxPoints} at most` },
    { label: "One game", value: game.roundsLabel ?? "5 rounds" },
    { label: "One question", value: c.question },
    { label: "Questions", value: c.source },
    { label: "Difficulty", value: levels },
    { label: howLabel, value: c.difficulty.how },
  ];
}
