// multiplayer_server/src/series.js
//
// A series: 3, 5 or 10 games in a row between the same two players. Rules only, no sockets: index.js deals the
// rounds, records each result here and sends every player their own view.

const { ONLINE_GAMES, LEVELS, hasLevels } = require("./onlineGames");

const LENGTHS = [3, 5, 10];
// Every game counts for the same: its score as a share of the most it can pay, out of 100. false adds up the
// games' own points instead, where one Starting Five outweighs six logo rounds.
const OUT_OF_100 = true;

/** `level` is easy, medium, hard or "random" (each game its own). Returns null for a length we don't play. */
function createSeries({ games, level }, rand = Math.random) {
  if (!LENGTHS.includes(games)) return null;
  const pool = [...ONLINE_GAMES];
  const plan = [];
  while (plan.length < games) {
    if (pool.length === 0) pool.push(...ONLINE_GAMES);
    const g = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    plan.push(planned(g, level, rand));
  }
  return { level, plan, at: 0, results: [], done: false };
}

function planned(game, level, rand) {
  const drawn = level === "random" ? LEVELS[Math.floor(rand() * LEVELS.length)] : level;
  return { id: game.id, name: game.name, level: hasLevels(game.id) ? drawn : null };
}

/** The game that could not be loaded is replaced once by one that is not in the series yet, if there is one. */
function swapCurrent(series, rand = Math.random) {
  if (series.swappedAt === series.at) return false;
  const used = new Set(series.plan.map((g) => g.id));
  const free = ONLINE_GAMES.filter((g) => !used.has(g.id));
  const from = free.length ? free : ONLINE_GAMES.filter((g) => g.id !== series.plan[series.at].id);
  series.plan[series.at] = planned(from[Math.floor(rand() * from.length)], series.level, rand);
  series.swappedAt = series.at;
  return true;
}

/** `rows`: rankRoom's rows of the game just played; `max`: the most that round could pay. */
function record(series, rows, max) {
  const winner = rows.find((r) => r.outcome === "win")?.uid ?? null;
  const points = Object.fromEntries(rows.map((r) => [
    r.uid, OUT_OF_100 ? Math.min(100, Math.round((100 * r.score) / Math.max(1, max))) : r.score,
  ]));
  const times = Object.fromEntries(rows.map((r) => [r.uid, r.elapsedMs ?? 0]));
  series.results.push({ winner, points, times });
  series.done = series.results.length === series.plan.length;
}

const sum = (series, key, uid) => series.results.reduce((n, r) => n + (r[key][uid] ?? 0), 0);
const totalsOf = (series, uid) => ({
  points: sum(series, "points", uid),
  wins: series.results.filter((r) => r.winner === uid).length,
});

/** "win" | "loss" | "tie" for `uid`: most points, then most games won, then the least time. */
function outcomeFor(series, uid, other) {
  const [me, them] = [totalsOf(series, uid), totalsOf(series, other)];
  const gap = me.points - them.points || me.wins - them.wins || sum(series, "times", other) - sum(series, "times", uid);
  return gap > 0 ? "win" : gap < 0 ? "loss" : "tie";
}

/** What `uid` sees. `at` is the game being played, or the next one while the standings are up. */
function viewFor(series, uid, other, nextInMs = null) {
  return {
    level: series.level,
    at: Math.min(series.results.length, series.plan.length - 1),
    done: series.done,
    you: totalsOf(series, uid),
    them: totalsOf(series, other),
    outcome: series.done ? outcomeFor(series, uid, other) : null,
    nextInMs,
    games: series.plan.map((g, i) => {
      const r = series.results[i];
      return {
        ...g,
        result: !r ? null : {
          you: r.points[uid] ?? 0, them: r.points[other] ?? 0,
          winner: r.winner === null ? "tie" : r.winner === uid ? "you" : "them",
        },
      };
    }),
  };
}

module.exports = { LENGTHS, OUT_OF_100, createSeries, swapCurrent, record, totalsOf, outcomeFor, viewFor };
