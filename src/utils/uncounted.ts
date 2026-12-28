// Leaves the owner's logged-out test games out of the usage numbers (owner, 2026-12-28). Signed-in admin
// accounts are left out on the server (backend/users/counted.py); a logged-out game has no account, so
// the browser simply doesn't send it. A browser is marked the first time an admin signs in on it, and the
// admin panel's Users tab switches the mark off and on. Nothing is ever stored on other visitors' browsers.
// No imports, so scripts/test-uncounted.mjs runs it with plain Node.

const KEY = "sq:not-counted";

/** The two endpoints that only record a finished game and its answers. */
const RECORDING = /\/trivia\/log-(session|guesses)\/?$/;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const read = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage blocked: an ordinary, counted browser
  }
};

export const setBrowserUncounted = (on: boolean): void => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // storage blocked: nothing to remember
  }
};

export const isBrowserUncounted = (): boolean => read() === "1";

/** An admin signed in here: mark the browser, unless the switch was already set by hand. */
export const markAdminBrowser = (): void => {
  if (read() === null) setBrowserUncounted(true);
};

/** True when this logged-out request must not be sent: a marked browser, or a local copy of the app that
 *  fell back to the deployed backend (scripts/dev.mjs). A local copy with a local backend sends as usual. */
export const skipsRecording = (url: string, signedIn: boolean, pageHost: string): boolean => {
  if (signedIn) return false;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  if (!RECORDING.test(target.pathname)) return false;
  return isBrowserUncounted() || (LOCAL.test(pageHost) && !LOCAL.test(target.hostname));
};
