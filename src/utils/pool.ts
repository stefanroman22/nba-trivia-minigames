import type { Difficulty, FetchResult, GameData, MvpSeason, PlayoffSeries } from "../types/types";
import { awardQuestionId } from "./awardSeasons";
import { POOL_GAMES, dealFrom, fetchGameRows, fetchNames, isConfigured, type SeenPool } from "./gameData";
import { seriesDifficulty } from "./seriesDifficulty";

// Game pools are served as static JSON from the same origin: the build copies
// backend/trivia/data into the deployment, served by the CDN at /data/. The six
// POOL_GAMES (and the "all-players" autocomplete names) are read from the manifest-v3
// data host in VITE_DATA_BASE instead (utils/gameData.ts) whenever it answers; this
// bundled copy is their fallback and stays the only source for every other pool.
const DATA_BASE = "/data";

const warnedFallback = new Set<string>();

const idField = (key: string) => (row: GameData) => String((row as unknown as Record<string, unknown>)[key]);

/**
 * Pool games dealt without repeats (utils/seenCore.ts), by pool key: the MiniGame game id the seen
 * set is kept under and the question id the game logs. The hidden pool games are not listed.
 */
const SEEN_POOLS: Record<string, SeenPool> = {
  playoff: { game: "series-winner", idOf: idField("match_id") },
  "name-logo": { game: "name-logo", idOf: idField("team_id") },
  mvps: { game: "guess-mvps", idOf: (row) => awardQuestionId(row as MvpSeason) },
  "starting-five": { game: "starting-five", idOf: idField("game_id") },
  "fan-favorites": { game: "fan-favorites", idOf: idField("qid") },
  "who-would-win": { game: "who-would-win", idOf: idField("qid") },
};

/** Pool games with difficulties: the level of a row, computed from the row itself (no published field). */
const LEVEL_OF: Record<string, (row: GameData) => Difficulty> = {
  playoff: (row) => seriesDifficulty(row as PlayoffSeries),
};

function seenPool(gameKey: string, difficulty?: Difficulty): SeenPool | undefined {
  const seen = SEEN_POOLS[gameKey];
  const levelOf = LEVEL_OF[gameKey];
  return seen && difficulty && levelOf ? { ...seen, inBand: (row) => levelOf(row) === difficulty } : seen;
}

/**
 * Rows from the v3 data host, or null to use the bundled copy. `rounds` undefined = whole pool.
 * Unset VITE_DATA_BASE is the normal pre-launch state and falls back silently; a configured
 * host that fails (unreachable, schema != 3, missing game/file) warns once per game.
 */
async function v3Rows(gameKey: string, rounds?: number, difficulty?: Difficulty): Promise<GameData[] | null> {
  if (!isConfigured() || (gameKey !== "all-players" && !POOL_GAMES.has(gameKey))) return null;
  try {
    const rows =
      gameKey === "all-players"
        ? ((await fetchNames()) as unknown as GameData[])
        : await fetchGameRows(gameKey, rounds, Math.random, rounds == null ? undefined : seenPool(gameKey, difficulty));
    return rows.length ? rows : null;
  } catch (err) {
    if (!warnedFallback.has(gameKey)) {
      warnedFallback.add(gameKey);
      console.warn(`[gameData] ${gameKey}: data host unavailable, using bundled /data copy`, err);
    }
    return null;
  }
}

// In-memory pool cache keyed by "<gameKey>:<version>" (survives within a session).
const memCache = new Map<string, GameData[]>();
let cachedVersion: string | null = null;
let versionPromise: Promise<string> | null = null;

async function getVersion(): Promise<string> {
  if (cachedVersion) return cachedVersion;
  if (!versionPromise) {
    versionPromise = fetch(`${DATA_BASE}/manifest.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`manifest ${r.status}`);
        return r.json();
      })
      .then((m: { version: string }) => {
        cachedVersion = m.version;
        return m.version;
      })
      .finally(() => {
        versionPromise = null;
      });
  }
  return versionPromise;
}

// Drop any cached pools for this game whose version != the current one, so
// localStorage doesn't grow unbounded as the data is refreshed weekly.
function pruneOldVersions(gameKey: string, keep: string): void {
  const prefix = `pool:${gameKey}:`;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix) && k !== `${prefix}${keep}`) {
      localStorage.removeItem(k);
    }
  }
}

// Return any cached pool for a game (we prune to at most one version). Used as a
// graceful-staleness fallback when the manifest can't be fetched.
function cachedPool(gameKey: string): GameData[] | null {
  const prefix = `pool:${gameKey}:`;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix)) {
      try {
        return JSON.parse(localStorage.getItem(k) as string) as GameData[];
      } catch {
        localStorage.removeItem(k);
      }
    }
  }
  return null;
}

async function loadPool(gameKey: string): Promise<GameData[]> {
  let version: string;
  try {
    version = await getVersion();
  } catch (err) {
    // Manifest unreachable — serve the last cached pool for this game if we have one.
    const stale = cachedPool(gameKey);
    if (stale) return stale;
    throw err;
  }
  const cacheKey = `${gameKey}:${version}`;

  const inMem = memCache.get(cacheKey);
  if (inMem) return inMem;

  const lsKey = `pool:${cacheKey}`;
  const stored = localStorage.getItem(lsKey);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as GameData[];
      memCache.set(cacheKey, parsed);
      return parsed;
    } catch {
      localStorage.removeItem(lsKey); // drop a corrupt entry and fall through to a refetch
    }
  }

  const res = await fetch(`${DATA_BASE}/${gameKey}.json`);
  if (!res.ok) throw new Error(`pool ${gameKey} ${res.status}`);
  // Static files are a raw array; the Django /trivia/pool/ endpoint wraps it as { pool }.
  const body = (await res.json()) as GameData[] | { pool?: GameData[] };
  const pool = Array.isArray(body) ? body : body.pool ?? [];
  memCache.set(cacheKey, pool);
  try {
    localStorage.setItem(lsKey, JSON.stringify(pool));
    pruneOldVersions(gameKey, version);
  } catch {
    // localStorage quota exceeded / unavailable — the in-memory cache still serves this session.
  }
  return pool;
}

// Fisher–Yates shuffle (in place).
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Pick `n` distinct random items from `pool` (whole shuffled pool if it has <= n). */
export function sampleN<T>(pool: T[], n: number): T[] {
  if (pool.length <= n) return shuffle([...pool]);
  const chosen = new Set<number>();
  while (chosen.size < n) chosen.add(Math.floor(Math.random() * pool.length));
  return [...chosen].map((i) => pool[i]);
}

/**
 * Fetch a game's whole pool once (cached in memory + localStorage, keyed by the
 * data version from the static /data/manifest.json) and sample `rounds` items locally
 * (SEEN_POOLS games: unseen ones first, no repeats until the pool is exhausted).
 * The pool is served from the CDN, so each play needs no network round-trip.
 * `difficulty` deals from that level only, for a game in LEVEL_OF.
 */
export async function fetchGamePool(
  gameKey: string,
  rounds: number,
  difficulty?: Difficulty,
): Promise<FetchResult> {
  const v3 = await v3Rows(gameKey, rounds, difficulty);
  if (v3) return { success: true, data: v3 };
  try {
    const pool = await loadPool(gameKey);
    if (!pool.length) {
      return {
        success: false,
        error: { title: "No data available", message: "Please try again later." },
      };
    }
    const seen = seenPool(gameKey, difficulty);
    return { success: true, data: seen ? dealFrom(seen, pool, rounds) : sampleN(pool, rounds) };
  } catch {
    return {
      success: false,
      error: {
        title: "Unable to connect to the server",
        message: "Please check your internet connection or try again later.",
      },
    };
  }
}

/**
 * Fetch a game's FULL pool, unshuffled (same cache path as fetchGamePool).
 * Used by games that pick/deal locally from a whole dataset (e.g. the
 * "players-index" curated pool for Career Path / Who Are Ya / Contexto…).
 */
export async function fetchWholePool(gameKey: string): Promise<FetchResult> {
  const v3 = await v3Rows(gameKey);
  if (v3) return { success: true, data: v3 };
  try {
    const pool = await loadPool(gameKey);
    if (!pool.length) {
      return {
        success: false,
        error: { title: "No data available", message: "Please try again later." },
      };
    }
    return { success: true, data: pool };
  } catch {
    return {
      success: false,
      error: {
        title: "Unable to connect to the server",
        message: "Please check your internet connection or try again later.",
      },
    };
  }
}
