// The one place the relay's wire shapes are adapted for the screens, once, as they arrive.
// src/context/MultiplayerContext.tsx is its only caller. No imports: scripts/test-online-wire.mjs loads it in node.

/** How long the players' cards show before a round when the relay does not say (`introMs`). A longer intro shows them
 *  alone first; the game's name follows for this last part of it. */
export const VS_INTRO_MS = 2600;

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
