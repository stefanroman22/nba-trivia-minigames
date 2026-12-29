import { BACKEND_URL } from "../configurations/backend";
import type { User } from "../store/userSlice";
import { isAccessTokenExpired, isSessionUser } from "./session";
import { skipsRecording } from "./uncounted";
import { banFromResponse, isBanPayload, reportBan } from "./ban";

// Token-refresh queue: many requests can 401 at once, but only one refresh should
// run. The rest wait here and are settled with the outcome.
//
// Each waiter keeps BOTH resolve and reject. An earlier version kept only resolve
// and threw from inside the notify loop on failure — which stranded every queued
// promise unsettled (their `await` never returned, so those requests hung forever)
// and skipped the remaining subscribers. Rejecting is what lets a failed refresh
// surface as "session expired" instead of a spinner that never stops.

/** What token/refresh/ hands back: the new access token plus, when the backend includes it
 *  (users.tokens.SessionRefreshSerializer), the signed-in user's /me/ payload — so a return
 *  visit can resume the session in one round trip (app/providers.tsx). */
export type RefreshResult = { access: string; user?: User };

/** Thrown by refreshSession when the request never reached the server — offline, DNS,
 *  timeout, wake-from-sleep — or the server answered without judging the token (429 throttled,
 *  5xx). Distinguishes "couldn't ask" from "asked and was told no": a caller sees this and
 *  leaves tokens/cache alone instead of treating it as a dead session. */
export class SessionNetworkError extends Error {
  constructor(message = "Network error while refreshing session") {
    super(message);
    this.name = "SessionNetworkError";
  }
}

let isRefreshing = false;
type RefreshWaiter = { resolve: (result: RefreshResult) => void; reject: (err: Error) => void };
let refreshSubscribers: RefreshWaiter[] = [];

function subscribeTokenRefresh(waiter: RefreshWaiter) {
  refreshSubscribers.push(waiter);
}

function onRefreshed(result: RefreshResult | null, error?: Error) {
  // Take the list first: settling a waiter can synchronously queue more work, and
  // no waiter may be notified twice.
  const waiters = refreshSubscribers;
  refreshSubscribers = [];
  for (const waiter of waiters) {
    // One waiter's exception must not strand the others.
    try {
      if (result) waiter.resolve(result);
      else waiter.reject(error ?? new Error("Session expired. Please log in again."));
    } catch (err) {
      console.error("Token refresh subscriber failed:", err);
    }
  }
}

// Blocked storage (the browser throws on access) reads as "no token": the visitor is a guest.
function readToken(key: "accessToken" | "refreshToken"): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function getAccessToken() {
  return readToken("accessToken");
}

export function getRefreshToken() {
  return readToken("refreshToken");
}

export function setTokens(access: string, refresh: string) {
  localStorage.setItem("accessToken", access);
  localStorage.setItem("refreshToken", refresh);
}

export function clearTokens() {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
}

/** Every tab shares the tokens in localStorage, and each refresh rotates the refresh token and
 *  blacklists the old one. Two tabs refreshing at once used to send the same token: the second was
 *  refused and cleared the first one's fresh tokens, which logged both out. Refreshes therefore run
 *  one tab at a time under this Web Lock (where the browser has it), and a tab that finds the token
 *  rotated by another one adopts it instead of spending the old one. */
const REFRESH_LOCK = "sq:token-refresh";
/** The refresh request gives up after this long. It holds the lock above, so a stalled connection would
 *  otherwise block the refresh in every tab; giving up is the network-error case (the session stays). */
const REFRESH_TIMEOUT_MS = 15_000;

async function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : undefined;
  if (!locks?.request) return fn();
  let started = false;
  try {
    return await (locks.request(REFRESH_LOCK, () => { started = true; return fn(); }) as Promise<T>);
  } catch (err) {
    // The lock itself failed (denied, an opaque origin): refresh without it, as a browser with no Web
    // Locks does. A failure of the refresh itself (it ran) is the caller's to see.
    if (started) throw err;
    return fn();
  }
}

/** The tokens another tab stored after this one read `seen`: a different refresh token next to a
 *  live access token. Null when nothing changed (or what changed is not usable). */
function rotatedElsewhere(seen: string | null): RefreshResult | null {
  const refresh = getRefreshToken();
  const access = getAccessToken();
  if (!refresh || refresh === seen || !access || isAccessTokenExpired(access)) return null;
  return { access };
}

/** One refresh against the server, run under the cross-tab lock. `seen` is the refresh token this
 *  tab knew when it decided to refresh. */
async function runRefresh(seen: string | null): Promise<RefreshResult> {
  // While this tab waited for the lock, another one rotated the token: use what it stored.
  const adopted = rotatedElsewhere(seen);
  if (adopted) return adopted;

  const refresh = getRefreshToken();
  if (!refresh) throw new Error("No refresh token available");

  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
      // Older Safari has no AbortSignal.timeout: no signal there.
      signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(REFRESH_TIMEOUT_MS) : undefined,
    });
  } catch {
    // The request never reached the server, or got no answer in time. This says nothing about whether
    // the refresh token is still good, so it — and the cached user — stay put; only
    // a server verdict may clear them.
    throw new SessionNetworkError();
  }

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    console.error("Refresh failed:", res.status, errorData);

    // Only a 401, or the ban 403 (`account_banned`, not 401: hand it to the ban screen), is a verdict on
    // the token. Any other 403 (a firewall, a proxy) says nothing about it and is handled as a 5xx below.
    const banned = res.status === 403 && isBanPayload(errorData);
    if (res.status === 401 || banned) {
      if (banned) reportBan(errorData);
      // Another tab rotated the token meanwhile (one without the lock, or one that got in between): ours
      // is simply the old one, and the session lives on in what that tab stored. Never clear those.
      const stored = getRefreshToken();
      if (stored && stored !== refresh) {
        const elsewhere = rotatedElsewhere(refresh);
        if (elsewhere) return elsewhere;
        throw new SessionNetworkError("Session was refreshed in another tab");
      }
      // The server answered and said no: the refresh token is genuinely dead.
      clearTokens();
      throw new Error("Refresh token expired or invalid");
    }

    // 429 (throttled), 5xx or anything else: the server did not judge the token, so like a
    // network failure it leaves the tokens and the cached user alone.
    throw new SessionNetworkError(`Session refresh unavailable (HTTP ${res.status})`);
  }

  // A malformed 200 body, or setTokens throwing (storage quota / private mode), throws from here.
  // It is not a session verdict: the server said yes, so the tokens are left as they are.
  const data = await res.json();
  setTokens(data.access, data.refresh);
  return isSessionUser(data.user) ? { access: data.access, user: data.user } : { access: data.access };
}

/** Rotate the refresh token. One refresh runs at a time — concurrent callers share its
 *  outcome, and other tabs wait their turn (REFRESH_LOCK). Resolves with the new access token
 *  (+ the user when the backend sends it). Only a server refusal (401/403) clears the tokens; it
 *  rejects every waiter. A network failure or an answer that is no verdict (429, 5xx:
 *  SessionNetworkError) or a malformed response rejects every waiter too, but leaves the tokens
 *  in place (AUTH-10). */
export async function refreshSession(): Promise<RefreshResult> {
  // A refresh is already in flight — wait for its outcome rather than starting a
  // second one. Whether tokens survive depends on how it settles (see above).
  if (isRefreshing) {
    return new Promise<RefreshResult>((resolve, reject) => {
      subscribeTokenRefresh({ resolve, reject });
    });
  }

  isRefreshing = true;
  const seen = getRefreshToken();
  let result: RefreshResult;
  try {
    result = await withRefreshLock(() => runRefresh(seen));
  } catch (err) {
    isRefreshing = false;
    const error = err instanceof Error ? err : new Error(String(err));
    onRefreshed(null, error);
    throw error;
  }
  isRefreshing = false;
  onRefreshed(result);
  return result;
}

export async function apiFetch(url: string, options: RequestInit = {}) {
  const usedToken = getAccessToken();

  // A logged-out game on the owner's own browser is not recorded (utils/uncounted.ts): answered as the server would.
  if (skipsRecording(url, !!usedToken || !!getRefreshToken(), globalThis.location?.hostname ?? "")) {
    return Response.json({ ok: true, awarded: 0, points: 0, rank: null, rank_up: null, logged: 0 });
  }

  // Detect if body is FormData
  const isFormData = options.body instanceof FormData;

  const makeRequest = async (token?: string | null) => {
    const headers: Record<string, string> = {
      ...((options.headers as Record<string, string>) || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    // Only set Content-Type for JSON, not FormData
    if (!isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    return await fetch(url, {
      ...options,
      headers,
    });
  };

  // --- 1. Try with the current access token ---
  let response = await makeRequest(usedToken);

  // --- 2. If unauthorized, attempt to refresh token ---
  if (response.status === 401 && getRefreshToken()) {
    try {
      // Is this 401 about the token, or a genuine permission failure?
      //
      // simplejwt answers this precisely: it sets code "token_not_valid" on the
      // body. Prefer that over scanning the text for words like "invalid", which
      // both false-positives on unrelated 401s and misses differently-worded
      // token errors. A body we can't read is treated as a token error so the
      // refresh path still runs behind a bare 401.
      const contentType = response.headers.get("content-type");
      let isTokenError = true;

      if (contentType?.includes("application/json")) {
        const errorData = await response.clone().json().catch(() => null);
        if (errorData) {
          isTokenError =
            errorData.code === "token_not_valid" ||
            (Array.isArray(errorData.messages) &&
              errorData.messages.some(
                (msg: { message?: string }) => msg?.message?.toLowerCase().includes("token")
              ));
        }
      }

      if (isTokenError) {
        // A concurrent request may have already rotated the token while this one sat
        // on its own 401 (two mounts each firing a request that expires moments
        // apart, one settling the single-flight refresh before the other's 401
        // lands). Retry once with whatever token is current now instead of
        // starting/joining a second, redundant refresh; only fall through to a real
        // refresh if that retry also 401s.
        const current = getAccessToken();
        if (current && current !== usedToken) {
          response = await makeRequest(current);
        }
        if (!current || current === usedToken || response.status === 401) {
          // --- 3. Refresh the access token ---
          const { access: newAccessToken } = await refreshSession();

          // --- 4. Retry the original request with the new token ---
          response = await makeRequest(newAccessToken);
        }
      } else {
        // Not a token issue, just return the original 401
        return response;
      }
    } catch (err) {
      if (err instanceof SessionNetworkError) {
        // Couldn't reach the server to refresh, or it answered 429/5xx — not a verdict on
        // the session. Leave the tokens as they are and let the caller see the real error.
        console.error("Session check failed (network):", err);
        throw err;
      }
      // refreshSession clears the tokens itself when the server refused the refresh. Still
      // holding one means this was no verdict (a malformed answer, the retry failing offline):
      // the session stays, and the caller sees the real error.
      if (getRefreshToken()) throw err;
      // --- 5. The server rejected the refresh: the session is over ---
      console.error("Session expired:", err);
      throw new Error("Session expired. Please log in again.");
    }
  }

  // A banned account gets 403 `account_banned` from every authenticated endpoint (never 401, so
  // the refresh path above never runs for it). Report it; the caller still gets the response.
  if (response.status === 403) {
    const ban = await banFromResponse(response);
    if (ban) reportBan(ban);
  }

  return response;
}