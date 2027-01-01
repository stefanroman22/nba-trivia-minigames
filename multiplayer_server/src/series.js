// multiplayer_server/src/series.js
//
// A series: 3, 5 or 10 games in a row between the same players (two, or everyone in a private room). Rules only, no sockets: index.js deals the
// rounds, records each result here and sends every player their own view.

const { ONLINE_GAMES, hasLevels, randomLevel } = require("./onlineGames");

const LENGTHS = [3, 5, 10];
// Every game counts for the same: its score as a share of the most it can pay, out of 100. false adds up the
// games' own points instead, where one Starting Five outweighs six logo rounds.
const OUT_OF_100 = true;

/** `level` is easy, medium, hard or "random" (each game its own, none twice while another is left). `from`: the games
 *  it can hold. Returns null for a length we don't play. */
function createSeries({ games, level, from = ONLINE_GAMES }, rand = Math.random) {
  if (!LENGTHS.includes(games)) return null;
  const pool = [...from];
  const plan = [];
  while (plan.length < games) {
    if (pool.length === 0) pool.push(...from);
    const g = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    plan.push(planned(g, level, rand, plan));
  }
  return { level, plan, from, at: 0, results: [], done: false };
}

function planned(game, level, rand, others) {
  const drawn = level === "random" ? randomLevel(rand, others.map((g) => g.level)) : level;
  return { id: game.id, name: game.name, level: hasLevels(game.id) ? drawn : null };
}

/** The game that could not be loaded is replaced once by one that is not in the series yet, if there is one. */
function swapCurrent(series, rand = Math.random) {
  if (series.swappedAt === series.at) return false;
  const used = new Set(series.plan.map((g) => g.id));
  const free = series.from.filter((g) => !used.has(g.id));
  const from = free.length ? free : series.from.filter((g) => g.id !== series.plan[series.at].id);
  series.plan[series.at] = planned(from[Math.floor(rand() * from.length)], series.level, rand, series.plan.filter((_, i) => i !== series.at));
  series.swappedAt = series.at;
  return true;
}

/** What a score counts for in the standings; `max`: the most that round could pay. */
const countsFor = (score, max) => (OUT_OF_100 ? Math.min(100, Math.round((100 * score) / Math.max(1, max))) : score);

/** `rows`: rankRoom's rows of the game just played; `max`: the most that round could pay. */
function record(series, rows, max) {
  const winner = rows.find((r) => r.outcome === "win")?.uid ?? null;
  const points = Object.fromEntries(rows.map((r) => [r.uid, countsFor(r.score, max)]));
  const times = Object.fromEntries(rows.map((r) => [r.uid, r.elapsedMs ?? 0]));
  series.results.push({ winner, points, times });
  series.done = series.results.length === series.plan.length;
}

const sum = (series, key, uid) => series.results.reduce((n, r) => n + (r[key][uid] ?? 0), 0);
const totalsOf = (series, uid) => ({
  points: sum(series, "points", uid),
  wins: series.results.filter((r) => r.winner === uid).length,
});

/** Above 0 when `a` stands higher than `b`: most points, then most games won, then the least time. */
function compare(series, a, b) {
  const [me, them] = [totalsOf(series, a), totalsOf(series, b)];
  return me.points - them.points || me.wins - them.wins || sum(series, "times", b) - sum(series, "times", a);
}

/** "win" | "loss" | "tie" for `uid` against the best of `others`. */
function outcomeFor(series, uid, ...others) {
  const gap = Math.min(...others.map((o) => compare(series, uid, o)));
  return gap > 0 ? "win" : gap < 0 ? "loss" : "tie";
}

/** What `uid` sees against `others` (uids). `them` is the best of the others; with more than one, `table` has everyone,
 *  best first, and each result says who won it (`show(uid)`: how a player is named to this one). `at` is the game being
 *  played, or the next one while the standings are up. */
function viewFor(series, uid, others, nextInMs = null, show = (id) => ({ id })) {
  const best = [...others].sort((a, b) => compare(series, b, a))[0];
  const group = others.length > 1;
  return {
    level: series.level,
    at: Math.min(series.results.length, series.plan.length - 1),
    done: series.done,
    you: totalsOf(series, uid),
    them: totalsOf(series, best),
    outcome: series.done ? outcomeFor(series, uid, ...others) : null,
    nextInMs,
    ...(group && {
      table: [uid, ...others].sort((a, b) => compare(series, b, a))
        .map((id) => ({ ...show(id), you: id === uid, ...totalsOf(series, id) })),
    }),
    games: series.plan.map((g, i) => {
      const r = series.results[i];
      return {
        ...g,
        result: !r ? null : {
          you: r.points[uid] ?? 0, them: Math.max(...others.map((o) => r.points[o] ?? 0)),
          winner: r.winner === null ? "tie" : r.winner === uid ? "you" : "them",
          ...(group && r.winner !== null && r.winner !== uid && { winnerName: show(r.winner).username }),
        },
      };
    }),
  };
}

module.exports = { LENGTHS, OUT_OF_100, createSeries, swapCurrent, record, totalsOf, outcomeFor, viewFor };
