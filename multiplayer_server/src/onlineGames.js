// multiplayer_server/src/onlineGames.js
//
// The games a 1v1 in a random game, or a series, can draw: every game the site shows that can be played
// online (src/utils/GameUtils.tsx; test/levels.test.js fails when the two lists drift apart).
//   max     the highest score of one online round, what a series counts as 100 points (series.js)
//   levels  has Easy / Medium / Hard
//   solve   one hard puzzle that most visitors do not solve: never a newcomer's first random game

const { SERIES_POINTS, seriesDifficulty } = require("./seriesDifficulty");

const ONLINE_GAMES = [
  { id: "series-winner", name: "Guess the Series Winner", max: 200, levels: true },
  { id: "name-logo", name: "Name the NBA Club", max: 50 },
  { id: "guess-mvps", name: "Guess the Award Winner", max: 100 },
  { id: "starting-five", name: "Fill in the Starting 5", max: 300 },
  { id: "fan-favorites", name: "Fan Favorites", max: 200 },
  { id: "tictactoe", name: "NBA Tic-Tac-Toe", max: 300, levels: true },
  { id: "wordle", name: "NBA Wordle", max: 200, solve: true },
  { id: "career-path", name: "Career Path Challenge", max: 200, solve: true },
  { id: "who-are-ya", name: "Who Are Ya?", max: 250, solve: true },
  { id: "contexto", name: "LeContexto", max: 350, solve: true },
];
const LEVELS = ["easy", "medium", "hard"];
// The level of a random game that has levels: of ten, five easy, four medium, one hard (owner, 2026-12-28).
const LEVEL_ODDS = { easy: 0.5, medium: 0.4, hard: 0.1 };

const byId = new Map(ONLINE_GAMES.map((g) => [g.id, g]));
const gameOf = (id) => byId.get(id) ?? null;
const hasLevels = (id) => Boolean(byId.get(id)?.levels);
const cleanLevel = (v) => (LEVELS.includes(v) ? v : null);

/** A random online game. `avoid`: ids not to draw while anything else is left; `newcomer`: someone's first match. */
function randomGame({ avoid = [], newcomer = false } = {}, rand = Math.random) {
  const start = newcomer ? ONLINE_GAMES.filter((g) => !g.solve) : ONLINE_GAMES;
  const fresh = start.filter((g) => !avoid.includes(g.id));
  const from = fresh.length ? fresh : start;
  return from[Math.floor(rand() * from.length)];
}

/** A level by those odds. `noHard`: medium takes the place of hard. */
function randomLevel({ noHard = false } = {}, rand = Math.random) {
  const r = rand();
  if (r < LEVEL_ODDS.easy) return "easy";
  return noHard || r < LEVEL_ODDS.easy + LEVEL_ODDS.medium ? "medium" : "hard";
}

/** The highest score this round could give. A Series Winner round pays each series by its own level. */
function roundMax(gameId, gameData) {
  if (gameId === "series-winner" && gameData?.length && gameData.every((r) => r?.match_id && r?.round)) {
    return gameData.reduce((sum, r) => sum + SERIES_POINTS[seriesDifficulty(r)], 0);
  }
  return byId.get(gameId)?.max ?? 100;
}

module.exports = { ONLINE_GAMES, LEVELS, gameOf, hasLevels, cleanLevel, randomGame, randomLevel, LEVEL_ODDS, roundMax };
