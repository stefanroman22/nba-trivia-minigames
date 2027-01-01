// Points a guest has scored in this browser tab. Guests have no account to credit, so the total
// lives in sessionStorage (gone with the tab, empty in a fresh or private window) and is sent once,
// at signup, so the new account starts with it (capped server-side). GameArea
// adds to it when a guest finishes a game.
const KEY = "sq:guest-points";

/** What every new account starts with, on top of the guest points (backend users/views.py SIGNUP_BONUS). */
export const SIGNUP_BONUS = 100;

export function readGuestPoints(): number {
  try {
    return Math.max(0, Math.floor(Number(sessionStorage.getItem(KEY)) || 0));
  } catch {
    return 0; // storage blocked (private mode, previews): just no total
  }
}

export function addGuestPoints(points: number): void {
  if (!(points > 0)) return;
  try {
    sessionStorage.setItem(KEY, String(readGuestPoints() + Math.floor(points)));
  } catch {
    // storage blocked: nothing to credit at signup
  }
}

/** After signup: the total was credited to the new account (users.views.apply_signup_points), so drop it here. */
export function clearGuestPoints(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // storage blocked: nothing was stored
  }
}
