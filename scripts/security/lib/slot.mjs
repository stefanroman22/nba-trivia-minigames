#!/usr/bin/env node
// The weekly security slot: Fridays 12:00 Europe/Amsterdam wall-clock time, DST-correct (10:00 UTC in summer, 11:00 UTC
// in winter), and the decision a scheduled trigger of .github/workflows/security.yml makes, the same rule as the weekly
// checks (scripts/check-core/lib/period.mjs): the week's period starts at its slot, and a trigger runs whenever it
// arrives (GitHub fires this repo's crons hours late) unless the state (findings.json on security-state) records a
// weekly run of that slot that finished ok (state.mjs slotDone). A `partial` run (a detector failed) does not count, so
// a later trigger of the same week retries it. The workflow's job is serialized (`concurrency: security-weekly`), so a
// second trigger decides only after the first wrote its run. A manual run ("Run workflow") always runs and records no
// slot, as before.
//   node scripts/security/lib/slot.mjs plan --event <schedule|workflow_dispatch|push> [--now <iso>]
//        [--state-branch <name>] [--force]
//       prints `run=`, `slot=`, `status=`, `reason=` (also to $GITHUB_OUTPUT). With --state-branch the state is read
//       (no key or token needed: only run records are read); when the read fails the plan says run, and run.mjs
//       weekly --slot re-checks slotDone before it scans.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planLines } from '../../check-core/lib/period.mjs';

export const TZ = 'Europe/Amsterdam';
const MIN = 60_000;
const DAY = 1440 * MIN;
const SLOT_HOUR = 12;

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });

/** Amsterdam wall clock of an instant → { y, m, d, hh, mm, wd } (wd: 5 = Friday). */
export function localParts(t) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

/** The slot of the Amsterdam date y-m-d: the first instant at or after 12:00 local time (10:00 or 11:00 UTC). */
export function slotOn(y, m, d) {
  for (let t = Date.UTC(y, m - 1, d, 9); t <= Date.UTC(y, m - 1, d, 12); t += 15 * MIN) {
    const p = localParts(t);
    if (p.y === y && p.m === m && p.d === d && p.hh >= SLOT_HOUR) return t;
  }
  throw new Error(`security slot: no 12:00 on ${y}-${m}-${d}`);
}

/** The slot of the Friday `now` falls on (Amsterdam date), else null. */
export function fridaySlot(now) {
  const p = localParts(now);
  return p.wd === 5 ? slotOn(p.y, p.m, p.d) : null;
}

/** The latest Friday 12:00 Amsterdam at or before `now`: the start of the period `now` belongs to. */
export function latestSlot(now) {
  const p = localParts(now);
  const f = localParts(Date.UTC(p.y, p.m - 1, p.d, 12) - ((p.wd - 5 + 7) % 7) * DAY); // the latest Friday (local date)
  const slot = slotOn(f.y, f.m, f.d);
  if (slot <= now) return slot;
  const prev = localParts(Date.UTC(f.y, f.m - 1, f.d, 12) - 7 * DAY);
  return slotOn(prev.y, prev.m, prev.d);
}

/** Did a weekly run for this slot already finish ok? (the same test as state.mjs slotDone, on the runs list) */
const slotRun = (runs, slotIso) => (runs || []).find((r) => r && r.mode === 'weekly' && r.slot === slotIso && r.status === 'ok') || null;

/**
 * One trigger's plan → { run, slot (ms|null), status, reason }. Only a `schedule` event belongs to a slot: it runs
 * unless `state` (the parsed findings.json state, or null when not read) holds an ok weekly run of that slot (or
 * `force`). Any other event runs now with no slot (a manual scan never counts as the week's scheduled one).
 */
export function planStart({ event, now = Date.now(), state = null, force = false }) {
  if (event !== 'schedule') return { run: true, slot: null, status: 'free', reason: `${event}: runs now (no slot)` };
  const slot = latestSlot(now);
  const slotIso = new Date(slot).toISOString();
  if (!state) return { run: true, slot, status: 'unknown', reason: `schedule: state not read, run.mjs re-checks slot ${slotIso}` };
  const done = force ? null : slotRun(state.runs, slotIso);
  if (done) return { run: false, slot, status: 'done', reason: `schedule: slot ${slotIso} already ran ok (${done.id}, ${done.at})` };
  return { run: true, slot, status: 'free', reason: `schedule: no ok run of slot ${slotIso} yet (${Math.round((now - slot) / MIN)} min after it): run` };
}

function arg(argv, name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv[0] !== 'plan') { console.error('usage: slot.mjs plan --event <name> [--now <iso>] [--state-branch <name>] [--force]'); process.exit(2); }
  const now = arg(argv, '--now') ? Date.parse(arg(argv, '--now')) : Date.now();
  const event = arg(argv, '--event') || 'workflow_dispatch';
  let state = null;
  const branch = arg(argv, '--state-branch');
  if (branch && event === 'schedule') {
    try {
      const { openStore, readState } = await import('./state.mjs');
      state = readState(openStore({ branch, token: null }));
    } catch (e) { console.log(`slot: state ${branch} not read (${String(e.message).split('\n')[0]})`); }
  }
  const p = planStart({ event, now, state, force: argv.includes('--force') });
  const lines = planLines(p);
  for (const l of lines) console.log(l);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}
