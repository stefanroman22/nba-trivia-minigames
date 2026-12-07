// Which agent has something to judge this week. Pure: the run's data in, the wake-up reasons out. A quiet week wakes
// nobody, so it costs no model usage at all: the scripts collect the data, file the next tickets in rank order and
// rewrite the owner's list. Reasons are plain text without traffic numbers (they reach the public log and state).
//   lead        (opus)   first run · nothing judged for leadMaxQuietWeeks · a page moved · a new Search Console flag ·
//                        a shipped ticket is due its measurement · a data source came alive · a decision changed ·
//                        a feedback spike · the backlog ran dry · the analyst found a problem · dispatch
//   analyst     (sonnet) a tracking ticket reached QA/Done and is not verified · the private query data is too large
//                        for the lead to read whole · dispatch
//   ads         (sonnet) first run · the readiness inputs changed · adsMaxIntervalDays since the last review · dispatch
//   strategist  (fable)  the traffic band changed and strategistMinIntervalDays passed · dispatch (--strategy on)
import { createHmac } from 'node:crypto';
import { cardsByTicket } from './filing.mjs';
import { flagKeys as gscFlagKeys, pageMoves } from './gsc.mjs';

const DAY = 86_400_000;
const daysSince = (iso, now) => (iso ? (now - Date.parse(iso)) / DAY : Infinity);
const day = (now) => new Date(now).toISOString().slice(0, 10);
const DONE_LIKE = ['QA', 'Done'];
/**
 * Page/flag keys, the traffic band and the readiness inputs are stored on the public branch as keyed hashes: which page
 * moved, which carries a flag and the band are derived from Search Analytics (private). The key is a secret the run
 * already holds (run.mjs hashKey: GOOGLE_SEO_CLIENT_SECRET, else DJANGO_SECRET_KEY), so the few possible values
 * cannot be tried by a reader of the branch. A new key (a rotated secret) makes every key look new once.
 */
export const keyHash = (k, key = 'marketing') => createHmac('sha256', String(key)).update(String(k)).digest('hex').slice(0, 16);
const DETAIL_PRIVATE = /^(page moved|new Search Console flag):/;
/** A reason as the public log and state may show it: page paths and flag names cut off. */
export const publicReason = (r) => (DETAIL_PRIVATE.test(r) ? r.replace(/:.*$/, '') : r);

/** Monthly visits proxy: the larger of the last 28 days' organic clicks and plays ÷ games per session. */
export function visitsProxy({ gsc, product }, { gamesPerSession = 2 } = {}) {
  const clicks = gsc?.trend?.windows?.last28?.clicks ?? 0;
  const plays = (product?.plays?.byGame ?? []).reduce((n, g) => n + (g.last28 ?? 0), 0);
  return Math.max(clicks, Math.round(plays / Math.max(1, gamesPerSession)));
}

/** The band index of a monthly visits proxy in `bands` (ascending lower bounds). */
export const bandOf = (v, bands) => bands.reduce((b, lo, i) => (v >= lo ? i : b), 0);

/**
 * → { lead: [], analyst: [], ads: [], strategist: [], verifyIds: [], measureIds: [], memory } where memory is the
 * state to keep if the run completes (the agents that actually ran stamp their own dates in run.mjs).
 * inputs: { now, memory, config (config.json), gsc: { trend, flags, rowCount } | null, product | null,
 * tickets, decisions (doc), cards (marketing cards), plan (filing plan) | null, sources: { gsc, product, events, board,
 * seo } booleans, dispatch: { lead, analyst, ads, strategy } booleans, readiness: object (ads planner inputs) }
 */
export function computeSignals(i) {
  const { now, config } = i;
  const h = (k) => keyHash(k, i.hashKey);
  const s = config.signals;
  const mem = i.memory;
  const next = structuredClone(mem);
  const out = { lead: [], analyst: [], ads: [], strategist: [], verifyIds: [], measureIds: [], memory: next };
  const cardOf = cardsByTicket(i.cards ?? []);

  // Lead
  if (i.dispatch?.lead) out.lead.push('dispatch');
  if (!mem.lastLead) out.lead.push('first run');
  else if (daysSince(mem.lastLead, now) >= s.leadMaxQuietWeeks * 7) out.lead.push(`no judgement for ${s.leadMaxQuietWeeks}+ weeks`);

  if (i.gsc?.trend) {
    const moves = pageMoves(i.gsc.trend.pages, s.pageChange).map((m) => `${m.path}|${m.direction}`).sort();
    const fresh = moves.filter((k) => !mem.moveKeys.includes(h(k)));
    if (fresh.length) out.lead.push(`page moved: ${fresh.slice(0, 5).join(', ')}`);
    next.moveKeys = moves.map(h);
  }
  if (i.gsc?.flags) {
    const keys = gscFlagKeys(i.gsc.flags);
    const fresh = keys.filter((k) => !mem.flagKeys.includes(h(k)));
    if (fresh.length) out.lead.push(`new Search Console flag: ${fresh.slice(0, 5).join(', ')}`);
    next.flagKeys = keys.map(h);
  }

  // Shipped tickets: the measurement clock starts the first run that sees the card Done.
  for (const t of i.tickets ?? []) {
    const c = cardOf.get(t.id);
    if (c?.status === 'Done' && !next.doneSeen[t.id]) next.doneSeen[t.id] = day(now);
    if (t.measure && next.doneSeen[t.id] && !mem.measured.includes(t.id) && daysSince(`${next.doneSeen[t.id]}T00:00:00Z`, now) >= s.measureAfterDays) out.measureIds.push(t.id);
  }
  if (out.measureIds.length) out.lead.push(`measurement due: ${out.measureIds.join(', ')}`);

  // `notion` was the board's key before the board moved to team-state (2026-12-07): the same source, not a new one
  const was = (k) => mem.sources[k] ?? (k === 'board' ? mem.sources.notion : undefined);
  const live = Object.entries(i.sources ?? {}).filter(([k, v]) => v && was(k) !== true && Object.keys(mem.sources).length).map(([k]) => k);
  if (live.length) out.lead.push(`data source live: ${live.join(', ')}`);
  next.sources = { ...(i.sources ?? {}) };

  const decided = Object.fromEntries((i.decisions?.decisions ?? []).map((d) => [d.id, d.status]));
  const changed = Object.entries(decided).filter(([id, st]) => mem.decisions[id] && mem.decisions[id] !== st).map(([id, st]) => `${id} ${st}`);
  if (changed.length) out.lead.push(`decision changed: ${changed.join(', ')}`);
  next.decisions = decided;

  if ((i.product?.feedback?.last7 ?? 0) >= s.feedbackWeekly) out.lead.push('feedback spike');

  const left = (i.plan?.entries ?? []).filter((e) => ['file', 'cap', 'waiting', 'owner'].includes(e.action)).length;
  const openCards = (i.cards ?? []).filter((c) => ['To Do', 'In progress'].includes(c.status)).length;
  if (i.plan && !left && !openCards) {
    next.backlogEmptySince ??= day(now);
    if (daysSince(next.backlogEmptySince, now) >= (s.leadBacklogEmptyWeeks - 1) * 7 && daysSince(mem.lastLead, now) >= 7) out.lead.push('backlog empty');
  } else next.backlogEmptySince = null;

  // Analyst
  if (i.dispatch?.analyst) out.analyst.push('dispatch');
  for (const t of i.tickets ?? []) {
    if (t.kind !== 'tracking' || mem.verified.includes(t.id)) continue;
    if (DONE_LIKE.includes(cardOf.get(t.id)?.status)) out.verifyIds.push(t.id);
  }
  if (out.verifyIds.length) out.analyst.push(`verify tracking: ${out.verifyIds.join(', ')}`);
  if (out.lead.length && (i.gsc?.rowCount ?? 0) > s.analystQueryRows) out.analyst.push('query data too large for the lead');

  // Ads planner
  const readinessFp = h(JSON.stringify(i.readiness ?? {}));
  if (i.dispatch?.ads) out.ads.push('dispatch');
  if (!mem.lastAds) out.ads.push('first review');
  else if (mem.readinessFp && mem.readinessFp !== readinessFp) out.ads.push('readiness inputs changed');
  else if (daysSince(mem.lastAds, now) >= s.adsMaxIntervalDays) out.ads.push(`${s.adsMaxIntervalDays} days since the last review`);
  next.readinessFp = readinessFp;

  // Strategist
  const band = bandOf(visitsProxy(i, config.ads), s.trafficBands);
  const prevBand = mem.trafficBand ? s.trafficBands.findIndex((_, j) => h(`band:${j}`) === mem.trafficBand) : -1;
  if (i.dispatch?.strategy) out.strategist.push('dispatch');
  else if (prevBand >= 0 && prevBand !== band && daysSince(mem.lastStrategy, now) >= s.strategistMinIntervalDays) {
    out.strategist.push(`traffic band ${prevBand < band ? 'up' : 'down'}`);
  }
  out.band = band;
  next.trafficBand = h(`band:${band}`);
  return out;
}

/**
 * The ads planner's inputs, without numbers: the traffic band, whether each ads/legal ticket has shipped (Done; the
 * moves in between are not worth a review) and the ads decisions' statuses. A change in any of them is worth a review;
 * a week of the same is not.
 */
export function readinessInputs({ band, tickets, cards, decisions }) {
  const cardOf = cardsByTicket(cards ?? []);
  const adsTickets = (tickets ?? []).filter((t) => ['ads', 'legal'].includes(t.kind)).map((t) => [t.id, cardOf.get(t.id)?.status === 'Done' ? 'shipped' : 'not shipped']);
  const adsDecisions = (decisions?.decisions ?? []).filter((d) => /\bads?\b|advert|placement/i.test(`${d.question} ${d.why ?? ''}`)).map((d) => [d.id, d.status]);
  return { band: String(band), tickets: Object.fromEntries(adsTickets), decisions: Object.fromEntries(adsDecisions) };
}
