// The level of a playoff series in Guess the Series Winner: the owner's rule, worked out from the series he labeled
// (scripts/fixtures/series-difficulty-picks.txt, all of which it reproduces: npm run test:series-difficulty).
// Guideline and reasons: .claude/skills/nba-question-writer/references/difficulty/series-winner.md; change both
// together. Computed from the row itself, so a series added by a data refresh has its level at once.
// Type-only imports, so plain Node can test it.
import type { Difficulty } from "../types/types";

/** `match_id` is "<season>-<teamId>-<teamId>", e.g. "2015-16-1610612739-1610612744". */
export interface SeriesKey { match_id: string; round: string }

const CLEVELAND = "1610612739";
const CHICAGO = "1610612741";
const MIAMI = "1610612748";
const LAKERS = "1610612747";

// First season (start year) of Medium and of Easy; anything earlier is Hard. A first round fades from memory
// sooner than a later round, so its limits are later.
const LATER_ROUNDS = { medium: 1979, easy: 2011 };
const FIRST_ROUND = { medium: 1985, easy: 2019 };

/** Kobe Bryant's seven NBA Finals, 1999-00 to 2009-10: Easy because the owner said so (2026-12-23). */
const isKobeFinals = (year: number, round: string, teams: string[]) =>
  round === "NBA Finals" && teams.includes(LAKERS) && year >= 1999 && year <= 2009;

/** Series fans know although their season alone would make them Medium, read from one pick per player. */
function isIconic(year: number, round: string, teams: string[]): boolean {
  // Michael Jordan's six NBA Finals.
  if (round === "NBA Finals" && teams.includes(CHICAGO) && year >= 1990 && year <= 1997) return true;
  // LeBron James from the second round on: first Cleveland years, then his first Miami season.
  if (round === "First Round") return false;
  return (teams.includes(CLEVELAND) && year >= 2003 && year <= 2009) || (teams.includes(MIAMI) && year === 2010);
}

const parse = ({ match_id, round }: SeriesKey) => ({
  year: Number(match_id.slice(0, 4)),
  teams: match_id.split("-").slice(2),
  limits: round === "First Round" ? FIRST_ROUND : LATER_ROUNDS,
});

export function seriesDifficulty(series: SeriesKey): Difficulty {
  const { year, teams, limits } = parse(series);
  if (year >= limits.easy || isIconic(year, series.round, teams) || isKobeFinals(year, series.round, teams)) return "easy";
  return year >= limits.medium ? "medium" : "hard";
}

/** True where the owner's picks leave the rule room for doubt: the iconic series, and the seasons around a limit
 *  that no pick settles. */
export function isUnsure(series: SeriesKey): boolean {
  const { year, teams } = parse(series);
  if (isIconic(year, series.round, teams)) return true;
  return series.round === "First Round" ? year === 2018 || year === 2019 : year === 2010;
}

/** Admin panel: the sources whose records are playoff series: the table (`series_id`) and the served file (`match_id`). */
const SERIES_SOURCES = new Set(["db:playoffseries", "pool:playoff"]);

/** The level of one record, or null when it is not a playoff series. */
export function levelOfRecord(sourceKey: string, row: Record<string, unknown>): Difficulty | null {
  const id = row.match_id ?? row.series_id;
  if (!SERIES_SOURCES.has(sourceKey) || typeof id !== "string" || typeof row.round !== "string") return null;
  return seriesDifficulty({ match_id: id, round: row.round });
}
