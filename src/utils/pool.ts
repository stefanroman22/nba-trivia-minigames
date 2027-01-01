import type { Difficulty, FetchResult, GameData, MvpSeason, PlayoffSeries } from "../types/types";
import { awardQuestionId } from "./awardSeasons";
import { POOL_GAMES, dealFrom, fetchGameRows, fetchNames, isConfigured, randomizeSides, type SeenPool } from "./gameData";
import { markSeen } from "./seenCore";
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

function seenPool(gameKey: string, difficulty?: Difficulty, peek?: boolean): SeenPool | undefined {
  const pool = SEEN_POOLS[gameKey];
  const seen = pool && peek ? { ...pool, peek } : pool;
  const levelOf = LEVEL_OF[gameKey];
  return seen && difficulty && levelOf ? { ...seen, inBand: (row) => levelOf(row) === difficulty } : seen;
}

/**
 * Rows from the v3 data host, or null to use the bundled copy. `rounds` undefined = whole pool.
 * Unset VITE_DATA_BASE is the normal pre-launch state and falls back silently; a configured
 * host that fails (unreachable, schema != 3, missing game/file) warns once per game.
 */
async function v3Rows(gameKey: string, rounds?: number, difficulty?: Difficulty, peek?: boolean): Promise<GameData[] | null> {
  if (!isConfigured() || (gameKey !== "all-players" && !POOL_GAMES.has(gameKey))) return null;
  try {
    const rows =
      gameKey === "all-players"
        ? ((await fetchNames()) as unknown as GameData[])
        : await fetchGameRows(gameKey, rounds, Math.random, rounds == null ? undefined : seenPool(gameKey, difficulty, peek));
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

// Persistent pool cache in IndexedDB: one database, one object store, key "<gameKey>:<version>",
// value the parsed pool array. IndexedDB has no ~5 MB localStorage quota, so the 4.1 MB
// players-index fits on Safari too. Every call resolves (null / false / no-op) when IndexedDB is
// missing (SSR), blocked (private mode, disabled site data) or fails; it never throws or rejects.
const IDB_NAME = "nba-pool-cache";
const IDB_STORE = "pools";
// A stalled open (seen on some Safari versions) must not hold the game back: after this the pool
// comes from the network and the in-memory cache serves the session.
const IDB_OPEN_TIMEOUT_MS = 1500;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openPoolDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const settle = (db: IDBDatabase | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => settle(null), IDB_OPEN_TIMEOUT_MS);
      try {
        if (typeof indexedDB === "undefined") return settle(null);
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (settled) {
            db.close(); // opened after the timeout: this session already went on without it
            return;
          }
          // Another tab upgrading the database: let it, and reopen on the next call.
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          settle(db);
        };
        req.onerror = () => settle(null);
        req.onblocked = () => settle(null);
      } catch {
        settle(null);
      }
    });
  }
  return dbPromise;
}

/** One request in its own transaction; resolves its result once the transaction completes, else null. */
async function idbRequest<T>(
  mode: IDBTransactionMode,
  make: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openPoolDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, mode);
      const req = make(tx.objectStore(IDB_STORE));
      let result: T | null = null;
      req.onsuccess = () => {
        result = req.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<GameData[] | null> {
  const value = await idbRequest<unknown>("readonly", (s) => s.get(key));
  return Array.isArray(value) ? (value as GameData[]) : null;
}

/** True once the value is durably written. */
async function idbPut(key: string, value: GameData[]): Promise<boolean> {
  return (await idbRequest("readwrite", (s) => s.put(value, key))) !== null;
}

async function idbKeysWithPrefix(prefix: string): Promise<string[]> {
  const keys = await idbRequest("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`)));
  return (keys ?? []).filter((k): k is string => typeof k === "string");
}

async function idbDelete(key: string): Promise<void> {
  await idbRequest("readwrite", (s) => s.delete(key));
}

// Pools used to be cached in localStorage under "pool:<gameKey>:<version>". After the first
// successful IndexedDB write, drop those copies once so existing users get their quota back.
let legacyCleared = false;
function clearLegacyLocalStorage(): void {
  if (legacyCleared) return;
  legacyCleared = true;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith("pool:")) localStorage.removeItem(k);
    }
  } catch {
    // localStorage unavailable: nothing to clean up
  }
}

// Drop any cached pools for this game whose version != the current one, so
// IndexedDB doesn't grow unbounded as the data is refreshed weekly.
async function pruneOldVersions(gameKey: string, keep: string): Promise<void> {
  const keys = await idbKeysWithPrefix(`${gameKey}:`);
  await Promise.all(keys.filter((k) => k !== `${gameKey}:${keep}`).map(idbDelete));
}

// Return any cached pool for a game (we prune to at most one version). Used as a
// graceful-staleness fallback when the manifest can't be fetched.
async function cachedPool(gameKey: string): Promise<GameData[] | null> {
  const [key] = await idbKeysWithPrefix(`${gameKey}:`);
  return key ? idbGet(key) : null;
}

// Write the fetched pool to IndexedDB, then clean up legacy and outdated copies. Never rejects.
async function persistPool(gameKey: string, version: string, pool: GameData[]): Promise<void> {
  if (!(await idbPut(`${gameKey}:${version}`, pool))) return;
  clearLegacyLocalStorage();
  await pruneOldVersions(gameKey, version);
}

async function loadPool(gameKey: string): Promise<GameData[]> {
  let version: string;
  try {
    version = await getVersion();
  } catch (err) {
    // Manifest unreachable — serve the last cached pool for this game if we have one.
    const stale = await cachedPool(gameKey);
    if (stale) return stale;
    throw err;
  }
  const cacheKey = `${gameKey}:${version}`;

  const inMem = memCache.get(cacheKey);
  if (inMem) return inMem;

  const stored = await idbGet(cacheKey);
  if (stored) {
    memCache.set(cacheKey, stored);
    return stored;
  }

  const res = await fetch(`${DATA_BASE}/${gameKey}.json`);
  if (!res.ok) throw new Error(`pool ${gameKey} ${res.status}`);
  // Static files are a raw array; the Django /trivia/pool/ endpoint wraps it as { pool }.
  const body = (await res.json()) as GameData[] | { pool?: GameData[] };
  const pool = Array.isArray(body) ? body : body.pool ?? [];
  memCache.set(cacheKey, pool);
  // Not awaited: the in-memory cache serves this session whether or not the write lands.
  void persistPool(gameKey, version, pool);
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
 * Fetch a game's whole pool once (cached in memory + IndexedDB, keyed by the
 * data version from the static /data/manifest.json) and sample `rounds` items locally
 * (SEEN_POOLS games: unseen ones first, no repeats until the pool is exhausted).
 * The pool is served from the CDN, so each play needs no network round-trip.
 * `difficulty` deals from that level only, for a game in LEVEL_OF. `peek` leaves the deal unmarked (seenCore.ts).
 */
export async function fetchGamePool(
  gameKey: string,
  rounds: number,
  difficulty?: Difficulty,
  peek?: boolean,
): Promise<FetchResult> {
  const v3 = await v3Rows(gameKey, rounds, difficulty, peek);
  if (v3) return { success: true, data: v3 };
  try {
    const pool = await loadPool(gameKey);
    if (!pool.length) {
      return {
        success: false,
        error: { title: "No data available", message: "Please try again later." },
      };
    }
    const seen = seenPool(gameKey, difficulty, peek);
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

const ROUND_GONE: FetchResult = {
  success: false,
  gone: true,
  error: { title: "This round is gone", message: "Your friend's round can't be opened any more. Press Play for a new one." },
};

/**
 * A friend's shared round: exactly the rows named by `ids`, in that order, sides re-randomized. They count as shown,
 * so a later game for points does not deal them again. Fails when a row no longer exists or, for a game with levels,
 * when the rows are not all of one level (a dealt round always is: the link was edited).
 */
export async function fetchSharedRound(gameKey: string, ids: string[]): Promise<FetchResult> {
  const all = await fetchWholePool(gameKey);
  const seen = SEEN_POOLS[gameKey];
  if (!all.success || !all.data || !seen) return all;
  const byId = new Map(all.data.map((row) => [seen.idOf(row), row]));
  const rows = ids.flatMap((id) => byId.get(id) ?? []);
  const levels = new Set(rows.map((row) => LEVEL_OF[gameKey]?.(row)));
  if (!rows.length || rows.length !== ids.length || levels.size !== 1) return ROUND_GONE;
  markSeen(seen.game, ids);
  return { success: true, data: rows.map((row) => randomizeSides(row)), difficulty: [...levels][0] };
}
