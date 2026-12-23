// The emergency record: release-recovery.json on the checks-state branch. One emergency at a time; the store's
// compare-and-set push (check-core/lib/state-store.mjs `update`) decides who opened it when two runs start together.
//   { version: 1, open: Emergency | null, history: Emergency[] }   history: newest first
//   Emergency = { id, checks: [ids], family, stopsPlayers, release: { base, head, lastGood, commits: [{ sha, subject }],
//     ownerOnly: [rule ids] }, startedAt, restore: { status: done|refused|failed|skipped, why, commit, reapply, devMerge,
//     relayChanged, at } | null, ticket, attempts: [{ n, startedAt, fixHead, result: pending|green|failed|held }],
//     closedAt, outcome: fixed|stopped|held|null }
import { readStore, update } from '../../check-core/lib/state-store.mjs';
import { HISTORY_KEPT, MAX_ATTEMPTS } from '../config.mjs';

export const FILE = 'release-recovery.json';
export const empty = () => ({ version: 1, open: null, history: [] });

const attempt = (n, startedAt, result = 'pending') => ({ n, startedAt, fixHead: null, result });
const withOpen = (doc, change) => (doc.open ? { ...doc, open: { ...doc.open, ...change(doc.open) } } : { refused: 'no emergency is running' });
const last = (em) => em.attempts[em.attempts.length - 1];

export function newEmergency({ checks, family, stopsPlayers, release, now }) {
  const id = `em-${now.replace(/\D/g, '').slice(0, 12)}-${checks[0].toLowerCase()}`;
  // a release that touched an owner-only surface: its fix is built and then waits for the owner
  const first = attempt(1, now, release.ownerOnly.length ? 'held' : 'pending');
  return { id, checks, family, stopsPlayers, release, startedAt: now, restore: null, ticket: null, attempts: [first], closedAt: null, outcome: null };
}

export const open = (doc, emergency) => (doc.open ? { refused: `emergency ${doc.open.id} is running` } : { ...doc, open: emergency });
export const setRestore = (doc, restore) => withOpen(doc, () => ({ restore }));
export const setTicket = (doc, ticket) => withOpen(doc, () => ({ ticket }));

/** The outcome of the newest attempt. An attempt that already has a verdict is never counted twice. */
export function attemptResult(doc, { fixHead, result }) {
  if (doc.open && ['green', 'failed'].includes(last(doc.open).result)) return { refused: `attempt ${last(doc.open).n} already ended ${last(doc.open).result}` };
  return withOpen(doc, (em) => ({ attempts: [...em.attempts.slice(0, -1), { ...last(em), fixHead, result }] }));
}

export function nextAttempt(doc, now) {
  if (doc.open && doc.open.attempts.length >= MAX_ATTEMPTS) return { refused: `${MAX_ATTEMPTS} fixes were tried` };
  return withOpen(doc, (em) => ({ attempts: [...em.attempts, attempt(em.attempts.length + 1, now, em.release.ownerOnly.length ? 'held' : 'pending')] }));
}

export function close(doc, outcome, now) {
  if (!doc.open) return { refused: 'no emergency is running' };
  return { ...doc, open: null, history: [{ ...doc.open, closedAt: now, outcome }, ...doc.history].slice(0, HISTORY_KEPT) };
}

/** The emergency this release is a fix of, for this check: one of its fix heads is in the range. Else null. */
export const ownFixRelease = (doc, id, rangeShas) => [doc.open, ...doc.history]
  .find((em) => em && em.checks.includes(id) && em.attempts.some((a) => a.fixHead && rangeShas.includes(a.fixHead))) ?? null;

/** A fix that was green and then failed after its own release: the same emergency goes on, its attempt now failed. */
export function reopenFailed(doc, emergencyId, fixHead) {
  if (doc.open) return { refused: `emergency ${doc.open.id} is running` };
  const em = doc.history.find((e) => e.id === emergencyId);
  if (!em || em.outcome !== 'fixed') return { refused: `emergency ${emergencyId} ended ${em?.outcome ?? 'long ago'}` };
  const attempts = em.attempts.map((a) => (a.fixHead === fixHead ? { ...a, result: 'failed' } : a));
  return { ...doc, open: { ...em, attempts, closedAt: null, outcome: null }, history: doc.history.filter((e) => e !== em) };
}

function parse(files) {
  if (files[FILE] === undefined) return empty();
  const doc = JSON.parse(String(files[FILE])); // a damaged record throws: never read it as "no emergency"
  if (doc?.version !== 1 || !Array.isArray(doc.history)) throw new Error(`${FILE} is not a version 1 record`);
  return doc;
}

export const read = (git) => parse(readStore(git).files);

/** One compare-and-set write: mutate(doc) → the new document or { refused }. → what mutate returned for the winning write. */
export function write(git, mutate, message = 'release-recovery') {
  return update(git, (files) => {
    const next = mutate(parse(files));
    if (next.refused) return { result: next };
    return { files: { ...files, [FILE]: `${JSON.stringify(next, null, 2)}\n` }, message: `checks-state: ${message}`, result: next };
  }).result;
}
