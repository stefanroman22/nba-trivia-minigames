// multiplayer_server/src/seriesDifficulty.js
//
// The level of a playoff series and what a right pick pays on it. CommonJS twin of
// src/utils/seriesDifficulty.ts and gameScoring.ts SERIES_POINTS: test/levels.test.js compares both over
// every series, so a change on one side only fails there.

const CLEVELAND = "1610612739";
const CHICAGO = "1610612741";
const MIAMI = "1610612748";
const LAKERS = "1610612747";
const LATER_ROUNDS = { medium: 1979, easy: 2011 };
const FIRST_ROUND = { medium: 1985, easy: 2019 };

const SERIES_POINTS = { easy: 10, medium: 20, hard: 40 };

function seriesDifficulty({ match_id: id, round }) {
  const year = Number(String(id).slice(0, 4));
  const teams = String(id).split("-").slice(2);
  const finals = round === "NBA Finals";
  const limits = round === "First Round" ? FIRST_ROUND : LATER_ROUNDS;
  const kobe = finals && teams.includes(LAKERS) && year >= 1999 && year <= 2009;
  const jordan = finals && teams.includes(CHICAGO) && year >= 1990 && year <= 1997;
  const lebron = round !== "First Round"
    && ((teams.includes(CLEVELAND) && year >= 2003 && year <= 2009) || (teams.includes(MIAMI) && year === 2010));
  if (year >= limits.easy || kobe || jordan || lebron) return "easy";
  return year >= limits.medium ? "medium" : "hard";
}

module.exports = { SERIES_POINTS, seriesDifficulty };
