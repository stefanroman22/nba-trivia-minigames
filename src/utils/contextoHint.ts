// LeContexto's hint (solo daily): when one is ready and which player it shows. Import-free, so
// scripts/test-contexto-hint.mjs can run it with plain Node. What a hint costs is in gameScoring.ts.

/** Guesses before the first hint. */
export const HINT_AFTER = 15;
/** Guesses between one hint and the next. */
export const HINT_EVERY = 5;

/** Own guesses still to make before the next hint (0 = ready). `tried`: every player on the board, guessed or hinted,
 *  in the order they came. Hints don't pile up: each one starts a new wait. */
export function guessesToHint(tried: Iterable<number>, hinted: ReadonlySet<number>): number {
  let since = 0;
  for (const pid of tried) since = hinted.has(pid) ? 0 : since + 1;
  return Math.max(0, (hinted.size ? HINT_EVERY : HINT_AFTER) - since);
}

/**
 * The player a hint shows: about halfway between the best rank so far and the secret, a well-known one (`known`) when
 * there is any, never the secret (#1) and never one on the board. With nobody left in between (the best is #2), the
 * closest player not on the board. Null only when every player is on it.
 */
export function pickHint(
  ranking: ReadonlyArray<readonly [number, number]>,
  tried: ReadonlySet<number>,
  known: ReadonlySet<number>,
): { pid: number; rank: number } | null {
  let best = Infinity;
  for (const [pid, rank] of ranking) if (tried.has(pid)) best = Math.min(best, rank);
  const open = ranking.filter(([pid, rank]) => rank > 1 && !tried.has(pid));
  const closer = open.filter(([, rank]) => rank < best);
  const famous = closer.filter(([pid]) => known.has(pid));
  const pool = famous.length ? famous : closer.length ? closer : open;
  const aim = closer.length ? best / 2 : 0;
  let pick: readonly [number, number] | null = null;
  for (const e of pool) if (!pick || Math.abs(e[1] - aim) < Math.abs(pick[1] - aim)) pick = e;
  return pick && { pid: pick[0], rank: pick[1] };
}

// A hinted player in the saved board (utils/dailyResume.ts keeps strings): "hint:<id>", a guess is "<id>".
const HINT_PREFIX = "hint:";
export const savedEntry = (pid: number, hinted: boolean): string => (hinted ? HINT_PREFIX : "") + pid;
export function readSavedEntry(raw: string): { pid: number; hinted: boolean } {
  const hinted = raw.startsWith(HINT_PREFIX);
  return { pid: Number(hinted ? raw.slice(HINT_PREFIX.length) : raw), hinted };
}
