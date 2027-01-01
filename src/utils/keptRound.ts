// The home page's unfinished game, kept for the browser session (this tab): leaving the page, a 1v1 or a reload never
// loses it, and no new questions are dealt on its level until it is finished. One round per level, so choosing
// another level starts that one and leaves this one waiting. Import-free: scripts/test-kept-round.mjs runs it in Node.

export interface KeptRound {
  level: string;
  /** The questions as dealt. */
  data: unknown[];
  /** The answers given so far, in question order: they stay as they are. */
  picks: string[];
  /** Points of this round already saved when the player left: only what comes on top is saved later. */
  paid: number;
}

interface Kept { last: string; rounds: Record<string, KeptRound> }
type Store = Pick<Storage, "getItem" | "setItem">;

const keyOf = (game: string) => `sq:kept-round:${game}`;
// Used when sessionStorage is blocked or full: the round then lasts until the next page load.
const memory = new Map<string, string>();

const isRound = (r: unknown): r is KeptRound => {
  const k = r as KeptRound | null;
  return !!k && Array.isArray(k.data) && Array.isArray(k.picks) && k.picks.length < k.data.length
    && typeof k.level === "string" && typeof k.paid === "number";
};

function defaultStore(): Store | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function read(game: string, store: Store | null): Kept {
  try {
    const kept = JSON.parse(memory.get(keyOf(game)) ?? store?.getItem(keyOf(game)) ?? "null") as Kept | null;
    if (kept?.rounds) return kept;
  } catch {
    /* blocked or corrupt: nothing kept */
  }
  return { last: "", rounds: {} };
}

function write(game: string, kept: Kept, store: Store | null): void {
  const text = JSON.stringify(kept);
  try {
    if (!store) throw new Error("no storage");
    store.setItem(keyOf(game), text);
    memory.delete(keyOf(game));
  } catch {
    memory.set(keyOf(game), text);
  }
}

/** The unfinished round on `level`, or the one last played when no level is asked for. */
export function loadRound(game: string, level?: string, store = defaultStore()): KeptRound | null {
  const kept = read(game, store);
  const round = kept.rounds[level ?? kept.last];
  return isRound(round) ? round : null;
}

/** Keep `round` as it stands now; once every question is answered it is finished and dropped. */
export function keepRound(game: string, round: KeptRound, store = defaultStore()): void {
  const { rounds } = read(game, store);
  if (round.picks.length < round.data.length) rounds[round.level] = round;
  else delete rounds[round.level];
  write(game, { last: round.level, rounds }, store);
}
