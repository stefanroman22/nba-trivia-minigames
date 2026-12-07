// Daily-lock countdowns: the home card's "Next Wordle in 5h 12m" and the game page's idle line, one
// format for both. Kept import-free so the node:test script can load it with --experimental-strip-types.

/** "5h 12m" / "12m" / "5h" until `nextResetAt` (total minutes rounded up, so the last minute reads
 *  "1m"), or `null` once the reset has passed or the date is invalid. */
export function dailyCountdownDuration(nextResetAt: string, now: number = Date.now()): string | null {
  const ms = new Date(nextResetAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** Longest delay setTimeout honours (about 24.8 days); anything longer fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
/** Retry interval once the reset is due but the server still says locked (a device clock ahead of it). */
export const DAILY_RECHECK_RETRY_MS = 30_000;

/** How long a locked daily game waits before asking the server again whether it has reset: one second
 *  past `nextResetAt`, or DAILY_RECHECK_RETRY_MS when that moment is already past or the date is invalid. */
export function dailyRecheckDelay(nextResetAt: string, now: number = Date.now()): number {
  const ms = new Date(nextResetAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return DAILY_RECHECK_RETRY_MS;
  return Math.min(ms + 1000, MAX_TIMEOUT_MS);
}

/** "Next <name> in 5h 12m" / "… in 12m" / "… in 5h" until `nextResetAt`, or `null` once the reset
 *  has passed or the date is invalid. */
export function dailyCountdownText(name: string, nextResetAt: string, now: number = Date.now()): string | null {
  const duration = dailyCountdownDuration(nextResetAt, now);
  return duration === null ? null : `Next ${name} in ${duration}`;
}
