// Spoiler-free "Share result" for the daily games (Wordle, Contexto): the text builders and the share
// action. Pure on purpose (no React, no aliases, no runtime imports) so `node --experimental-strip-types`
// can load it for scripts/test-share-text.mjs. The builders take the answer only to GRADE guesses; no
// letter, name, rank number or hint of it ever reaches the text. No storage, no request, no tracking.

/** The public origin of the share link. Hard-coded (not SITE_URL, which a local env var can override)
 *  because a shared link must always point at production. */
const SHARE_ORIGIN = "https://swishquest.com";

export const WORDLE_WORD_LENGTH = 5;
const WORDLE_MAX_GUESSES = 5;
const BAR_SQUARES = 5;

export type ShareGame = "wordle" | "contexto";

/** Each game's in-app display name: the `name` of its entry in src/utils/GameUtils.tsx. Duplicated here
 *  because this file must stay import-free (node strip-types cannot load the catalogue, which imports
 *  images); scripts/test-share-text.mjs fails if the two drift apart. */
export const SHARE_GAME_NAMES: Record<ShareGame, string> = { wordle: "NBA Wordle", contexto: "LeContexto" };

/** The first line's lead: `Swish Quest · <game name>`. */
const headOf = (game: ShareGame) => `Swish Quest · ${SHARE_GAME_NAMES[game]}`;

/** `https://swishquest.com/<game>?s=<game>`: `?s=` only marks a visitor who came from a share. */
export function shareUrl(game: ShareGame): string {
  return `${SHARE_ORIGIN}/${game}?s=${game}`;
}

/** Per-letter grade of one guess: 'correct' (hit), 'present' (near-miss), 'absent' (miss). The Wordle
 *  board and the share grid both use this one grader. */
export function gradeGuess(guess: string, solution: string): string[] {
  const status: string[] = Array(WORDLE_WORD_LENGTH).fill("");
  if (guess.length !== WORDLE_WORD_LENGTH) return status;
  const remaining: Record<string, number> = {};
  for (const ch of solution) remaining[ch] = (remaining[ch] || 0) + 1;

  for (let i = 0; i < WORDLE_WORD_LENGTH; i++) {
    if (guess[i] === solution[i]) {
      status[i] = "correct";
      remaining[guess[i]]--;
    }
  }
  for (let i = 0; i < WORDLE_WORD_LENGTH; i++) {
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
  const played = guesses.filter((g) => g && g.length === WORDLE_WORD_LENGTH);
  const grid = played.map((g) =>
    gradeGuess(g, solution)
      .map((s) => WORDLE_EMOJI[s] ?? "⬛")
      .join(""),
  );
  const score = won ? `${played.length}/${WORDLE_MAX_GUESSES}` : `X/${WORDLE_MAX_GUESSES}`;
  return [`${headOf("wordle")} ${day} ${score}`, "", ...grid, "", shareUrl("wordle")].join("\n");
}

export interface ContextoShareInput {
  /** Every guess row of the run; only the ranks are read (to size the closeness bar), never the names. */
  rows: Array<{ rank: number }>;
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
  const n = rows.length;
  const count = `${n} ${n === 1 ? "guess" : "guesses"}`;
  // A loss has the same header as a win: the bar, never full on a loss, carries the result.
  return [`${headOf("contexto")} ${day}`, `${count} ${closenessBar(rows, won, poolSize)}`, "", shareUrl("contexto")].join("\n");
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
