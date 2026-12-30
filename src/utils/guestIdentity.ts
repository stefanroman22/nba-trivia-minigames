// Who a visitor without an account is when they play online: a random key and a name, kept in this browser.
// The key is the proof that a seat in a room is theirs (the relay derives the guest's player id from it,
// multiplayer_server/src/guests.js) and is sent to the game server only. Nothing is written until the visitor
// saves a name or first goes online. No imports: scripts/test-guest-identity.mjs loads it in node.
const STORE_KEY = "sq:guest";

export interface GuestIdentity {
  key: string;
  /** The name they play under while they have not typed one, e.g. "Guest4821". */
  fallback: string;
  /** What they typed ("" = nothing). */
  name: string;
}

/** The username rule of accounts and of the relay (guests.js NAME_RE). */
const NAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const GUEST_NAME_RULES = "Names are 3 to 20 letters, numbers or underscores.";
export const isGuestName = (name: string): boolean => NAME_RE.test(name);

/** The name of the player who sits down when nobody is waiting (multiplayer_server/src/standin.js): never a visitor's. */
const STANDIN_NAME = "Guest9917";

let current: GuestIdentity | null = null;

function make(): GuestIdentity {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return { key: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""), fallback: makeFallback(), name: "" };
}
function makeFallback(): string {
  const name = `Guest${1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)}`;
  return name === STANDIN_NAME ? makeFallback() : name;
}

/** This browser's guest: the stored one, else a new one that is not stored yet (storeGuest). */
export function readGuest(): GuestIdentity {
  if (current) return current;
  try {
    const g = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (/^[a-f0-9]{64}$/.test(g?.key) && /^Guest\d{4}$/.test(g?.fallback)) {
      current = { key: g.key, fallback: g.fallback === STANDIN_NAME ? makeFallback() : g.fallback, name: typeof g.name === "string" && isGuestName(g.name) ? g.name : "" };
    }
  } catch {
    // storage blocked or unreadable: a new guest, for this page only
  }
  return (current ??= make());
}

/** The typed name, for this page; storeGuest keeps it. */
export function setGuestName(name: string): void {
  current = { ...readGuest(), name: name.trim() };
}

/** A name was saved, or the visitor goes online: keep the guest in this browser, so a reload or a second tab is the same player. */
export function storeGuest(): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(readGuest()));
  } catch {
    // storage blocked: a reload starts a new guest
  }
}

/** The name other players see. */
export const guestDisplayName = (g: GuestIdentity): string => g.name || g.fallback;
