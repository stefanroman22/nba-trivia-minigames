// The one place the relay's wire shapes are adapted for the screens, once, as they arrive.
// src/context/MultiplayerContext.tsx is its only caller. No imports: scripts/test-online-wire.mjs loads it in node.

/** How long the players' cards show before a round. */
export const VS_INTRO_MS = 3200;
/** Of those, how long they show alone when the match is new: then their game comes in under them (Stefan, 2026-12-30).
 *  About a second after the cards, which first wait for the search screen to leave. */
export const PLAYERS_FIRST_MS = 1100;
/** A random game, or the first of a series, rolls in after the players (GameReel): its box and the line under it build
 *  themselves and stand still, then the names roll and the last one stays. Only then does the line run out. */
export const REEL_BUILD_MS = 400;
export const REEL_ROLL_MS = 1200;
export const REEL_MS = REEL_BUILD_MS + REEL_ROLL_MS;
/** That much longer do the cards show for such a game. `RANDOM_REEL_MS` in the relay's standin.js is the same. */
export const GAME_REEL_MS = 1400;
/** How long a finished board stays up with its answers, before the waiting screen or the result. */
export const BOARD_HOLD_MS = 2000;
/** How long the last opponent's "Finished" shows on the waiting screen before the result (Stefan, 2026-12-31). */
export const FINISHED_SHOWN_MS = 1500;

export interface WirePlayer { id?: string | null; profile_photo?: string | null; photo_version?: number }

/** `deadlineTs` moved onto this device's clock. After it, `deadlineTs` in `MpState` is device-clock time, which is
 *  what TicTacToe.tsx and ImposterGame.tsx subtract `Date.now()` from, so a wrong device clock no longer shifts the
 *  countdown. The relay sent the state at `deadlineTs - remainingMs` on its own clock; `offset` is the smallest
 *  "receipt - send" seen so far (null: none), so a state delivered late does not show more time than the relay has.
 *  Returns the offset for the caller to keep. No `remainingMs` (old relay, or no clock running): `state` itself. */
export function rebaseTurnClock<T>(state: T, offset: number | null, now: number = Date.now()): { state: T; offset: number | null } {
  const { deadlineTs, remainingMs } = (state ?? {}) as { deadlineTs?: unknown; remainingMs?: unknown };
  if (typeof deadlineTs !== "number" || typeof remainingMs !== "number" || !Number.isFinite(remainingMs)) return { state, offset };
  // A remainingMs of 0 is clamped, so it does not tell when the state was sent.
  if (remainingMs > 0) offset = Math.min(offset ?? Infinity, now - (deadlineTs - remainingMs));
  return { state: { ...state, deadlineTs: offset === null ? now : deadlineTs + offset }, offset };
}

/** `profile_photo` filled from `id` + `photo_version` through `urlFor`.
 *  A truthy `profile_photo` (old relay: inline image) returns `p` itself, unchanged. */
export function withPhoto<T extends WirePlayer>(p: T, urlFor: (id: string, version: number) => string | null): T {
  if (!p || p.profile_photo) return p;
  return { ...p, profile_photo: p.id ? urlFor(p.id, p.photo_version ?? 0) : null };
}
