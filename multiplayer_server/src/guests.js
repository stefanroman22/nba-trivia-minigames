// multiplayer_server/src/guests.js
//
// Visitors without an account. The browser makes one random key, keeps it, and sends it with identify;
// the guest's uid is a hash of that key. So a seat can only be resumed with the key (the uid is shown to
// other players, the key never is), nothing has to be stored, and a restarted relay derives the same uid.
// A guest uid ("guest-" + 20 hex) can't be an account's public id (6 characters, no hyphen), and it is
// never sent to Django: guests are credited nothing.

const crypto = require("crypto");
const { SETTINGS: { name: STANDIN_NAME } } = require("./standin");

const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:8000";
const RELAY_KEY = process.env.MULTIPLAYER_SHARED_SECRET || "";
// GUEST_PLAY=off turns guest play off without a deploy: the site then shows its log-in button instead.
const GUESTS_ON = process.env.GUEST_PLAY !== "off";

const GUEST_PREFIX = "guest-";
const KEY_RE = /^[a-f0-9]{64}$/;
// The same rule as an account's username (backend/users/views.py USERNAME_RE).
const NAME_RE = /^[A-Za-z0-9_]{3,20}$/;
// The names we hand out (src/utils/guestIdentity.ts): nothing to check.
const DEFAULT_NAME_RE = /^Guest\d{4}$/;
const NAME_RULES = "Names are 3 to 20 letters, numbers or underscores.";
const NAME_UNCHECKED = "Can't check that name right now. Try again.";
const NAME_TTL_MS = 10 * 60000;
const NAME_CACHE_MAX = 5000;

const _names = new Map(); // name -> { at, verdict }

const isGuestUid = (uid) => typeof uid === "string" && uid.startsWith(GUEST_PREFIX);

/** The uid of the guest holding `key`, or null for a key our site can't have made. */
function guestUid(key) {
  if (typeof key !== "string" || !KEY_RE.test(key)) return null;
  return GUEST_PREFIX + crypto.createHash("sha256").update(`sq-guest-v1:${key}`).digest("hex").slice(0, 20);
}

// The stand-in's name (standin.js) is nobody else's: not handed out, not to be typed, no account may take it
// (backend/users/moderation_data/reserved.json).
const isStandinName = (name) => String(name).toLowerCase() === STANDIN_NAME.toLowerCase();
function defaultName() {
  const name = `Guest${crypto.randomInt(1000, 10000)}`;
  return isStandinName(name) ? defaultName() : name;
}

/** May a guest use `name`? Django's own username check (word lists, staff names), asked with the relay's
 *  key: that lifts the per-address limit and also refuses a name an account already has. A name that
 *  can't be checked is refused. `allowCall()` is asked before a Django call (the caller's rate limit). */
async function checkName(name, { fetchImpl = globalThis.fetch, now = Date.now, allowCall = () => true } = {}) {
  if (typeof name !== "string" || !NAME_RE.test(name)) return { ok: false, message: NAME_RULES };
  if (isStandinName(name)) return { ok: false, message: "That name is taken. Please choose another." };
  if (DEFAULT_NAME_RE.test(name)) return { ok: true };
  const hit = _names.get(name);
  if (hit && now() - hit.at < NAME_TTL_MS) return hit.verdict;
  if (!allowCall()) return { ok: false, message: "Too many name changes. Try again in a few minutes." };
  let verdict;
  try {
    const res = await fetchImpl(`${API_BASE_URL}/api/check-name/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(RELAY_KEY ? { "X-Relay-Key": RELAY_KEY } : {}) },
      body: JSON.stringify({ username: name }),
      signal: AbortSignal.timeout(5000),
    });
    const body = res.ok ? await res.json() : null;
    if (typeof body?.ok !== "boolean") return { ok: false, message: NAME_UNCHECKED };
    verdict = body.ok ? { ok: true } : { ok: false, message: String(body.error || "That name isn't allowed. Please choose another.") };
  } catch {
    return { ok: false, message: NAME_UNCHECKED };
  }
  if (_names.size >= NAME_CACHE_MAX) _names.delete(_names.keys().next().value);
  _names.set(name, { at: now(), verdict });
  return verdict;
}

/** The address a socket comes from, for the guest limits only (never logged or sent on). Railway's proxy puts
 *  the visitor first in X-Forwarded-For. An IPv6 visitor counts as their /64: one home holds that many. */
function addressOf(socket) {
  const forwarded = String(socket.handshake.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = (forwarded || socket.handshake.address || "").replace(/^::ffff:/, "");
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":");
}

/** A guest's own total as their page sends it, for the opponent's match card only: whole, 0 to the cap; null for anything
 *  that is no number. It is their word, so it never counts for a credit, a pairing or a signup. */
const GUEST_POINTS_MAX = 99999;
const cleanPoints = (points) =>
  (typeof points === "number" && Number.isFinite(points) ? Math.min(GUEST_POINTS_MAX, Math.max(0, Math.floor(points))) : null);

module.exports = { GUESTS_ON, cleanPoints, isGuestUid, guestUid, defaultName, checkName, addressOf };
