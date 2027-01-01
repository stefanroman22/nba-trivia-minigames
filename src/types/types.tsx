// Shared application types.
import type { AnswerReview } from "./review";

export interface User {
  username: string;
  email: string;
  profile_photo: string | null;
  points: number;
  rank: string;
}

/** Lightweight player info exchanged over the multiplayer socket. */
export interface PlayerInfo {
  /** Permanent public player id (#K7F3QD) — usernames may repeat. */
  id?: string | null;
  /** Never render an id for a masked player: a guest's is not one people can use. */
  masked?: boolean;
  /** Plays without an account: no id or rank to show ("Guest" stands where an account's #id does); `points` is what they scored in their tab. */
  guest?: boolean;
  username?: string;
  profile_photo?: string | null;
  /** 0 or absent = no photo; MultiplayerContext turns it into profile_photo (the photo URL). */
  photo_version?: number;
  rank?: string | number;
  points?: string | number;
}

/* ---- Per-game data shapes (as served by the Django /trivia endpoints) ---- */

export interface PlayoffSeries {
  season: string;
  round: string;
  team_a: string;
  team_b: string;
  /** Still served by the data; not rendered (teams show as TeamBadge). */
  team_a_logo?: string;
  team_b_logo?: string;
  team_a_abbreviation?: string;
  team_b_abbreviation?: string;
  team_a_wins: number;
  team_b_wins: number;
  winner: string;
  match_id: string;
}

export interface NbaTeamLogo {
  team_id: number;
  full_name: string;
  /** Still served by the data; not rendered. */
  logo?: string;
}

export interface AwardWinner {
  name: string;
  person_id?: number | null;
  team?: string | null;
  team_logo_url?: string | null;
}

/** A Guess the Award Winner row: one award season (backend trivia/data_pipeline/award_seasons.py).
 *  `award` / `winners` / `prompt` are absent on rows published before the award seasons. */
export interface MvpSeason {
  season: string;
  mvp: string;
  award?: string;
  winners?: AwardWinner[];
  prompt?: string;
}

export interface StartingFivePlayer {
  name: string;
  position: string;
}

export interface StartingFiveGame {
  team_a: string;
  team_b: string;
  /** Still served by the data; not rendered (teams show as TeamBadge). */
  team_a_logo?: string;
  team_b_logo?: string;
  winning_team: string;
  final_score: string;
  game_date: string;
  starting_5: StartingFivePlayer[];
  game_id: string;
}

export interface FanFavoritesAnswer {
  answer: string;
  count: number;
  aliases?: string[];
}

// Answer entity type — selects the client's autocomplete source. Unknown /
// missing values fall back to free-text input.
export type FanFavoritesCategory = "player" | "team" | "season" | "coach";

export interface FanFavoritesQuestion {
  qid: string;
  prompt: string;
  survey_date?: string;
  category?: FanFavoritesCategory;
  answers: FanFavoritesAnswer[];
  /** Right answers left off the board (it shows at most 8): naming one costs no heart. */
  also?: { answer: string; aliases?: string[] }[];
}

/* ---- Curated player index (frozen contract #1: players-index pool) ---- */

export interface PlayerTeamStint {
  abbr: string;
  name: string;
  start_year: number;
  end_year: number | null;
  gp: number | null;
  ppg: number | null;
}

export interface PlayerAwards {
  /** Award years (e.g. [2009, 2010]); empty array = never won. */
  mvp: number[];
  fmvp: number[];
  dpoy: number[];
  roty: number | null;
  smoy: number[];
  allstar_count: number;
  allnba_count: number;
  rings: number[];
}

export interface PlayerCareerTotals {
  pts: number;
  reb: number;
  ast: number;
  ppg: number;
  rpg: number;
  apg: number;
  seasons: number;
}

/** One row of the curated players-index pool (mirrors players_curated.json). */
export interface PlayerIndexEntry {
  person_id: number;
  full_name: string;
  aliases: string[];
  fame_tier: 1 | 2 | 3 | 4;
  position: "G" | "F" | "C" | "G-F" | "F-C";
  height_in: number | null;
  weight_lb: number | null;
  birth_year: number | null;
  country: string;
  college: string | null;
  draft: { year: number; round: number; pick: number; team_abbr: string } | null;
  jersey: number | null;
  is_active: boolean;
  teams: PlayerTeamStint[];
  awards: PlayerAwards;
  career: PlayerCareerTotals;
}

/** A player-matching rule (semantics implemented in utils/criteria.ts). */
export interface Criterion {
  // `teammate` (Tic-Tac-Toe only, value = a star's person_id) is resolved at publish time into the board's valid ids.
  type: "team" | "award" | "country" | "draft" | "college" | "stat" | "era" | "position" | "teammate";
  value: string;
  label: string;
}

/* ---- Per-game round payloads for the criteria/board games ---- */

export interface HeatmapBoard {
  qid: string;
  hexes: { id: number; criterion: Criterion; neighbors: number[] }[];
}

export interface ConnectionsBoard {
  qid: string;
  tiles: string[];
  groups: { label: string; difficulty: number; members: string[] }[];
}

export interface GridConfig {
  qid: string;
  rows: Criterion[];
  cols: Criterion[];
}

export interface BingoCard {
  qid: string;
  cells: Criterion[];
}

/** One side of a Who Would Win matchup. */
export interface WwwSide {
  label: string;
  sub?: string;
}

/** Who Would Win matchup row (backend/trivia/data/who-would-win.json). */
export interface WwwMatchup {
  qid: string;
  a: WwwSide;
  b: WwwSide;
}

/** A game's payload is an array of one of these shapes (Wordle = string[]). */
export type GameData =
  | PlayoffSeries
  | NbaTeamLogo
  | MvpSeason
  | StartingFiveGame
  | FanFavoritesQuestion
  | HeatmapBoard
  | ConnectionsBoard
  | GridConfig
  | BingoCard
  | WwwMatchup
  | PlayerIndexEntry
  | Question
  | string;

export interface GameError {
  title: string;
  message: string;
}

export interface FetchResult {
  success: boolean;
  data?: GameData[];
  error?: GameError;
  /** Daily games (Wordle, Contexto): the Paris day daily-play claimed the play for, as the server sent
   *  it. MiniGame sends it back unchanged with the run's log-session, so a run started before Paris
   *  midnight and finished after it is paid for the day it was started. */
  day?: string;
  /** Daily games: the start failed because today's play is already used up. */
  locked?: true;
  /** A friend's round (fetchData's `ids`) that no longer exists, or never did. */
  gone?: true;
  /** A friend's round: the level its questions are of. */
  difficulty?: Difficulty;
}

/** A question's difficulty band (Tic-Tac-Toe: item [1] of the published question index). */
export type Difficulty = "easy" | "medium" | "hard";

export interface Game {
  id: string;
  name: string;
  description: string;
  /** A second line under `description` on the game's own idle screen only. */
  idleNote?: string;
  /** The h1 of the game's own page, when it says more than the name (its search phrase); falls back to `name`. */
  heading?: string;
  /** 120-160 character search description (meta description, llms.txt); falls back to `description`. */
  seoDescription?: string;
  /** Search-result title (page title, Open Graph, Twitter), starting with the game's keyword-map primary phrase; falls back to `name`. The root template appends ` | Swish Quest`. */
  seoTitle?: string;
  /** Short uppercase category label shown on the card pill and game chip. */
  tag: string;
  instruction: string;
  /** Short lead-in shown at the top of the "How to play" modal. */
  intro: string;
  /** Numbered rules shown in the "How to play" modal. */
  rules: { n: string; t: string }[];
  loadingMessage: string;
  backgroundImage: string;
  urlPath: string;
  pointsPerCorrect: number;
  /** The most one game can pay; with points per level, a perfect game on the best-paid level. */
  maxPoints: number;
  /** Idle-screen chip for the session length; defaults to "5 rounds". */
  roundsLabel?: string;
  /** Difficulties the idle screen lets the player pick from (a switch above Play); the pick reaches
   *  `fetchData`. Omitted = no switch, and fetchData gets no options. */
  difficulties?: readonly { key: Difficulty; label: string; /** Points per right answer on this level; omitted = `pointsPerCorrect` on every level. */ points?: number }[];
  /** `peek`: a run dealt before anyone pressed Play; its questions are not marked as shown (utils/seenCore.ts). */
  fetchData: (opts?: { difficulty?: Difficulty; peek?: boolean; /** Exactly these questions, in this order: a friend's shared round (utils/friendRound.ts). */ ids?: string[] }) => Promise<FetchResult>;
  handleError: (error: GameError) => void;
  /** Excluded from every user-facing listing (grid, rail, switch pickers) while still catalogued for admin use. */
  hidden?: boolean;
}

/** Called by a renderer when a game finishes, with the final score.
 *  `inPlace` (single-player) awards points but keeps the renderer mounted so it
 *  can show its own end panel (answers-in-view games) instead of the full-screen
 *  result overview. Omitted = today's overview flow.
 *  `review` is the round's read-only answer snapshot (types/review.ts): online it feeds the
 *  "See answers" modal once the player has finished; single-player ignores it. */
/** Solo only: the points a game has earned so far, called on every change (hooks/useReportScore). */
export type OnScore = (score: number) => void;
export type OnGameEnd = (finalScore: number, opts?: { inPlace?: boolean; review?: AnswerReview }) => void;

export interface RoomState {
  status: "idle" | "loading" | "ready" | "active" | "complete" | "playing" | "matched";
  code: number | null;
  game: Game | null;
  opponent: PlayerInfo | null;
  gameData: GameData[] | null;
  selfSocketId: string | null;
  role: "host" | "guest" | null;
}

/* ---- Pre-generated questions (docs/superpowers/specs/2026-09-10-questions-store-design.md) ---- */

export interface QuestionsManifest {
  schema: number;
  version: string;
  dataset: { players: string };
  names: string;
  games: Record<string, { index: string; count: number }>;
}

export interface NamesEntry {
  id: number;
  full_name: string;
  aliases: string[];
  position: PlayerIndexEntry["position"] | null;
  birth_year: number | null;
  jersey: number | null;
  team_abbr: string | null;
  draft: PlayerIndexEntry["draft"];
}

export interface QuestionIndex {
  schema: number;
  game: string;
  version: string;
  dataset: { players: string };
  /** Per game: [qid] | [qid, weight] | [qid, day] | [qid, namesCount] */
  items: (string | number)[][];
  /** qid -> level ("easy" | "medium" | "hard") of the labelled questions; absent when the index labels none. */
  bands?: Record<string, string>;
}

interface QuestionBase {
  schema: number;
  game: string;
  qid: string;
}
export interface CareerPathQuestion extends QuestionBase { player: PlayerIndexEntry }
export interface WhoAreYaQuestion extends QuestionBase { player: PlayerIndexEntry }
export interface TicTacToeQuestion extends QuestionBase { rows: Criterion[]; cols: Criterion[]; valid: number[][] }
export interface SuperDraftSlot { kind: "team" | "draft" | "country"; value: string; label: string; sub: string; eligible: [number, number | null, number, number, number | null][] }
export interface SuperDraftQuestion extends QuestionBase { slots: SuperDraftSlot[] }
export interface ContextoQuestion extends QuestionBase { day: string; secret: PlayerIndexEntry; ranking: [number, number][] }
export interface ImposterQuestion extends QuestionBase { names: string[] }
export type Question =
  | CareerPathQuestion | WhoAreYaQuestion | TicTacToeQuestion
  | SuperDraftQuestion | ContextoQuestion | ImposterQuestion;
