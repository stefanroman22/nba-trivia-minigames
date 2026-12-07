// The daily smoke's decisions, pure (scripts/smoke/run.mjs does the I/O; tests: scripts/smoke/smoke.test.mjs).
//
// smoke.json on the checks state store: { lease, runs[], open: { <checkId>: { card, since, lastSeen, run } } }.
// `open` maps a failing check to the board ticket that carries it, so a failure that persists costs no model:
//   - a failing check whose card is still open (any status but Done), Done without a Commit (closed by hand: won't fix)
//     or Done with a Commit that has not reached origin/main yet (the fix is on its way) is KNOWN: no agent runs, the
//     open card gets one "seen again in run <id>" comment (none on a card in QA), exactly as board-push would decide;
//   - any other failing check (new, or its card is Done and its fix is on main: a regression) is UNKNOWN: the checker's
//     own agent (Logic triage / UI judges) turns its run into validated findings, board-push files or dedupes the card,
//     and the cards it names are recorded here;
//   - a check that passes again drops out of `open`, and its card gets "re-checked: passes again in smoke run <id>".

/** Failing / passing check ids of one run's results.json entries (setup projects and id-less tests ignored). */
export function checkOutcomes(results) {
  const failing = new Set(), seen = new Set();
  for (const r of results || []) {
    if (!r || !r.checkId || /^stack-/.test(String(r.project || ''))) continue;
    if (r.status === 'skipped') continue;
    seen.add(r.checkId);
    if (r.status === 'failed' || r.status === 'timedOut') failing.add(r.checkId);
  }
  return { failing: [...failing].sort(), passing: [...seen].filter((c) => !failing.has(c)).sort() };
}

/**
 * Split failing checks by what their recorded card says → { known: [{ check, card, why }], unknown: [check] }.
 * lookup(card) → { status, commit, onMain } (onMain: the commit is an ancestor of origin/main); a throw = unknown
 * (the agents and board-push decide then: never a skipped failure because the board did not answer).
 */
export function classifyFailures(failing, open, lookup) {
  const known = [], unknown = [];
  const cache = new Map();
  for (const check of failing) {
    const card = open?.[check]?.card;
    if (!card) { unknown.push(check); continue; }
    if (!cache.has(card)) { try { cache.set(card, lookup(card)); } catch { cache.set(card, null); } }
    const c = cache.get(card);
    if (!c) unknown.push(check);
    else if (c.status !== 'Done') known.push({ check, card, why: 'open', status: c.status });
    else if (!c.commit) known.push({ check, card, why: 'byHand', status: c.status });
    else if (!c.onMain) known.push({ check, card, why: 'pending', status: c.status });
    else unknown.push(check); // Done and shipped: a regression, board-push makes the new card
  }
  return { known, unknown };
}

/** The check ids a finding is about: evidence.checkId and its acceptance criteria ({ id } UI, { lc } Logic). */
export function checksOfFinding(f) {
  const out = new Set();
  if (f?.evidence?.checkId) out.add(f.evidence.checkId);
  for (const a of Array.isArray(f?.acceptance) ? f.acceptance : []) {
    if (a && typeof a.id === 'string') out.add(a.id);
    if (a && typeof a.lc === 'string') out.add(a.lc);
  }
  return [...out];
}

/**
 * check → card for what one run pushed: findings (findings.json of the run, with id and fingerprint), the cards ledger
 * after board-push / check-bugs ({ <fp | check-bug|key>: { card, run, id } }), and the run's check-bug entries
 * (with their ledger key, `bugKey(e)`). Only ledger entries written for this run count; 'DRY' cards never do.
 */
export function cardsOfRun({ runId, findings = [], ledger = {}, bugs = [], bugKey = null }) {
  const out = {};
  const real = (e) => e && e.run === runId && e.card && e.card !== 'DRY';
  for (const f of findings) {
    const fps = [f.fingerprint, ...(f.mergedFingerprints || [])].filter(Boolean);
    const e = fps.map((fp) => ledger[fp]).find(real);
    if (!e) continue;
    for (const c of checksOfFinding(f)) out[c] ||= e.card;
  }
  if (bugKey) {
    for (const b of bugs) {
      const e = ledger[`check-bug|${bugKey(b)}`];
      if (!real(e)) continue;
      for (const c of Array.isArray(b.checks) ? b.checks : []) out[c] ||= e.card;
    }
  }
  return out;
}

/**
 * The next `open` map → { open, cleared: [{ check, card }] }.
 *   ran: every check id this run ran (a check not run keeps its entry); failing: the failing ones;
 *   carded: { check: card } from this run's push (cardsOfRun). A failing check keeps (or gets) its card and lastSeen;
 *   a passing one is cleared. A failing check with no card stays without one (the next failing run asks the agents again).
 */
export function nextOpen(open = {}, { ran = [], failing = [], carded = {}, runId, now = Date.now() }) {
  const at = new Date(now).toISOString();
  const next = { ...open };
  const cleared = [];
  const fail = new Set(failing);
  for (const check of ran) {
    if (fail.has(check)) {
      const prev = next[check];
      const card = carded[check] || prev?.card || null;
      if (card) next[check] = { card, since: prev && prev.card === card ? prev.since : at, lastSeen: at, run: runId };
    } else if (next[check]) {
      cleared.push({ check, card: next[check].card });
      delete next[check];
    }
  }
  return { open: next, cleared };
}

/** Cards → the checks of each, for one comment per card: [{ card, checks }] in first-seen order. */
export function byCard(items) {
  const m = new Map();
  for (const { check, card } of items) {
    if (!card) continue;
    if (!m.has(card)) m.set(card, []);
    m.get(card).push(check);
  }
  return [...m].map(([card, checks]) => ({ card, checks }));
}

/** Run directory names to delete under <smoke home>/runs: all but the newest `keep` per checker (ids only). */
export function runsToPrune(names, keep = 7) {
  const isRun = (n) => /^\d{8}-\d{4}(x|-[a-z]+)?$/.test(n);
  const groups = { logic: [], ui: [] };
  for (const n of names.filter(isRun)) groups[/-logic$/.test(n) ? 'logic' : 'ui'].push(n);
  return Object.values(groups).flatMap((g) => g.sort().reverse().slice(keep));
}

/** One line per fact for $GITHUB_STEP_SUMMARY / the log (no card titles: the repo and its logs are public). */
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The run record of a smoke run (docs/team/BOARD.md, division testers): { status, summary, counts, items }. Pure; check
 * ids and ticket ids only (the record is public). status: failed when a checker could not run (infra, an abort), partial
 * when failures stayed without a ticket (agents off or unfinished, a push error), else ok (failures with a ticket are
 * the smoke doing its job).
 */
export function recordOf(s) {
  const failing = [...new Set(['logic', 'ui'].flatMap((k) => s.checkers?.[k]?.failing || []))];
  const filed = Object.values(s.cards || {}).reduce((a, c) => a + (c.new || 0) + (c.regression || 0), 0);
  const known = (s.known || []).length;
  const cleared = (s.cleared || []).length;
  const infra = (s.notes || []).some((n) => /infra exit|no failing check in results|aborted/.test(String(n)));
  const status = s.status === 'ok' ? 'ok' : infra ? 'failed' : 'partial';
  let summary;
  if (status === 'failed') summary = 'The daily smoke test could not finish because a checker did not run; the next trigger today tries again.';
  else if (!failing.length) summary = 'The daily smoke test passed every basic check on the live code (games, login and profile, a two-player match, the API).';
  else {
    const parts = [];
    if (known) parts.push(`${plural(known, 'already has', 'already have')} a ticket`);
    if (filed) parts.push(`${plural(filed, 'new ticket')} ${filed === 1 ? 'was' : 'were'} filed`);
    summary = `The daily smoke test found ${plural(failing.length, 'failing check')}${parts.length ? `: ${parts.join(' and ')}` : ''}${status === 'partial' ? ', but some failures could not be turned into tickets' : ''}.`;
  }
  if (cleared) summary = `${summary.slice(0, -1)}; ${plural(cleared, 'check')} that failed before ${cleared === 1 ? 'passes' : 'pass'} again.`;
  const cardOf = new Map((s.known || []).map((k) => [k.check, k.card]));
  const items = [
    ...failing.map((c) => ({ title: c, result: 'failed', ref: cardOf.get(c) || '' })),
    ...(s.cleared || []).map((c) => ({ title: c.check, result: 'passed', ref: c.card || '' })),
  ];
  return { status, summary, counts: { failing: failing.length, filed, known, passingAgain: cleared }, items };
}

export function summaryLines(s) {
  const lines = [`smoke ${s.status} · run ${s.holder} · period from ${s.period || '-'} · ${s.minutes ?? '?'} min`];
  for (const k of ['logic', 'ui']) {
    const c = s.checkers?.[k];
    if (!c) continue;
    const what = c.failing?.length ? ` · failing ${c.failing.join(', ')}` : c.code === 0 ? ' · all passed' : ' · no check results';
    lines.push(`${k}: run ${c.id || '-'} exit ${c.code}${what}`);
  }
  if (s.known?.length) lines.push(`known (no agent): ${s.known.map((k) => `${k.check} → card ${k.card} (${k.why})`).join('; ')}`);
  if (s.agents?.length) lines.push(`agents (${s.agentModel}): ${s.agents.join('; ')}`);
  if (s.cards) lines.push(`cards: ${Object.entries(s.cards).map(([k, v]) => `${k} ${v.new} new · ${v.regression} regression · ${v.skipped} skipped · ${v.errors} error(s)`).join(' | ')}`);
  if (s.cleared?.length) lines.push(`re-checked, pass again: ${s.cleared.map((c) => `${c.check} (card ${c.card})`).join(', ')}`);
  for (const n of s.notes || []) lines.push(`note: ${n}`);
  return lines;
}
