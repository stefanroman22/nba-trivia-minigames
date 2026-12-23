// A guest's daily streak, kept in this browser (localStorage). Same rule as the account streak: one
// scoring daily play per Paris day counts, a missed day resets it, no freezes. Pure helpers plus
// try/catch storage wrappers (a blocked storage just means no counter), so scripts/test-guest-streak.mjs
// can unit-test it with plain Node. Used by MiniGame (record) and hooks/useDailyStreak (read).
import { parisDateKey } from "./dailyGame";

const KEY = "sq:daily-streak";

export type GuestStreak = { day: string; count: number };

/** The Paris day before `key` (`YYYY-MM-DD`): UTC date arithmetic on the key, so DST never shifts it. */
export const previousParisDay = (key: string): string => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

/** The streak after a play on `day` scoring `score`: no score, a repeat day or a later day already stored
 *  leaves it (the day never moves backwards), the day after the stored one adds a day, anything else
 *  (first play, a gap) starts again at 1. */
export const nextGuestStreak = (stored: GuestStreak | null, day: string, score: number): GuestStreak | null => {
  if (!(score > 0)) return stored;
  if (stored && stored.day >= day) return stored;
  if (stored && stored.day === previousParisDay(day)) return { day, count: stored.count + 1 };
  return { day, count: 1 };
};

const parse = (raw: string | null): GuestStreak | null => {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<GuestStreak> | null;
    if (!value || typeof value.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.day)) return null;
    const count = Math.floor(Number(value.count));
    return Number.isFinite(count) && count > 0 ? { day: value.day, count } : null;
  } catch {
    return null;
  }
};

const readStored = (): GuestStreak | null => {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return null; // storage blocked (private mode, previews): just no counter
  }
};

/** The stored count while its day is today or yesterday (it can still be extended), else 0. Never throws. */
export const readGuestStreak = (now: Date): number => {
  const stored = readStored();
  if (!stored) return 0;
  const today = parisDateKey(now);
  return stored.day === today || stored.day === previousParisDay(today) ? stored.count : 0;
};

const listeners = new Set<() => void>();

/** Calls `listener` after every recorded play (this tab), so a counter on screen re-reads. Returns the unsubscribe. */
export const subscribeGuestStreak = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Record a play on Paris `day` with `score`. Never throws. */
export const recordGuestStreak = (day: string, score: number): void => {
  try {
    const next = nextGuestStreak(readStored(), day, score);
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: the counter simply doesn't show
  }
  listeners.forEach((listener) => listener());
};
