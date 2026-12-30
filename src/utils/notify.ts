// Passing messages of the app itself (the result of an action, a press that can't work now), shown at the top of the
// screen by components/Notifications like the online ones (MultiplayerContext's `notice`).
export interface Note {
  kind: "info" | "warn" | "error";
  text: string;
}

const NOTE_MS = 3200;

let current: Note | null = null;
let timer: number | undefined;
const watchers = new Set<() => void>();

function set(note: Note | null) {
  window.clearTimeout(timer);
  current = note;
  watchers.forEach((fn) => fn());
}

/** Shows a message; the one before it goes. An error stays until it is dismissed, or until clearNote. */
export function notify(kind: Note["kind"], text: string, ms = NOTE_MS) {
  set({ kind, text });
  if (kind !== "error") timer = window.setTimeout(clearNote, ms);
}

export const clearNote = () => { if (current) set(null); };
export const noteNow = () => current;
export const watchNote = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
