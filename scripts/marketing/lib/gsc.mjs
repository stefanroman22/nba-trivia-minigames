// Search Console for the marketing digest, through the SEO agent's own client (scripts/seo/lib/gsc-client.mjs, the
// GOOGLE_SEO_* credentials, property sc-domain:swishquest.com). Four Search Analytics requests a week, no inspections
// (the seo run does those):
//   date × page    trendDays (91): weekly totals and per-page 28-day windows, computed here, so no history is stored
//   page × query   queryDays (90): PRIVATE, the per-page OP-11 view (seo onpage-checks queryFlags) and the query list
//                  the ticket privacy guard refuses in public files
//   country, device breakdownDays (28)
// Every number and query string is private: it goes to <runDir>/gsc/*.json and the private digest only, never to the
// console, the log, the artifact, the store or a committed file. Pure apart from pullSearchConsole().
import { pathOf, queryFlags } from '../../seo/lib/onpage-checks.mjs';

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const safePath = (u) => { try { return pathOf(u); } catch { return String(u); } };

/** Pulls the four reports. `client`: seo gscClient. A failed report is { error } and the others still run. */
export async function pullSearchConsole(client, { trendDays = 91, queryDays = 90, breakdownDays = 28 } = {}) {
  const one = async (opts) => { try { return { rows: await client.analytics(opts) }; } catch (e) { return { error: String(e.message || e).split('\n')[0] }; } };
  return {
    datePage: await one({ days: trendDays, dimensions: ['date', 'page'] }),
    pageQuery: await one({ days: queryDays, dimensions: ['page', 'query'] }),
    country: await one({ days: breakdownDays, dimensions: ['country'] }),
    device: await one({ days: breakdownDays, dimensions: ['device'] }),
  };
}

const sum = (rows) => {
  const clicks = rows.reduce((n, r) => n + (Number(r.clicks) || 0), 0);
  const impressions = rows.reduce((n, r) => n + (Number(r.impressions) || 0), 0);
  const position = impressions ? rows.reduce((n, r) => n + (Number(r.position) || 0) * (Number(r.impressions) || 0), 0) / impressions : null;
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null, position };
};
const round = (x, d = 1) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);
const tidy = (s) => ({ clicks: s.clicks, impressions: s.impressions, ctr: round(s.ctr === null ? null : s.ctr * 100, 2), position: round(s.position) });

/**
 * date × page rows → { lastDate, weeks: [{ from, to, clicks, impressions, ctr%, position }] (complete 7-day blocks
 * ending on lastDate, oldest first), windows: { last7, prev7, last28, prev28 }, pages: [{ path, last28, prev28 }] }.
 * Blocks end on the last day with data (Search Console's final data lags 2-3 days), not on calendar weeks.
 */
export function trend(rows) {
  if (!rows?.length) return { lastDate: null, weeks: [], windows: null, pages: [] };
  const lastDate = rows.map((r) => r.keys[0]).sort().at(-1);
  const L = Date.parse(`${lastDate}T00:00:00Z`);
  const inRange = (r, from, to) => { const t = Date.parse(`${r.keys[0]}T00:00:00Z`); return t > L - from * DAY && t <= L - to * DAY; };
  const block = (from, to) => rows.filter((r) => inRange(r, from, to));
  const weeks = [];
  for (let k = 12; k >= 0; k--) {
    const b = block(7 * (k + 1), 7 * k);
    if (!b.length && !weeks.length) continue;
    weeks.push({ from: iso(L - (7 * (k + 1) - 1) * DAY), to: iso(L - 7 * k * DAY), ...tidy(sum(b)) });
  }
  const windows = { last7: tidy(sum(block(7, 0))), prev7: tidy(sum(block(14, 7))), last28: tidy(sum(block(28, 0))), prev28: tidy(sum(block(56, 28))) };
  const byPath = new Map();
  for (const r of rows) {
    const p = safePath(r.keys[1]);
    if (!byPath.has(p)) byPath.set(p, []);
    byPath.get(p).push(r);
  }
  const pages = [...byPath].map(([p, rs]) => ({
    path: p,
    last28: tidy(sum(rs.filter((r) => inRange(r, 28, 0)))),
    prev28: tidy(sum(rs.filter((r) => inRange(r, 56, 28)))),
  })).sort((a, b) => b.last28.impressions - a.last28.impressions || a.path.localeCompare(b.path));
  return { lastDate, weeks, windows, pages };
}

/** page × query rows → the per-path OP-11 view (flags + top 5 queries) and the lower-case query list (privacy guard). */
export function queries(rows, keywordMap) {
  if (!rows?.length) return { flags: {}, terms: [], rowCount: 0 };
  const flags = queryFlags(rows, keywordMap);
  const terms = [...new Set(rows.map((r) => String(r.keys[1] ?? '').toLowerCase().trim()).filter(Boolean))];
  return { flags, terms, rowCount: rows.length };
}

/** One-dimension rows (country, device) → [{ key, clicks, impressions }], largest first, at most `top`. */
export function breakdown(rows, top = 8) {
  return (rows ?? []).map((r) => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions }))
    .sort((a, b) => b.impressions - a.impressions || String(a.key).localeCompare(String(b.key))).slice(0, top);
}

/**
 * Pages whose impressions moved by at least `ratio` (up or down) between the previous and the last 28 days, with at
 * least `minImpressions` in the larger window → [{ path, direction }]. The signal names the page and the direction only.
 */
export function pageMoves(pages, { minImpressions = 30, ratio = 0.5 } = {}) {
  const out = [];
  for (const p of pages) {
    const a = p.prev28.impressions, b = p.last28.impressions;
    if (Math.max(a, b) < minImpressions) continue;
    if (a === 0 || Math.abs(b - a) / a >= ratio) out.push({ path: p.path, direction: b >= a ? 'up' : 'down' });
  }
  return out;
}

/** Flag keys (`<path>|<flag>`) of the OP-11 view: no numbers, safe for the state store. */
export const flagKeys = (flags) => Object.entries(flags).flatMap(([p, v]) => (v.flags ?? []).map((f) => `${p}|${f}`)).sort();

/**
 * The query strings a public file must not contain: multi-word queries of the private data that are not already public
 * in scripts/seo/keyword-map.json (its primary and related phrases are committed). A one-word query ("wordle") names
 * a game, not a search: refusing it would refuse every ticket about that game.
 */
export function privateTermsOf(terms, keywordMap = {}) {
  const pub = new Set(Object.values(keywordMap).flatMap((v) => [v.primary, ...(v.related ?? [])]).filter(Boolean).map((x) => x.toLowerCase().trim()));
  return terms.filter((q) => /\s/.test(q) && !pub.has(q));
}
