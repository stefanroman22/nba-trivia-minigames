import { useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../store";

export type AuthStatus = "unknown" | "guest" | "player";

// Whether this browser holds a session (a refresh token): known only in the browser, so the server
// snapshot is null ("unknown").
const subscribeStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const readHasSession = () => {
  try {
    return !!localStorage.getItem("refreshToken");
  } catch {
    return false;
  }
};
const serverHasSession = () => null;

/**
 * Who is looking, for UI that differs between guests and players before the session check is done:
 * "player" when signed in or while a stored session is still being restored, "unknown" in the server
 * HTML and until hydration, else "guest". Show guest-only UI on "guest" alone, so a returning player
 * never sees it flash.
 */
export function useAuthStatus(): AuthStatus {
  // The whole slice, not just `user`: a failed restore clears the token and only settles `authChecked`,
  // and that re-render is what re-reads the token (same-tab writes fire no storage event).
  const { user } = useSelector((state: RootState) => state.user);
  const hasSession = useSyncExternalStore<boolean | null>(subscribeStorage, readHasSession, serverHasSession);
  // First: a part of the page that hydrates late (inside a Suspense) may find `user` already there, its HTML didn't.
  if (hasSession === null) return "unknown";
  return user || hasSession ? "player" : "guest";
}
