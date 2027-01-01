import type { ContextoQuestion, FetchResult, GameData } from "../types/types";
import { apiFetch } from "./Api";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { fetchQuestion } from "./questions";
import { startDailyQuestion } from "./dailyFlow";
import { dailyCountdownDuration } from "./dailyCountdown";
import { showConfirm } from "./Alerts";
import { resumeDailyQuestion, type DailyBoard } from "./dailyResume";

/** The solo games played once per Europe/Paris day, gated server-side (backend/trivia/wordle_daily.py).
 *  Online rounds of these games have no lock. */
export const DAILY_LOCK_GAMES = ["wordle", "contexto"] as const;
export type DailyLockGame = (typeof DAILY_LOCK_GAMES)[number];
export const isDailyLockGame = (id: string | undefined): id is DailyLockGame =>
  (DAILY_LOCK_GAMES as readonly string[]).includes(id ?? "");

/** Per-game copy: the short name on the home-card countdown, what resets at Paris midnight, the full
 *  name, and the name after "Today's" in the home page's streak line. */
export const DAILY_COPY: Record<DailyLockGame, { short: string; puzzle: string; full: string; todays: string }> = {
  wordle: { short: "Wordle", puzzle: "word", full: "NBA Wordle", todays: "Wordle" },
  contexto: { short: "Contexto", puzzle: "secret player", full: "LeContexto", todays: "LeContexto" },
};

/** The line over the game cards (home and All games). */
export const DAILY_NOTE = `${DAILY_COPY.wordle.full} and ${DAILY_COPY.contexto.full} have a new puzzle every day.`;

// A stable per-browser id, independent of the login token: it lives under its
// own localStorage key so logging out (which only clears the auth tokens)
// never resets it — that's what stops "log out, replay from the same
// browser" from bypassing the once-per-day limit. One id for every daily game;
// the key keeps its original Wordle name so existing browsers keep their id.
const DEVICE_ID_KEY = "nba-mg:wordle-device-id";

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // Fallback for non-secure contexts / older browsers without crypto.randomUUID.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function getDailyDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    // localStorage unavailable (private mode / quota) — a fresh id every call
    // means no persistent gate for this visitor, which just falls back to
    // "unlimited" for them rather than breaking the game.
    return randomId();
  }
}

export interface DailyStatus {
  locked: boolean;
  nextResetAt: string;
  /** The Paris day ("YYYY-MM-DD") the answer is about. */
  day?: string;
}

export async function fetchDailyStatus(game: DailyLockGame): Promise<DailyStatus | null> {
  try {
    const deviceId = getDailyDeviceId();
    const res = await apiFetch(
      `${BACKEND_ORIGIN}/trivia/${game}/daily-status/?device_id=${encodeURIComponent(deviceId)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    return { locked: !!data.locked, nextResetAt: data.next_reset_at, day: typeof data.day === "string" ? data.day : undefined };
  } catch {
    return null;
  }
}

const CONNECTION_ERROR: FetchResult = {
  success: false,
  error: {
    title: "Unable to connect to the server",
    message: "Please check your internet connection or try again later.",
  },
};

const lockedError = (game: DailyLockGame): FetchResult => {
  const copy = DAILY_COPY[game];
  return {
    success: false,
    locked: true,
    error: {
      title: "Already played today",
      message: `Come back after today's ${copy.puzzle} resets for another round of ${copy.full}.`,
    },
  };
};

const startError = (game: DailyLockGame): FetchResult => ({
  success: false,
  error: { title: `Unable to start ${DAILY_COPY[game].short}`, message: "Please try again later." },
});

/** The `day` a daily-play answer names, kept as the server wrote it (never computed here). */
export function claimedDay(data: Record<string, unknown>): { day?: string } {
  return typeof data.day === "string" && data.day ? { day: data.day } : {};
}

/** Claims today's play of `game` (the server records it): its JSON on success, else the error to show. */
async function startDailyPlay(game: DailyLockGame): Promise<{ data: Record<string, unknown> } | { failed: FetchResult; locked?: true }> {
  try {
    const deviceId = getDailyDeviceId();
    const res = await apiFetch(`${BACKEND_ORIGIN}/trivia/${game}/daily-play/`, {
      method: "POST",
      body: JSON.stringify({ device_id: deviceId }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 423 || data.locked) return { failed: lockedError(game), locked: true };
    if (!res.ok) return { failed: startError(game) };
    return { data };
  } catch {
    return { failed: CONNECTION_ERROR };
  }
}

export async function playWordleDaily(): Promise<FetchResult> {
  const play = await startDailyPlay("wordle");
  if ("failed" in play) return play.failed;
  if (!Array.isArray(play.data.series)) {
    return { success: false, error: { title: "Unable to start Wordle", message: "Please try again later." } };
  }
  return { success: true, data: play.data.series, ...claimedDay(play.data) };
}

/** What the server tells about Wordle's word: `clue` (the player's main team and years) after three misses,
 *  `name` (the full name) and `person_id` once the game is over. The server decides which from the guesses. */
export type WordleClue = { clue?: string; name?: string; person_id?: number };

/** Asks for the clue of `word` after `guesses`, solo and online; null when the request fails. */
export async function fetchWordleClue(word: string, guesses: string[]): Promise<WordleClue | null> {
  try {
    const res = await apiFetch(`${BACKEND_ORIGIN}/trivia/wordle/clue/`, {
      method: "POST",
      body: JSON.stringify({ word, guesses }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Today's LeContexto: the gate's status names the Paris day, that day's question is loaded from the
 *  published index (not the browser's own date, so it flips with the lock), and only once it has loaded
 *  is the play recorded — a failed load never uses up the day (utils/dailyFlow.ts). */
export async function playContextoDaily(): Promise<FetchResult> {
  // What to show for an "error" (no status: the server is unreachable; else the record's own failure)
  // and for "unavailable" (the question load's failure; nothing was recorded, so Play can be retried).
  let failure: FetchResult = CONNECTION_ERROR;
  let loadFailure: FetchResult = startError("contexto");
  const start = await startDailyQuestion<GameData>({
    status: async () => {
      const s = await fetchDailyStatus("contexto");
      return s && { locked: s.locked, day: s.day };
    },
    load: async (day) => {
      const res = await fetchQuestion("contexto", day);
      if (res.success && res.data?.length) return res.data[0];
      loadFailure = res.success ? startError("contexto") : res;
      return null;
    },
    record: async () => {
      const play = await startDailyPlay("contexto");
      if ("failed" in play) {
        failure = play.failed;
        return play.locked ? { kind: "locked" } : { kind: "error" };
      }
      if (typeof play.data.day === "string") return { kind: "ok", day: play.data.day };
      failure = startError("contexto");
      return { kind: "error" };
    },
  });
  switch (start.kind) {
    case "ok": return { success: true, data: [start.question], day: start.day };
    case "locked": return lockedError("contexto");
    case "unavailable": return loadFailure;
    default: return failure;
  }
}

/** The id a saved board is checked against: Wordle's word (upper-cased), Contexto's `String(secret.person_id)`.
 *  `data0` is the first element of the game's data (the word, or the ContextoQuestion). */
export function dailyQid(game: DailyLockGame, data0: unknown): string {
  return game === "wordle" ? String(data0 ?? "").toUpperCase() : String((data0 as ContextoQuestion | undefined)?.secret?.person_id ?? "");
}

/** Resumes the saved unfinished board of today's run, WITHOUT claiming a play (the server already recorded
 *  it when the run started, so `startDailyPlay` is never called here). Wordle: the saved qid is the word
 *  (daily-status never returns it), no network call. Contexto: the day's question is reloaded
 *  (utils/dailyResume.ts resumeDailyQuestion): a failed load shows its error and KEEPS the board, so the
 *  next Play resumes it; only a loaded question that is not the board's drops it (the day reads as played). */
export async function resumeDailyPlay(board: DailyBoard): Promise<FetchResult> {
  if (board.game === "wordle") return { success: true, data: [board.qid], day: board.day };
  let loadFailure: FetchResult = startError("contexto");
  const resumed = await resumeDailyQuestion<GameData>(board, {
    load: async (day) => {
      const res = await fetchQuestion("contexto", day);
      if (res.success && res.data?.length) return res.data[0];
      loadFailure = res.success ? startError("contexto") : res;
      return null;
    },
    qidOf: (question) => dailyQid("contexto", question),
  });
  switch (resumed.kind) {
    case "ok": return { success: true, data: [resumed.question], day: board.day };
    case "mismatch": return lockedError("contexto");
    default: return loadFailure;
  }
}

/** "5h 12m" / "45m" until `nextResetAt`, the home card's format (dailyCountdown.ts) — a plain
 * duration, so it's the same figure for every viewer regardless of their own timezone. Once the
 * moment has passed (the page re-checks the lock then), "a moment". */
export function formatDailyCountdown(nextResetAt: string): string {
  return dailyCountdownDuration(nextResetAt) ?? "a moment";
}

// ---- Leaving a daily run ----
// A daily play is recorded when it starts; the board is saved after each guess (utils/dailyResume.ts) and
// can be finished today. The game page marks the run here: Close game asks first, and the browser warns before
// a reload (beforeunload, on the page). Any other way out just goes.
let dailyRunInProgress: DailyLockGame | null = null;

/** The game page reports whether a daily run is in progress (null when none is). */
export function setDailyRunInProgress(game: DailyLockGame | null): void {
  dailyRunInProgress = game;
}

/** Asks before leaving a daily run in progress; true when there is none or the player confirms. */
export function confirmLeaveDailyRun(): Promise<boolean> {
  const game = dailyRunInProgress;
  if (!game) return Promise.resolve(true);
  const copy = DAILY_COPY[game];
  return showConfirm(
    `You get one ${copy.full} a day. Your board is saved: you can finish today's ${copy.puzzle} later today.`,
    `Leave today's ${copy.short}?`,
    "Close game",
    "Keep playing",
    game !== "wordle",
  );
}
