// The marketing team's durable state: marketing/state.json on the branch checks-state (the checks' store, written only
// through scripts/check-core/lib/state-store.mjs: fast-forward pushes, never force). The branch is PUBLIC, so the file
// holds dates, ids, flag keys and fingerprints only: never a Search Console or product number, never a query string.
// History is recomputed every run from Search Console (16 months kept by Google) and the database, so nothing numeric
// needs remembering.
//   { lease, runs: [{ holder, startedAt, endedAt, status, summary }], memory: {
//       lastLead, lastAnalyst, lastAds, lastStrategy        ISO dates of the agents' last successful runs
//       flagKeys: ['<path>|<flag>']                         Search Console flags already shown to the lead
//       moveKeys: ['<path>|up|down']                        page moves already shown to the lead
//       sources: { gsc, product, events, notion, seo }      true when the source answered last run
//       decisions: { D1: 'open', ... }                      the decisions' statuses last run (a change wakes the lead)
//       doneSeen: { '<ticket id>': 'YYYY-MM-DD' }           first run that saw the ticket's card Done (measurement clock)
//       measured: [ids], verified: [ids]                    tickets the lead measured / the analyst verified
//       trafficBand, readinessFp                            the strategist's and the ads planner's wake-up keys
//       backlogEmptySince                                   first run with nothing left to file
//   } }
// The week (the period a run belongs to) starts Monday 00:00 Europe/Paris (seo ledger lastMondayMidnight).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { periodStatus, planLines, planPeriod } from '../../check-core/lib/period.mjs';
import { acquirePeriodLease, readPeriodDoc, releasePeriodLease } from '../../check-core/lib/state-store.mjs';
import { lastMondayMidnight } from '../../seo/lib/ledger.mjs';

export const STATE_FILE = 'marketing/state.json';
export const LEASE_TTL_MIN = 150; // longer than the job's 120 min limit
export const weekStart = (now) => lastMondayMidnight(now);

export const emptyMemory = () => ({
  lastLead: null, lastAnalyst: null, lastAds: null, lastStrategy: null, flagKeys: [], moveKeys: [], sources: {},
  decisions: {}, doneSeen: {}, measured: [], verified: [], trafficBand: null, readinessFp: null, backlogEmptySince: null,
});

/** The store's files → { lease, runs, memory } (memory filled with defaults). */
export function readState(files) {
  const doc = readPeriodDoc(files, STATE_FILE);
  return { ...doc, memory: { ...emptyMemory(), ...(doc.memory ?? {}) } };
}

/** What a run starting now would find → { status: 'free'|'busy'|'done', ... } (one ok run per Paris week). */
export function runStatus(doc, { now = Date.now(), holder = null, force = false } = {}) {
  return periodStatus({ slot: weekStart(now), now, runs: doc.runs, lease: doc.lease, holder, force });
}

/** The gate of the workflow: `doc` null when the store could not be read (then the run's own lease decides). */
export const gatePlan = ({ event, now = Date.now(), doc = null, force = false }) =>
  planPeriod({ event, now, latestSlot: weekStart, doc, force });
export { planLines };

/** Memory without anything that looks like a number of traffic: only the keys this module knows, of the right type. */
export function cleanMemory(m) {
  const e = emptyMemory();
  const out = {};
  for (const k of Object.keys(e)) {
    const v = m?.[k];
    if (Array.isArray(e[k])) out[k] = Array.isArray(v) ? [...new Set(v.map(String))].sort().slice(0, 400) : [];
    else if (e[k] !== null && typeof e[k] === 'object') out[k] = v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, typeof b === 'boolean' ? b : String(b)])) : {};
    else out[k] = v === null || v === undefined ? null : String(v);
  }
  return out;
}

/**
 * The store for one run. `git`: storeGit() of checks-state, or null (local: `<home>/marketing/state.json`, no lease).
 * dryRun: read only (acquire answers from the read, release writes nothing).
 */
export function stateStore({ git = null, home, holder, dryRun = false, now = Date.now }) {
  const localFile = path.join(home, 'marketing', 'state.json');
  const readLocal = () => (existsSync(localFile) ? readState({ [STATE_FILE]: readFileSync(localFile) }) : readState({}));
  if (!git) {
    return {
      read: readLocal,
      acquire: ({ force = false } = {}) => runStatus(readLocal(), { now: now(), holder, force }).status === 'done' ? 'done' : 'acquired',
      release: ({ status, summary, memory }) => {
        if (dryRun) return false;
        const doc = readLocal();
        const t = new Date(now()).toISOString();
        doc.runs = [...doc.runs, { holder, startedAt: t, endedAt: t, status, summary }].slice(-20);
        if (memory) doc.memory = cleanMemory(memory);
        mkdirSync(path.dirname(localFile), { recursive: true });
        writeFileSync(localFile, JSON.stringify(doc, null, 2) + '\n');
        return true;
      },
    };
  }
  const read = () => { const sha = git.fetch(); return readState(git.files(sha)); };
  if (dryRun) {
    return { read, acquire: ({ force = false } = {}) => { const s = runStatus(read(), { now: now(), holder, force }).status; return s === 'free' ? 'acquired' : s; }, release: () => false };
  }
  return {
    read,
    acquire: ({ force = false, scheduled = false, where = null } = {}) =>
      acquirePeriodLease(git, { file: STATE_FILE, slot: weekStart(now()), holder, now: now(), ttlMin: LEASE_TTL_MIN, force, scheduled, where }).status,
    release: ({ status, summary, memory }) => releasePeriodLease(git, {
      file: STATE_FILE, holder, status, now: now(), summary,
      mutate: memory ? (w) => ({ ...w, memory: cleanMemory(memory) }) : null,
    }),
  };
}
