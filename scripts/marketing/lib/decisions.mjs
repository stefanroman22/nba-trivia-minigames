// The owner's decisions: docs/marketing/decisions.json, the single record of what Stefan approved or declined for the
// marketing team. The owner changes a status himself, or tells a session ("approve D5"), which edits the file and
// commits it (that message is his ask to push it to dev), or answers the decision's item in his inbox, which the
// weekly run applies (applyAnswers). Scripts add new `open` decisions the growth lead proposes (mergeProposed) and
// record his own verdict; they never approve anything themselves.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DECISION_RE } from './tickets.mjs';

export const STATUSES = ['open', 'approved', 'declined'];

export function readDecisions(file) {
  if (!existsSync(file)) return { decisions: [] };
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  return { ...doc, decisions: Array.isArray(doc.decisions) ? doc.decisions : [] };
}

export function writeDecisions(file, doc) {
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

export function validateDecisions(doc) {
  const e = [];
  const seen = new Set();
  for (const [i, d] of doc.decisions.entries()) {
    const at = `decisions[${i}]${d?.id ? ` ${d.id}` : ''}`;
    if (!DECISION_RE.test(String(d?.id ?? ''))) e.push(`${at}: id must look like D5`);
    if (seen.has(d?.id)) e.push(`${at}: duplicate id`);
    seen.add(d?.id);
    if (!d?.question) e.push(`${at}: question required`);
    if (!STATUSES.includes(d?.status)) e.push(`${at}: status must be ${STATUSES.join(', ')}`);
    if (d?.status !== 'open' && !/^\d{4}-\d{2}-\d{2}$/.test(String(d?.answeredOn ?? ''))) e.push(`${at}: an answered decision needs answeredOn YYYY-MM-DD`);
  }
  return e;
}

/** A ticket's gate against the decisions → 'pass' | 'open' | 'declined' (an unknown decision id counts as open). */
export function gateOf(ticket, doc) {
  if (ticket.gate !== 'owner') return 'pass';
  const by = new Map(doc.decisions.map((d) => [d.id, d]));
  const st = ticket.decisions.map((id) => by.get(id)?.status ?? 'open');
  if (st.includes('declined')) return 'declined';
  return st.every((s) => s === 'approved') ? 'pass' : 'open';
}

/**
 * New decisions the growth lead proposes (plan.json `decisions`: [{ id?, question, why, cost }]) → appended as `open`,
 * under the proposed id when it is free, else the next free one; a proposal whose question is already recorded is
 * dropped. → { doc, added: [ids] }
 */
export function mergeProposed(doc, proposals = [], { today }) {
  const out = structuredClone(doc);
  const known = new Set(out.decisions.map((d) => String(d.question).trim().toLowerCase()));
  const used = new Set(out.decisions.map((d) => d.id));
  let n = Math.max(0, ...out.decisions.map((d) => Number(String(d.id).slice(1)) || 0));
  const added = [];
  for (const p of proposals) {
    const q = String(p?.question ?? '').trim();
    if (!q || known.has(q.toLowerCase())) continue;
    known.add(q.toLowerCase());
    // The lead names the id its new ticket's `decision:` uses; a taken or malformed id gets the next free one.
    const id = DECISION_RE.test(String(p.id ?? '')) && !used.has(p.id) ? p.id : `D${++n}`;
    used.add(id);
    n = Math.max(n, Number(id.slice(1)));
    out.decisions.push({ id, question: q, why: String(p.why ?? ''), cost: String(p.cost ?? 'none'), status: 'open', answeredOn: null, proposedOn: today, note: '' });
    added.push(id);
  }
  return { doc: out, added };
}

const ANSWER_ID_RE = /^Marketing (D\d+):/;
const NO_RE = /^\s*(no|nope|decline|declined|reject|rejected|drop it|drop|not now|do not|don't)\b/i;

/**
 * The owner's answers to the decision items in his inbox (`notify.mjs decisions --division marketing --peek`:
 * [{ title: "Marketing D5: …", decision, note, at }]) applied to the file. Only an explicit verdict changes a status:
 * `approved` approves; `dropped`, or an answer that opens with a no, declines. Any other answer (a condition, a question back) leaves
 * the decision open with his words in `note`, for a session to settle. Only `open` decisions change, so reading the
 * same answers again changes nothing. → { doc, applied: [{ id, status }], unclear: [ids] }
 */
export function applyAnswers(doc, answers = []) {
  const out = structuredClone(doc);
  const by = new Map(out.decisions.map((d) => [d.id, d]));
  const applied = [], unclear = [];
  for (const a of [...answers].sort((x, y) => String(x?.at ?? '').localeCompare(String(y?.at ?? '')))) {
    const id = ANSWER_ID_RE.exec(String(a?.title ?? ''))?.[1];
    const d = id ? by.get(id) : null;
    if (!d || d.status !== 'open') continue;
    const words = String(a.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const status = a.decision === 'approved' ? 'approved' : a.decision === 'dropped' || NO_RE.test(words) ? 'declined' : null;
    if (!status) {
      const note = words ? `Owner answered ${String(a.at ?? '').slice(0, 10)}: ${words}` : '';
      if (note && d.note !== note) { d.note = note; unclear.push(id); }
      continue;
    }
    d.status = status;
    d.answeredOn = /^\d{4}-\d{2}-\d{2}/.test(String(a.at ?? '')) ? String(a.at).slice(0, 10) : new Date().toISOString().slice(0, 10);
    if (words) d.note = words;
    applied.push({ id, status });
  }
  return { doc: out, applied, unclear };
}

/** The status of every decision, for the run state (a change since the last run is a signal). */
export const snapshot = (doc) => Object.fromEntries(doc.decisions.map((d) => [d.id, d.status]));
