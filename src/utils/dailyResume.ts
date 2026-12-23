// The board of a running solo daily game (Wordle, Contexto), kept in localStorage so a reload, a lost
// connection or a closed tab can pick the same game up again. The play is recorded on the server at Play,
// so without this a reload shows "already played" with nothing to resume.
//
// Tied to the `day` the SERVER named (daily-play / daily-status), never a day computed here: a record from
// another day is dropped on load. A finished game (won, out of guesses, gave up) calls clearDailyBoard, so
// it is never resumable. Every storage access is in try/catch (private mode, quota): without storage the
// game plays as before. Import-free, so scripts/check-daily-resume.mjs can run it with plain Node.

export type DailyBoardGame = "wordle" | "contexto";

export type DailyBoard = {
  game: DailyBoardGame;
  /** The server's Paris day ("YYYY-MM-DD"). */
  day: string;
  /** Wordle: the day's word (the first daily-play returned it, daily-status never does). Contexto: String(secret.person_id). */
  qid: string;
  /** Wordle: the guessed words. Contexto: the guessed player ids as strings. In guess order. */
  guesses: string[];
};

/** The slice of Storage this file uses (lets a test inject a fake or a throwing one). */
export type DailyBoardStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyOf = (game: DailyBoardGame): string => `nba-mg:daily-board:${game}`;

/** The browser's storage, or null when it is missing or its accessor throws. */
function defaultStore(): DailyBoardStore | null {
  try {
    return (globalThis as { localStorage?: DailyBoardStore }).localStorage ?? null;
  } catch {
    return null;
  }
}

function isBoard(value: unknown, game: DailyBoardGame): value is DailyBoard {
  if (!value || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return (
    b.game === game &&
    typeof b.day === "string" && b.day !== "" &&
    typeof b.qid === "string" && b.qid !== "" &&
    Array.isArray(b.guesses) && b.guesses.every((g) => typeof g === "string")
  );
}

function remove(game: DailyBoardGame, store: DailyBoardStore | null): void {
  try {
    store?.removeItem(keyOf(game));
  } catch {
    /* storage unavailable: nothing to clear */
  }
}

/** Reads the raw record of `game` (null on a missing, unreadable or malformed record; a malformed one is removed). */
function read(game: DailyBoardGame, store: DailyBoardStore | null): DailyBoard | null {
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(keyOf(game));
  } catch {
    return null;
  }
  if (raw == null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isBoard(parsed, game)) return parsed;
  } catch {
    /* malformed JSON: dropped below */
  }
  remove(game, store);
  return null;
}

function write(board: DailyBoard, store: DailyBoardStore | null): void {
  if (!store) return;
  try {
    store.setItem(keyOf(board.game), JSON.stringify(board));
  } catch {
    /* quota or private mode: the game just can't be resumed */
  }
}

/** Saves (replaces) the board of `board.game`. */
export function saveDailyBoard(board: DailyBoard, store: DailyBoardStore | null = defaultStore()): void {
  write({ game: board.game, day: board.day, qid: board.qid, guesses: [...board.guesses] }, store);
}

/** The saved unfinished board of `game` for the server's `day`. A record of another day (or a malformed one)
 *  is removed and null returned. */
export function loadDailyBoard(game: DailyBoardGame, day: string, store: DailyBoardStore | null = defaultStore()): DailyBoard | null {
  const board = read(game, store);
  if (!board) return null;
  if (board.day !== day) {
    remove(game, store);
    return null;
  }
  return board;
}

/** Whether a daily-status answer still speaks for today: the reset it named (`nextResetAt`) has not passed.
 *  Past it (a tab left open overnight) its day, and the board saved for it, must not be resumed. */
export function beforeDailyReset(nextResetAt: string | undefined, now: number = Date.now()): boolean {
  return now < Date.parse(nextResetAt ?? "");
}

/** For a start answered "already played" with no board resumed (the status check behind the idle screen failed
 *  or was late): asks the server for today's day again (`status`) and returns the board saved for it. Null when
 *  there is none (or it finished), or when the server names no day: never a day computed here. */
export async function findDailyBoard(
  game: DailyBoardGame,
  status: () => Promise<{ day?: string } | null>,
  store: DailyBoardStore | null = defaultStore(),
): Promise<DailyBoard | null> {
  const day = (await status())?.day;
  return day ? loadDailyBoard(game, day, store) : null;
}

/** Replaces the guesses of the saved board of exactly this `day`; a no-op when there is no such record. */
export function updateDailyGuesses(game: DailyBoardGame, day: string, guesses: string[], store: DailyBoardStore | null = defaultStore()): void {
  const board = read(game, store);
  if (!board || board.day !== day) return;
  write({ ...board, guesses: [...guesses] }, store);
}

/** Drops the saved board of `game`: called when the game finishes (won, out of guesses, gave up). */
export function clearDailyBoard(game: DailyBoardGame, store: DailyBoardStore | null = defaultStore()): void {
  remove(game, store);
}

export type DailyResume<Q> =
  | { kind: "ok"; question: Q } // the day's question, the one the board was saved for
  | { kind: "unavailable" } // the question did not load (offline, host down): the board is KEPT, Play can retry
  | { kind: "mismatch" }; // the day's question is not the board's: the board is dropped, the day reads as played

/** Reloads the question of a saved board's day (`load`, which may return null or throw on a failed load)
 *  and checks it is the board's (`qidOf(question) === board.qid`). Only a loaded question that is not the
 *  board's drops the save; a failed load leaves it for the next Play (a lost connection is the very case a
 *  resume is for). Used by wordleDaily.resumeDailyPlay (Contexto). */
export async function resumeDailyQuestion<Q>(
  board: DailyBoard,
  deps: { load: (day: string) => Promise<Q | null>; qidOf: (question: Q) => string },
  store: DailyBoardStore | null = defaultStore(),
): Promise<DailyResume<Q>> {
  let question: Q | null;
  try {
    question = await deps.load(board.day);
  } catch {
    question = null;
  }
  if (question == null) return { kind: "unavailable" };
  if (deps.qidOf(question) !== board.qid) {
    remove(board.game, store);
    return { kind: "mismatch" };
  }
  return { kind: "ok", question };
}
