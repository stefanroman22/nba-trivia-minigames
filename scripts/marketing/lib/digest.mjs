// The week's two texts.
//   digest.md   PRIVATE, <runDir>/digest.md: every number the agents judge from (Search Console, product data) in one
//               file, so an agent reads one prepared page instead of exploring. Never uploaded, logged or committed.
//   report      PUBLIC, docs/marketing/reports/<date>.md: what ran, why, what was filed and what waits for the owner.
//               No traffic number and no query: the repo is public. The owner agent's direction review reads it.
import { publicReason } from './signals.mjs';
import { privacyErrors } from './tickets.mjs';

const n = (v) => (v === null || v === undefined ? '–' : String(v));
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 1000) / 10} %`);
const table = (head, rows) => (rows.length ? [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(n).join(' | ')} |`)].join('\n') : '- none');
const win = (w) => (w ? [w.clicks, w.impressions, w.ctr === null ? '–' : `${w.ctr} %`, w.position] : ['–', '–', '–', '–']);

/** The private digest (markdown). Missing sources are named with the reason, never silently left out. */
export function privateDigest(x) {
  const L = [];
  L.push(`# Marketing digest ${x.runId}`, '', `PRIVATE: Search Console and product numbers. Never copy a number or a query from this file into a ticket, docs/marketing/, a log or the run record: private evidence goes to <runDir>/evidence/<ticket id>.md only.`, '');
  L.push(`Generated ${new Date(x.now).toISOString()} · week from ${new Date(x.weekStart).toISOString().slice(0, 10)} · site ${x.site}`, '');
  L.push('## Sources', '', ...Object.entries(x.sources).map(([k, v]) => `- ${k}: ${v.ok ? 'ok' : 'missing'}${v.note ? ` (${v.note})` : ''}`), '');
  L.push('## Why agents run this week', '');
  for (const role of ['analyst', 'lead', 'ads', 'strategist']) L.push(`- ${role}: ${x.signals[role].length ? x.signals[role].join('; ') : 'not needed'}`);
  if (x.signals.measureIds.length) L.push(`- measurement due: ${x.signals.measureIds.join(', ')}`);
  if (x.signals.verifyIds.length) L.push(`- tracking to verify: ${x.signals.verifyIds.join(', ')}`);
  L.push('');

  const g = x.gsc;
  L.push('## Search Console', '');
  if (!g) L.push('- not available this run (see Sources)', '');
  else {
    L.push(`Data through ${n(g.trend.lastDate)} (final data lags 2-3 days). Windows end on that day.`, '');
    L.push(table(['window', 'clicks', 'impressions', 'CTR', 'avg position'], ['last7', 'prev7', 'last28', 'prev28'].map((k) => [k, ...win(g.trend.windows?.[k])])), '');
    L.push('### Weekly (7-day blocks)', '', table(['from', 'to', 'clicks', 'impressions', 'CTR', 'avg position'], g.trend.weeks.map((w) => [w.from, w.to, ...win(w)])), '');
    L.push('### Pages (last 28 days vs the 28 before)', '', table(['path', 'clicks', 'impr.', 'CTR', 'pos.', 'prev clicks', 'prev impr.'], g.trend.pages.slice(0, 30).map((p) => [p.path, ...win(p.last28), p.prev28.clicks, p.prev28.impressions])), '');
    L.push(`### Queries by page (${g.queryDays ?? 90} days, ${n(g.rowCount)} page × query rows)`, '');
    const flagged = Object.entries(g.flags ?? {});
    if (!flagged.length) L.push('- no query rows');
    for (const [p, v] of flagged) {
      L.push(`- ${p}: flags ${v.flags.length ? v.flags.join(', ') : 'none'} · primary ${v.primary ?? '(no keyword-map entry)'} · ${v.impressions} impr. · ${v.clicks} clicks · pos. ${Math.round(v.position * 10) / 10}`);
      for (const q of v.queries) L.push(`  - "${q.query}" ${q.impressions} impr. · ${q.clicks} clicks · pos. ${Math.round(q.position * 10) / 10}`);
    }
    L.push('');
    if (g.queriesFile) L.push(`All page × query rows: ${g.queriesFile} (read it only when the brief above is not enough).`, '');
    L.push('### Country and device (28 days)', '', table(['country', 'clicks', 'impressions'], (g.country ?? []).map((r) => [r.key, r.clicks, r.impressions])), '', table(['device', 'clicks', 'impressions'], (g.device ?? []).map((r) => [r.key, r.clicks, r.impressions])), '');
  }

  L.push('## SEO agent (its ledger and owner list)', '');
  const s = x.seo;
  L.push(s ? `- ${s.urls} indexable URLs · ${s.indexed} indexed · ${s.notIndexed} not indexed · ${s.auditFailing} with audit failures · last run ${n(s.lastRunAt)} (${n(s.lastRunStatus)}) · ${s.ownerActionsDoNow} owner action(s) to do` : '- not available', '');

  L.push('## Product (the database)', '');
  const p = x.product;
  if (!p) L.push('- not available this run (see Sources)', '');
  else {
    L.push(`Source ${p.source}. Staff accounts excluded (${n(p.excluded?.staffAccounts)}). Weeks are Monday-based UTC; the last one is the week in progress.`, '');
    L.push(table(['week', 'plays', 'guest plays', 'signed-in players', 'active players', 'signups', 'Google signups'], p.weeks.map((w, i) => [w, p.plays.perWeek[i], p.plays.guestPerWeek[i], p.plays.signedInPlayersPerWeek[i], p.activePlayersPerWeek[i], p.signups.perWeek[i], p.signups.googlePerWeek[i]])), '');
    L.push('### Plays by game (complete days)', '', table(['game', 'last7', 'prev7', 'last28', 'prev28'], p.plays.byGame.map((r) => [r.game, r.last7, r.prev7, r.last28, r.prev28])), '');
    L.push(table(['mode', 'last7', 'prev7', 'last28', 'prev28'], Object.entries(p.plays.byMode).map(([k, r]) => [k, r.last7, r.prev7, r.last28, r.prev28])), '');
    L.push(`Daily games: ${Object.entries(p.plays.daily).map(([k, r]) => `${k} last7 ${r.last7} / prev7 ${r.prev7}`).join(' · ')}`, '');
    const r = p.retention;
    L.push(`Retention (signed-in players first seen ${r.cohortFrom}..${r.cohortTo}, ${r.cohort} players): D1 ${pct(r.d1)} · D7 ${pct(r.d7)} · week 1 ${pct(r.week1)}`, '');
    const f = p.feedback;
    L.push(`Feedback: ${f.last7} last 7 days · ${f.last28} last 28 · average rating ${n(f.ratingAvg28)} · ${f.open} open (messages are not read by this team). Question reports, 28 days: ${p.reports.last28}${p.reports.byGame.length ? ` (${p.reports.byGame.map((b) => `${b.game} ${b.n}`).join(', ')})` : ''}.`, '');
    if (p.events) {
      L.push(`### First-party events (table ${p.events.table})`, '');
      for (const k of ['last7', 'last28']) {
        const e = p.events[k];
        L.push(`- ${k}: ${e.sessions} sessions · ${e.events} events · activation ${pct(e.activation)} · games/session ${n(e.gamesPerSession)} · share rate ${pct(e.shareRate)} · viral return ${pct(e.viralReturn)} · signup conversion ${pct(e.signupConversion)}`);
      }
      L.push('');
    } else L.push('First-party events: not live yet (the analytics_event table does not exist).', '');
  }

  L.push('## Tickets and the board', '');
  L.push(table(['rank', 'ticket', 'gate', 'this week', 'why'], (x.plan?.entries ?? []).map((e) => [e.rank, e.id, e.gate, e.action, e.why])), '');
  if (x.invalid?.length) L.push(...x.invalid.map((m) => `- invalid: ${m}`), '');
  L.push(`Caps: ${x.caps.cardsPerWeek} new cards a week, ${x.caps.openMax} open at once · filed this week ${x.plan?.filedThisWeek ?? '–'} · open ${x.plan?.open ?? '–'}.`, '');
  L.push('## Owner decisions', '', ...(x.decisions.decisions.length ? x.decisions.decisions.map((d) => `- ${d.id} ${d.status}: ${d.question}`) : ['- none']), '');
  return L.join('\n');
}

/**
 * The public weekly report (markdown, number-free). `lead`: the lead's public summary lines (plan.json `summary`),
 * already checked by publicLines(). → text
 */
export function publicReport(x) {
  const L = [];
  const date = new Date(x.now).toISOString().slice(0, 10);
  L.push(`# Marketing week ${date}`, '');
  L.push(`Run \`${x.runId}\`. Written by \`scripts/marketing/run.mjs\` (docs/marketing/README.md). No traffic numbers or search queries here: the repo is public; they stay in the run's private digest and the Notion card bodies.`, '');
  L.push('## Data', '', ...Object.entries(x.sources).map(([k, v]) => `- ${k}: ${v.ok ? 'read' : `missing${v.publicNote ? ` (${v.publicNote})` : ''}`}`), '');
  L.push('## Who worked', '');
  for (const role of ['analyst', 'lead', 'ads', 'strategist']) {
    const why = x.signals[role].map(publicReason);
    const res = x.agents?.[role];
    L.push(`- ${role}: ${why.length ? `${res ?? 'did not run'} (${why.join('; ')})` : 'not needed'}`);
  }
  L.push('');
  if (x.lead?.length) L.push('## The lead\'s summary', '', ...x.lead.map((l) => `- ${l}`), '');
  L.push('## Tickets', '');
  const by = (a) => (x.plan?.entries ?? []).filter((e) => e.action === a);
  const filed = x.filed ?? [];
  L.push(`- filed this run: ${filed.length ? filed.map((f) => `${f.id}${f.action === 'dry' ? ' (dry run)' : f.action === 'error' ? ' (failed)' : ''}`).join(', ') : 'none'}`);
  const filedIds = new Set(filed.filter((f) => f.action === 'card').map((f) => f.id));
  const unfiled = by('file').filter((e) => !filedIds.has(e.id));
  if (unfiled.length) L.push(`- ready, not filed this run: ${unfiled.map((e) => e.id).join(', ')}`);
  L.push(`- on the board: ${by('on-board').map((e) => `${e.id} (${e.why})`).join(', ') || 'none'}`);
  L.push(`- next when the cap allows: ${by('cap').map((e) => e.id).join(', ') || 'none'}`);
  L.push(`- waiting on another ticket: ${by('waiting').map((e) => `${e.id} (${e.why})`).join(', ') || 'none'}`);
  L.push(`- waiting on the owner: ${by('owner').map((e) => `${e.id} (${e.decisions.join(', ')})`).join(', ') || 'none'}`);
  if (by('declined').length) L.push(`- declined by the owner: ${by('declined').map((e) => e.id).join(', ')}`);
  if (by('invalid').length) L.push(`- invalid, not filed: ${by('invalid').map((e) => e.id).join(', ')}`);
  L.push('', `Open decisions: ${x.decisions.decisions.filter((d) => d.status === 'open').map((d) => d.id).join(', ') || 'none'} (docs/marketing/owner-decisions.md).`, '');
  return L.join('\n');
}

/** The lead's public summary lines that may go into the report: at most 6, short, and none failing the privacy check. */
export function publicLines(lines, privateTerms = []) {
  const ok = [], dropped = [];
  for (const l of (Array.isArray(lines) ? lines : []).slice(0, 6)) {
    const t = String(l ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!t) continue;
    (privacyErrors(t, privateTerms).length || /\d{3,}/.test(t) ? dropped : ok).push(t);
  }
  return { ok, dropped: dropped.length };
}

const count = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const ROLE_WORDS = { analyst: 'the analyst', lead: 'the growth lead', ads: 'the ads planner', strategist: 'the strategist' };

/**
 * The run record (docs/team/BOARD.md, division marketing): { status, summary, counts, items }. Public: counts and ticket
 * titles only, never a number from Search Console or the product. `failures`: the run's failure lines; `finished`:
 * false when it stopped before its status line.
 */
export function runRecordOf({ filed = [], newDecisions = [], openDecisions = 0, agents = {}, failures = [], finished = true }) {
  const tickets = filed.filter((f) => f.action === 'card');
  const items = tickets.map((f) => ({ title: f.title || f.id, result: 'filed', ref: f.cardId }));
  const counts = { filed: tickets.length, newDecisions: newDecisions.length, openDecisions };
  if (!finished) return { status: 'failed', summary: 'The weekly marketing run stopped with an error before it finished; the next trigger this week tries again.', counts, items };
  const judged = Object.entries(agents).filter(([, v]) => v === 'ran').map(([k]) => ROLE_WORDS[k] || k);
  const missed = Object.entries(agents).filter(([, v]) => v && v !== 'ran' && !/^off/.test(v)).map(([k]) => ROLE_WORDS[k] || k);
  const parts = [judged.length ? `${judged.join(' and ')} reviewed the week` : 'nothing new needed a review'];
  parts.push(tickets.length ? `${count(tickets.length, 'new ticket')} went to the pipeline` : 'no ticket was filed');
  if (newDecisions.length) parts.push(`${count(newDecisions.length, 'new question')} ${newDecisions.length === 1 ? 'is' : 'are'} in your inbox`);
  let summary = `In the weekly marketing run ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  if (openDecisions) summary += `; ${count(openDecisions, 'decision')} in docs/marketing/owner-decisions.md still ${openDecisions === 1 ? 'waits' : 'wait'} for you`;
  if (missed.length) summary += `; ${missed.join(' and ')} did not finish`;
  if (failures.length) summary += `; ${count(failures.length, 'step')} failed (see the run log)`;
  return { status: failures.length || missed.length ? 'partial' : 'ok', summary: `${summary}.`, counts, items };
}

/** The inbox item for a decision the run proposed (public: the decision's own text, already privacy-screened). */
export function decisionItem(d, { repo = 'stefanroman22/nba-trivia-minigames' } = {}) {
  return {
    kind: 'decision', division: 'marketing', ticket: null,
    title: `Marketing ${d.id}: ${String(d.question).slice(0, 180)}`,
    why: `${String(d.why || '').slice(0, 380)} Cost: ${d.cost || 'none'}. Answer yes or no here; the next weekly marketing run records it in docs/marketing/decisions.json and files what it releases.`,
    look: `https://github.com/${repo}/blob/dev/docs/marketing/owner-decisions.md`,
  };
}

/** The one console/log line of a run (public). */
export function statusLine(x) {
  const ran = Object.entries(x.agents ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`);
  const filed = (x.filed ?? []).filter((f) => f.action === 'card').length;
  return `marketing ${x.runId}: sources ${Object.entries(x.sources).map(([k, v]) => `${k}${v.ok ? '' : ' missing'}`).join(', ')} · agents ${ran.length ? ran.join(', ') : 'none needed'} · ${filed} card(s) filed · ${x.openDecisions} open decision(s)`;
}
