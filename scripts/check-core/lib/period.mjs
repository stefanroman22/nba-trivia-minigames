// "Once per period, whenever the trigger arrives": the decision every scheduled check workflow makes before it installs
// anything (the weekly checks, the Security scan, the daily smoke). GitHub fires `schedule` events for this repo hours
// late (3 to 23 h seen) and sometimes not at all, so a start-time window that refuses a late trigger skips whole weeks.
// Instead each job has a period that starts at its slot (the time it is meant to run): a trigger belongs to the period
// of the latest slot at or before the moment it arrives (GitHub never fires early, and a trigger is never a whole period
// late), and it runs unless the state store shows that period already has a run that finished ok, or one in flight.
// Two late triggers therefore make one run: the second finds the first's lease (busy) or its ok run (done); the
// workflows also serialize their jobs (`concurrency`), so the second decides only after the first wrote its outcome.
// A run that ended `failed` (infra) does not count: a later trigger of the same period retries it.
// Pure; the slot functions are per job (lib/weekly-slot.mjs, scripts/security/lib/slot.mjs, latestDailySlot below).

const MIN = 60_000;
const DAY = 1440 * MIN;
const iso = (t) => new Date(t).toISOString();

/**
 * What a run of the period that starts at `slot` (ms) would find now → { status: 'free'|'busy'|'done', lease?, run? }.
 *   busy  another holder's lease has not expired (`lease.until` > now): a run is in flight
 *   done  a run that started at or after the slot finished `ok` (unless `force`)
 *   free  neither: run
 * runs: [{ startedAt, status, holder }], lease: { holder, until } | null, holder: the caller's own holder id (its own
 * lease is not "another run").
 */
export function periodStatus({ slot, now = Date.now(), runs = [], lease = null, holder = null, force = false }) {
  if (lease && Date.parse(lease.until) > now && lease.holder !== holder) return { status: 'busy', lease };
  if (!force && Number.isFinite(slot)) {
    const run = runs.find((r) => r && r.status === 'ok' && Date.parse(r.startedAt) >= slot);
    if (run) return { status: 'done', run };
  }
  return { status: 'free' };
}

/** The `reason` line of a periodStatus result (the workflow logs it). */
export function statusReason(st, slot) {
  const since = Number.isFinite(slot) ? iso(slot) : '?';
  if (st.status === 'busy') return `another run holds the lease (${st.lease.holder} until ${st.lease.until})`;
  if (st.status === 'done') return `the period from ${since} already has an ok run (${st.run.holder || '?'}, started ${st.run.startedAt})`;
  return `no ok run since ${since}: run`;
}

/**
 * The plan of one trigger → { run, slot (ms), status, reason }. `latestSlot(now)` is the job's slot function. `doc`
 * is the job's run record ({ lease, runs }) from its state store, or null when it could not be read: then the plan
 * says run, and the job's own lease (taken by the run itself) still keeps a second run out.
 */
export function planPeriod({ event, now = Date.now(), latestSlot, doc = null, force = false, holder = null }) {
  const slot = latestSlot(now);
  if (!doc) return { run: true, slot, status: 'unknown', reason: `${event}: state not read, the run's own lease decides (period from ${iso(slot)})` };
  const st = periodStatus({ slot, now, runs: doc.runs || [], lease: doc.lease || null, holder, force });
  return { run: st.status === 'free', slot, status: st.status, reason: `${event}: ${statusReason(st, slot)}` };
}

/** The latest daily slot at or before `now`: `hourUtc`:`minute` UTC (a fixed UTC time: no DST edge). */
export function latestDailySlot(now, { hourUtc = 3, minute = 0 } = {}) {
  const d = new Date(now);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourUtc, minute);
  return t <= now ? t : t - DAY;
}

/** `key=value` lines for $GITHUB_OUTPUT / the console. */
export const planLines = (p) => [`run=${p.run}`, `slot=${Number.isFinite(p.slot) ? iso(p.slot) : ''}`, `status=${p.status}`, `reason=${p.reason}`];
