// The solo game being played right now, for what ends it from outside its page: logging out takes the account the
// points belong to away, so they are saved first (useLogout). GameArea registers itself while a game is on.
let save: (() => void) | null = null;

export function setSoloRunSaver(fn: (() => void) | null): void {
  save = fn;
}

export function saveSoloRun(): void {
  save?.();
}
