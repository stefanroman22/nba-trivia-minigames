// multiplayer_server/src/friends.js
//
// Who may this player challenge? Django knows (its /api/search-friends/, asked with the player's own token), and it
// leaves banned accounts out. A challenge asks about that one friend, fresh; the list that shows who is online is
// kept FRIENDS_TTL_MS, so a friend list left open doesn't use up the player's searches (120 an hour).

const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:8000";
const FRIENDS_TTL_MS = 5 * 60000;
const MAX_KEYS = 10000;
const lists = new Map(); // uid -> { at, ids }

async function ask(token, params, fetchImpl) {
  try {
    const res = await fetchImpl(`${API_BASE_URL}/api/search-friends/?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000),
    });
    const body = res.ok ? await res.json() : null;
    return Array.isArray(body?.results) ? body.results : null;
  } catch {
    return null;
  }
}

/** The friend with this public id; false when they are no friend, null when Django can't say. */
async function findFriend(token, id, fetchImpl = globalThis.fetch) {
  const rows = await ask(token, { q: id, limit: 100 }, fetchImpl);
  return rows && (rows.find((r) => r.id === id) ?? false);
}

/** The public ids of a player's friends (the 100 with the most points), or null. */
async function friendIds(uid, token, fetchImpl = globalThis.fetch) {
  const kept = lists.get(uid);
  if (kept && Date.now() - kept.at < FRIENDS_TTL_MS) return kept.ids;
  const rows = await ask(token, { limit: 100 }, fetchImpl);
  if (!rows) return null;
  const ids = rows.map((r) => r.id);
  lists.delete(uid);
  lists.set(uid, { at: Date.now(), ids });
  if (lists.size > MAX_KEYS) lists.delete(lists.keys().next().value);
  return ids;
}

module.exports = { findFriend, friendIds };
