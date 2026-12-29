import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../store";
import { apiFetch } from "../utils/Api";
import { BACKEND_URL } from "../configurations/backend";
import type { LeaderRow, SelfRow } from "../constants/leaderboard";

export type LeaderboardScope = "global" | "weekly" | "friends";

/** How long cached leaderboard data stays fresh before it auto-refreshes. */
export const LEADERBOARD_TTL_MS = 5 * 60 * 1000;
/** How often we tick to update the "refreshed x ago" label / check staleness. */
const TICK_MS = 30 * 1000;

interface LeaderboardData {
  loading: boolean;
  /** A refresh is running while we already have data on screen. */
  refreshing: boolean;
  /** True when the last fetch errored (leaders reflects the last good data, if any). */
  error: boolean;
  leaders: LeaderRow[];
  self: SelfRow | null;
  /** Epoch ms of the last completed load, or null before the first load. */
  lastUpdated: number | null;
  /** Current epoch ms, re-rendered on each tick so relative times stay live. */
  now: number;
  refresh: () => void;
}

interface CacheEntry {
  leaders: LeaderRow[];
  error: boolean;
  userRank: number | null;
  numberUsers: number | null;
  /** The player's own points this week (weekly scope only; null for the other scopes). */
  userPoints: number | null;
  /** Which signed-in user this data's rank belongs to (null = signed out). */
  userKey: string | null;
  fetchedAt: number;
}

// Module-level cache shared across every useLeaderboard() consumer, so a board
// is fetched once and reused until it goes stale — no loader flash on a later
// visit to the page and no duplicate network calls. Kept
// per-scope so switching the Global/Friends toggle never shows stale rows
// from the other scope while its own fetch is in flight.
const caches: Record<LeaderboardScope, CacheEntry | null> = { global: null, weekly: null, friends: null };
const fetching: Record<LeaderboardScope, boolean> = { global: false, weekly: false, friends: false };
// The identity most recently asked for, per scope: a request that lands while another fetch of that
// scope is in flight (a login during the guest fetch) is fetched right after it instead of being dropped.
const latestKey: Record<LeaderboardScope, string | null> = { global: null, weekly: null, friends: null };
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());

/** A fetch failed: the rows this player already has stay (with their age), only the error is noted. */
function noteFailure(userKey: string | null, scope: LeaderboardScope) {
  const last = caches[scope];
  caches[scope] = last && last.userKey === userKey && last.leaders.length > 0
    ? { ...last, error: true }
    : { leaders: [], error: true, userRank: null, numberUsers: null, userPoints: null, userKey, fetchedAt: Date.now() };
}

async function fetchBoard(userKey: string | null, scope: LeaderboardScope): Promise<void> {
  latestKey[scope] = userKey;
  if (fetching[scope]) return;
  fetching[scope] = true;
  notify();
  try {
    const qs = scope === "global" ? "" : `?scope=${scope}`;
    const response = await apiFetch(`${BACKEND_URL}/get-users/${qs}`);
    const data = await response.json();
    const live = Array.isArray(data?.top_100_users) ? data.top_100_users : [];

    // A throttled (429) or failed (503) answer is JSON without `error`: it is not an empty board.
    if (!response.ok || data?.error) {
      noteFailure(userKey, scope);
    } else {
      caches[scope] = {
        leaders: live.map((u: { username: string; id?: string; points: number; rank?: string; photo_version?: number }, i: number) => ({
          rank: i + 1,
          name: u.username,
          id: u.id ?? null,
          points: u.points,
          rankName: u.rank,
          photoVersion: u.photo_version ?? 0,
        })),
        error: false,
        userRank: typeof data?.user_rank === "number" ? data.user_rank : null,
        numberUsers: typeof data?.number_users === "number" ? data.number_users : null,
        userPoints: typeof data?.user_points === "number" ? data.user_points : null,
        userKey,
        fetchedAt: Date.now(),
      };
    }
  } catch (err) {
    console.error("Failed to load leaderboard:", err);
    noteFailure(userKey, scope);
  } finally {
    fetching[scope] = false;
    if (latestKey[scope] !== userKey) fetchBoard(latestKey[scope], scope);
    else notify();
  }
}

/**
 * Loads a leaderboard scope from /get-users/ (global, or friends when
 * `scope: "friends"`). Results are cached client-side per scope and
 * auto-refresh every 5 minutes. `enabled: false`: nothing is fetched yet (a board far below the screen).
 */
export function useLeaderboard(scope: LeaderboardScope = "global", enabled = true): LeaderboardData {
  const { user } = useSelector((state: RootState) => state.user);
  const userKey = user?.id ?? user?.username ?? null;

  const [, forceRender] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Re-render this consumer whenever the shared cache changes.
  useEffect(() => {
    const cb = () => forceRender((n) => n + 1);
    subscribers.add(cb);
    return () => { subscribers.delete(cb); };
  }, []);

  // Initial load (or refetch when the signed-in user/scope changes or data is stale).
  useEffect(() => {
    if (!enabled) return;
    const cache = caches[scope];
    const stale = !cache || cache.userKey !== userKey || Date.now() - cache.fetchedAt >= LEADERBOARD_TTL_MS;
    if (stale) fetchBoard(userKey, scope);
  }, [userKey, scope, enabled]);

  // Tick: keep relative-time labels live and auto-refresh once data is stale. A hidden tab does not
  // fetch (a page left open would call the API every 30 s for nobody); it catches up when shown.
  useEffect(() => {
    if (!enabled) return;
    const refreshIfStale = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      const cache = caches[scope];
      if (!cache || Date.now() - cache.fetchedAt >= LEADERBOARD_TTL_MS) fetchBoard(userKey, scope);
    };
    const id = setInterval(refreshIfStale, TICK_MS);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, [userKey, scope, enabled]);

  const refresh = useCallback(() => { fetchBoard(userKey, scope); }, [userKey, scope]);

  // Data fetched for another identity (the guest board right after a login) is never shown.
  const cache = caches[scope]?.userKey === userKey ? caches[scope] : null;
  const self: SelfRow | null = user
    ? {
        rank: cache?.userRank ?? 0,
        name: user.username,
        id: user.id ?? null,
        // The weekly board ranks this week's points, so the self row shows those, not the all-time total.
        points: scope === "weekly" ? (cache?.userPoints ?? 0) : user.points,
        total: cache?.numberUsers ?? 0,
      }
    : null;

  return {
    loading: !cache,
    refreshing: fetching[scope] && !!cache,
    error: cache?.error ?? false,
    leaders: cache?.leaders ?? [],
    self,
    lastUpdated: cache?.fetchedAt ?? null,
    now,
    refresh,
  };
}
