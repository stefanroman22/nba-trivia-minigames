// Spoiler-free "Share result" of every visible single-player game: the text builders and the share
// action (the daily Wordle and Contexto have their own builders; every other game uses one of three
// family builders: rounds, board, guesses). Pure on purpose (no React, no aliases, no runtime imports) so `node --experimental-strip-types`
// can load it for scripts/test-share-text.mjs. The builders take the answer only to GRADE guesses (the
// family builders take no answer at all: only booleans and counts); no letter, name, rank number or hint
// of it ever reaches the text. No storage, no request, no tracking.

/** The public origin of the share link. Hard-coded (not SITE_URL, which a local env var can override)
 *  because a shared link must always point at production. */
const SHARE_ORIGIN = "https://swishquest.com";

const WORDLE_MAX_GUESSES = 5;
const BAR_SQUARES = 5;

export type ShareGame =
  | "wordle"
  | "contexto"
  | "series-winner"
  | "name-logo"
  | "guess-mvps"
  | "starting-five"
  | "fan-favorites"
  | "tictactoe"
  | "who-are-ya"
  | "career-path"
  | "who-would-win";

/** Each game's in-app display name: the `name` of its entry in src/utils/GameUtils.tsx. Duplicated here
 *  because this file must stay import-free (node strip-types cannot load the catalogue, which imports
 *  images); scripts/test-share-text.mjs fails if the two drift apart. */
export const SHARE_GAME_NAMES: Record<ShareGame, string> = {
  wordle: "NBA Wordle",
  contexto: "LeContexto",
  "series-winner": "Guess the Series Winner",
  "name-logo": "Name the NBA Club",
  "guess-mvps": "Guess the Award Winner",
  "starting-five": "Fill in the Starting 5",
  "fan-favorites": "Fan Favorites",
  tictactoe: "NBA Tic-Tac-Toe",
  "who-are-ya": "Who Are Ya?",
  "career-path": "Career Path Challenge",
  "who-would-win": "Who Would Win?",
};

/** The first line's lead: `Swish Quest · <game name>`. */
const headOf = (game: ShareGame) => `Swish Quest · ${SHARE_GAME_NAMES[game]}`;

/** `https://swishquest.com/<game>?s=<game>`: `?s=` only marks a visitor who came from a share. `round` (Series
 *  Winner) is the query that opens the same round for a friend (friendRound.ts). */
export function shareUrl(game: ShareGame, round = ""): string {
  return `${SHARE_ORIGIN}/${game}?s=${game}${round ? `&${round}` : ""}`;
}

/** Per-letter grade of one guess: 'correct' (hit), 'present' (near-miss), 'absent' (miss). The Wordle
 *  board and the share grid both use this one grader. A guess of another length is not graded ("" each). */
export function gradeGuess(guess: string, solution: string): string[] {
  const status: string[] = Array(solution.length).fill("");
  if (guess.length !== solution.length) return status;
  const remaining: Record<string, number> = {};
  for (const ch of solution) remaining[ch] = (remaining[ch] || 0) + 1;

  for (let i = 0; i < solution.length; i++) {
    if (guess[i] === solution[i]) {
      status[i] = "correct";
      remaining[guess[i]]--;
    }
  }
  for (let i = 0; i < solution.length; i++) {
    if (status[i]) continue;
    const ch = guess[i];
    if (remaining[ch] > 0) {
      status[i] = "present";
      remaining[ch]--;
    } else {
      status[i] = "absent";
    }
  }
  return status;
}

const WORDLE_EMOJI: Record<string, string> = { correct: "🟩", present: "🟨", absent: "⬛" };

export interface WordleShareInput {
  /** The submitted guesses, in the order they were played. */
  guesses: string[];
  /** Today's word: used only to grade, never printed. */
  solution: string;
  won: boolean;
  /** The Paris day the server claimed for this run, "YYYY-MM-DD". */
  day: string;
}

export function wordleShareText({ guesses, solution, won, day }: WordleShareInput): string {
  const played = guesses.filter((g) => g && g.length === solution.length);
  const grid = played.map((g) =>
    gradeGuess(g, solution)
      .map((s) => WORDLE_EMOJI[s] ?? "⬛")
      .join(""),
  );
  const score = won ? `${played.length}/${WORDLE_MAX_GUESSES}` : `X/${WORDLE_MAX_GUESSES}`;
  return [`${headOf("wordle")} ${day} ${score}`, "", ...grid, "", shareUrl("wordle")].join("\n");
}

export interface ContextoShareInput {
  /** Every row of the run; only the ranks are read (to size the closeness bar), never the names. A hinted row is
   *  counted apart and does not fill the bar. */
  rows: Array<{ rank: number; hint?: boolean }>;
  won: boolean;
  /** Size of the ranked pool, the scale the bar is drawn against. */
  poolSize: number;
  day: string;
}

/** A short closeness bar: `BAR_SQUARES` squares filled in proportion to how near the best guess got
 *  (rank 1 = full). A win is always a full bar. */
function closenessBar(rows: Array<{ rank: number }>, won: boolean, poolSize: number): string {
  let filled = 0;
  if (won) {
    filled = BAR_SQUARES;
  } else if (rows.length > 0 && poolSize > 1) {
    const best = Math.min(...rows.map((r) => r.rank));
    const closeness = 1 - (best - 1) / (poolSize - 1);
    // A non-winning guess never fills the whole bar.
    filled = Math.min(BAR_SQUARES - 1, Math.max(0, Math.round(closeness * BAR_SQUARES)));
  }
  return "🟩".repeat(filled) + "⬛".repeat(BAR_SQUARES - filled);
}

export function contextoShareText({ rows, won, poolSize, day }: ContextoShareInput): string {
  const own = rows.filter((r) => !r.hint);
  const n = own.length;
  const hints = rows.length - n;
  const count = `${n} ${n === 1 ? "guess" : "guesses"}${hints ? `, ${hints} ${hints === 1 ? "hint" : "hints"}` : ""}`;
  // A loss has the same header as a win: the bar, never full on a loss, carries the result.
  return [`${headOf("contexto")} ${day}`, `${count} ${closenessBar(own, won, poolSize)}`, "", shareUrl("contexto")].join("\n");
}

// ---- Family builders (every visible game but the daily two) ----
// One shape for all of them: `Swish Quest · <game name> <score>`, one emoji line (Tic-Tac-Toe: a 3x3
// grid), a blank line, the link. They take only booleans and counts, never an answer, a question or a
// name, so the text is spoiler-free by construction.

/** Builds the D5 text from a score label and the emoji line(s). */
const familyText = (game: ShareGame, score: string, bar: string, round?: string) => [`${headOf(game)} ${score}`, bar, "", shareUrl(game, round)].join("\n");

/** One round's verdict: right ("hit"), a partial ("near", Who Would Win: against the crowd), wrong or skipped ("miss"). */
export type RoundMark = "hit" | "near" | "miss";
const ROUND_EMOJI: Record<RoundMark, string> = { hit: "🟩", near: "🟨", miss: "⬛" };

export interface RoundsShareInput {
  game: ShareGame;
  /** One verdict per round, in play order. */
  marks: RoundMark[];
  /** The score shown after the name; defaults to `<hits>/<rounds>` (Who Would Win passes `<pts>/100`). */
  scoreLabel?: string;
  /** The link's query for this very round (friendRound.friendRoundQuery); omitted, the link opens the game. */
  round?: string;
}

/** Round games (Series Winner, Name the Club, Guess the Award Winner, Who Would Win): `7/10` and one square per round. */
export function roundsShareText({ game, marks, scoreLabel, round }: RoundsShareInput): string {
  const hits = marks.filter((m) => m === "hit").length;
  return familyText(game, scoreLabel ?? `${hits}/${marks.length}`, marks.map((m) => ROUND_EMOJI[m]).join(""), round);
}

export interface BoardShareInput {
  game: ShareGame;
  /** One entry per board slot, in board order: found by the player or not. */
  found: boolean[];
  /** Squares per line (Tic-Tac-Toe: 3, a 3x3 grid); one line when omitted. */
  columns?: number;
}

/** Board games (Starting 5, Fan Favorites, Tic-Tac-Toe): `N/M` found and one square per slot. */
export function boardShareText({ game, found, columns }: BoardShareInput): string {
  const squares = found.map((f) => (f ? "🟩" : "⬛"));
  const lines: string[] = [];
  const per = columns && columns > 0 ? columns : squares.length || 1;
  for (let i = 0; i < squares.length; i += per) lines.push(squares.slice(i, i + per).join(""));
  return familyText(game, `${found.filter(Boolean).length}/${found.length}`, lines.join("\n"));
}

export interface GuessShareInput {
  game: ShareGame;
  /** Wrong guesses made (capped at `cap`). */
  wrong: number;
  won: boolean;
  /** The game's guess limit. */
  cap: number;
}

/** Guess-the-player games (Who Are Ya?, Career Path): `N/<cap>` guesses used on a win, `X/<cap>` on a
 *  loss; one ⬛ per wrong guess and a final 🟩 on a win. */
export function guessShareText({ game, wrong, won, cap }: GuessShareInput): string {
  const misses = Math.max(0, Math.min(Math.floor(wrong), won ? cap - 1 : cap));
  const score = won ? `${misses + 1}/${cap}` : `X/${cap}`;
  return familyText(game, score, "⬛".repeat(misses) + (won ? "🟩" : ""));
}

export type ShareOutcome = "shared" | "copied" | "failed";

/** A phone's share sheet: a touch (coarse pointer) device with navigator.share that accepts this text.
 *  Desktop browsers that also have navigator.share (Chrome, Edge, Safari) copy instead. */
function canUseShareSheet(text: string): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  try {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function" || !window.matchMedia("(pointer: coarse)").matches) return false;
    return typeof navigator.canShare === "function" ? navigator.canShare({ text }) : true;
  } catch {
    return false;
  }
}

/** The legacy copy, for where the Clipboard API is missing or refuses (in-app WebViews, frames under a
 *  permissions policy): a hidden textarea and `execCommand("copy")`. Fixed, transparent, read-only and
 *  16px, so selecting it neither scrolls the page nor zooms it on iOS. True only when the copy happened. */
function legacyCopy(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  let area: HTMLTextAreaElement | null = null;
  try {
    area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.setAttribute("aria-hidden", "true");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    area.style.fontSize = "16px";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    area?.remove();
  }
}

async function copyText(text: string): Promise<ShareOutcome> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch {
    /* refused: try the legacy copy */
  }
  return legacyCopy(text) ? "copied" : "failed";
}

/** Copies a link, and on phones opens the share sheet with it as well, so "Link copied" is true either way.
 *  `copied` answers at once; `closed` once the sheet is gone (at once without one). Neither rejects. */
export function shareLink(link: string): { copied: Promise<boolean>; closed: Promise<void> } {
  // Both start in the same tick: the sheet needs the press that asked for it.
  const copied = copyText(link).then((outcome) => outcome === "copied");
  const closed = canUseShareSheet(link) ? navigator.share({ text: link }).catch(() => {}) : Promise.resolve();
  return { copied, closed };
}

/** Opens the share sheet on phones, else copies the text. Never throws. A player closing the sheet
 *  (AbortError) resolves "failed", so the button does not claim a copy that did not happen; a sheet that
 *  refuses (NotAllowedError, TypeError) falls back to the copy. */
export async function shareResult(text: string): Promise<ShareOutcome> {
  if (canUseShareSheet(text)) {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (err) {
      // Read the name off any object: a DOMException is not `instanceof Error` everywhere.
      if (typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError") return "failed";
    }
  }
  return copyText(text);
}
