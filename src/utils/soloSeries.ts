import type { Difficulty } from "../types/types";
import type { SeriesLevel } from "./seriesView";

/** A series played alone: 3, 5 or 10 games in a row, each worth up to 100 points like in an online series
 *  (multiplayer_server/src/series.js). `G` is the catalogue's Game. */
export interface SoloSeriesGame<G> { game: G; level?: Difficulty }
export interface SoloSeries<G> {
  level: SeriesLevel;
  plan: SoloSeriesGame<G>[];
  /** Points out of 100 per finished game, in order. */
  results: number[];
  /** The place in the plan whose game could not be loaded and was replaced, once. */
  swappedAt?: number;
}

interface Planned { id: string; difficulties?: unknown }
/** Draws a level, given those the series has already. */
type DrawLevel = (used: Difficulty[]) => Difficulty;

const draw = <T>(from: readonly T[], rand: () => number): T => from[Math.floor(rand() * from.length)];

const planned = <G extends Planned>(game: G, level: SeriesLevel, drawLevel: DrawLevel, others: SoloSeriesGame<G>[]): SoloSeriesGame<G> =>
  ({ game, level: game.difficulties ? (level === "random" ? drawLevel(others.flatMap((p) => p.level ?? [])) : level) : undefined });

/** Every game once before any comes back, and never the same one twice in a row. */
export function planSeries<G extends Planned>(pool: readonly G[], games: number, level: SeriesLevel, drawLevel: DrawLevel, rand = Math.random): SoloSeries<G> {
  const plan: SoloSeriesGame<G>[] = [];
  let left: G[] = [];
  while (plan.length < games) {
    if (!left.length) left = [...pool];
    const last = plan[plan.length - 1]?.game.id;
    const game = draw(left.filter((g) => g.id !== last), rand);
    left = left.filter((g) => g !== game);
    plan.push(planned(game, level, drawLevel, plan));
  }
  return { level, plan, results: [] };
}

/** The series with its next game replaced by one it does not have yet; null when that place was replaced before. */
export function swapNext<G extends Planned>(s: SoloSeries<G>, pool: readonly G[], drawLevel: DrawLevel, rand = Math.random): SoloSeries<G> | null {
  const at = s.results.length;
  const free = pool.filter((g) => !s.plan.some((p) => p.game.id === g.id));
  const from = free.length ? free : pool.filter((g) => g.id !== s.plan[at].game.id);
  if (s.swappedAt === at || !from.length) return null;
  return { ...s, swappedAt: at, plan: s.plan.map((p, i) => (i === at ? planned(draw(from, rand), s.level, drawLevel, s.plan.filter((_, k) => k !== at)) : p)) };
}

/** `max`: the most that game could pay. */
export const recordGame = <G>(s: SoloSeries<G>, score: number, max: number): SoloSeries<G> =>
  ({ ...s, results: [...s.results, Math.min(100, Math.round((100 * score) / Math.max(1, max)))] });

export const seriesDone = <G>(s: SoloSeries<G>): boolean => s.results.length >= s.plan.length;
export const seriesTotal = <G>(s: SoloSeries<G>): number => s.results.reduce((n, r) => n + r, 0);

const BEST_KEY = "sq:series-best";
/** Keeps the best total on this device, per length and level. Returns the best before this series, or null. */
export function keepBest<G>(s: SoloSeries<G>, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): number | null {
  const key = `${s.plan.length}:${s.level}`;
  try {
    const all = JSON.parse(storage.getItem(BEST_KEY) ?? "{}") as Record<string, unknown>;
    const before = typeof all[key] === "number" ? all[key] : null;
    if (before === null || seriesTotal(s) > before) storage.setItem(BEST_KEY, JSON.stringify({ ...all, [key]: seriesTotal(s) }));
    return before;
  } catch {
    return null; // storage blocked: no best to show
  }
}
