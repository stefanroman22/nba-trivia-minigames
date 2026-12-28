// What a player would miss after a release: their account, points, streak, played games and daily lock, read before and
// after the switch. diffSnapshots() is pure.

async function get(url, token) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GET ${new URL(url).pathname} answered ${res.status}`);
  return res.json();
}

/**
 * One player's data through the API at `origin` with their own access token, plus their GameSession totals from the
 * database (`sql(query, params)`). The site has no history page: the play history is the one the profile's "Download my
 * data" returns. Left out because an open page keeps writing them: guess log, activity seconds. `next_reset_at` is a clock.
 */
export async function snapshotUser({ origin, token, publicId, sql }) {
  const { user: me } = await get(`${origin}/api/me/`, token);
  const data = await get(`${origin}/api/account/export/`, token);
  const daily = await get(`${origin}/trivia/wordle/daily-status/`, token);
  const [[count, sum]] = sql('select count(*), coalesce(sum(s.score), 0) from trivia_gamesession s join users_customuser u on u.id = s.user_id where u.public_id = %s', [publicId]);
  return { me, account: data.account, game_sessions: data.game_sessions, daily_plays: data.daily_plays, daily: { locked: daily.locked, day: daily.day }, db: { sessions: count, score: sum } };
}

/** Every value of `before` that `after` lost or changed, as `path: before → after`. Keys only `after` has are fine: a release may add fields. */
export function diffSnapshots(before, after, at = '') {
  if (before && typeof before === 'object') {
    const other = after && typeof after === 'object' ? after : {};
    const out = Object.keys(before).flatMap((k) => (k in other ? diffSnapshots(before[k], other[k], at ? `${at}.${k}` : k) : [`${at ? `${at}.` : ''}${k}: ${JSON.stringify(before[k])} → missing`]));
    if (Array.isArray(before) && Array.isArray(after) && after.length > before.length) out.push(`${at}: ${before.length} rows → ${after.length}`);
    return out;
  }
  return Object.is(before, after) ? [] : [`${at}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`];
}
