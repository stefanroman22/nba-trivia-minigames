#!/usr/bin/env node
// The weekly checks slot: Sundays 02:00 Europe/Paris wall-clock time, DST-correct (CET in winter, CEST in summer), and
// the decision a scheduled trigger of .github/workflows/checks-weekly.yml makes (lib/period.mjs): a week's period starts
// at its slot, and a trigger runs whenever it arrives unless the store (weekly.json on checks-state) shows a run of that
// period that finished ok, or one in flight. GitHub fires this repo's crons 3-23 h late, so there is no start-time
// window any more (the old 45 min early / 180 min late gate skipped the weeks whose triggers all came late).
// The slot of a DST-change Sunday: the first instant whose Paris wall clock reads ≥ 02:00 — 02:00 CEST (00:00 UTC) on
// the last Sunday of October (02:00 happens twice), 03:00 CEST (01:00 UTC) on the last Sunday of March (02:00 never
// happens).
//   node scripts/check-core/lib/weekly-slot.mjs plan --event <schedule|workflow_dispatch|push> [--now <iso>]
//        [--state-branch <name>] [--force]
//       prints `run=true|false`, `slot=<iso>`, `status=free|busy|done|unknown`, `reason=<text>` (also to $GITHUB_OUTPUT).
//       With --state-branch the store's weekly.json is read (no token needed: the branch is public); without it, or
//       when the read fails, the plan says run and check-run.mjs's own lease decides.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planLines, planPeriod } from './period.mjs';

export const TZ = 'Europe/Paris';
const MIN = 60_000;
const DAY = 1440 * MIN;

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });

/** Paris wall clock of an instant → { y, m, d, hh, mm, wd } (wd: 0 = Sunday). */
export function parisParts(t) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

/** The slot of the Paris calendar date y-m-d (a Sunday): the first instant at or after 02:00 Paris time on that date. */
export function slotOn(y, m, d) {
  // Paris is UTC+1 or UTC+2: 02:00 Paris is 00:00 or 01:00 UTC of the same date. Scan the quarter hours from 23:00 UTC
  // the day before to 02:00 UTC, the first whose Paris time is that date ≥ 02:00.
  for (let t = Date.UTC(y, m - 1, d) - 60 * MIN; t <= Date.UTC(y, m - 1, d, 2); t += 15 * MIN) {
    const p = parisParts(t);
    if (p.y === y && p.m === m && p.d === d && p.hh >= 2) return t;
  }
  throw new Error(`weekly-slot: no 02:00 slot on ${y}-${m}-${d}`);
}

/** The slot of the weekend `now` falls in (Saturday or Sunday, Paris dates), else null. */
export function weekendSlot(now) {
  const p = parisParts(now);
  if (p.wd !== 0 && p.wd !== 6) return null;
  // The Sunday: today, or tomorrow on a Saturday (noon UTC + 1 day keeps the date arithmetic off the DST edges).
  const sunday = p.wd === 0 ? p : parisParts(Date.UTC(p.y, p.m - 1, p.d, 12) + DAY);
  return slotOn(sunday.y, sunday.m, sunday.d);
}

/** The latest slot at or before `now`: the start of the weekly checks' period `now` belongs to. */
export function weekStart(now) {
  const p = parisParts(now);
  const s = parisParts(Date.UTC(p.y, p.m - 1, p.d, 12) - p.wd * DAY); // this week's Sunday (Paris date)
  const slot = slotOn(s.y, s.m, s.d);
  if (slot <= now) return slot;
  const prev = parisParts(Date.UTC(s.y, s.m - 1, s.d, 12) - 7 * DAY);
  return slotOn(prev.y, prev.m, prev.d);
}

/** The most recent Sunday 00:00 Paris time at or before `now` (the SEO agent's week boundary, scripts/seo/lib/ledger.mjs). */
export function lastSundayMidnight(now) {
  const p = parisParts(now);
  const noon = Date.UTC(p.y, p.m - 1, p.d, 12) - p.wd * DAY;
  const s = parisParts(noon);
  for (let t = Date.UTC(s.y, s.m - 1, s.d) - 180 * MIN; t <= Date.UTC(s.y, s.m - 1, s.d, 3); t += 15 * MIN) {
    const q = parisParts(t);
    if (q.y === s.y && q.m === s.m && q.d === s.d) return t;
  }
  throw new Error('weekly-slot: no Sunday midnight');
}

/**
 * One trigger's plan → { run, slot (ms), status, reason }. `weekly`: the store's weekly.json ({ lease, runs }), or null
 * when not read. Every event is decided the same way (a manual run of a week that already ran ok skips too, unless
 * `force`; the workflow's push test passes force).
 */
export function planStart({ event, now = Date.now(), weekly = null, force = false }) {
  return planPeriod({ event, now, latestSlot: weekStart, doc: weekly, force });
}

function arg(argv, name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; }

/** The store's weekly.json, or null when the branch cannot be read (logged). */
async function readWeekly(branch) {
  try {
    const { readStore, storeGit } = await import('./state-store.mjs');
    const { sha, files } = readStore(storeGit({ branch }));
    if (!sha || !files['weekly.json']) return { lease: null, runs: [] };
    return JSON.parse(String(files['weekly.json']).replace(/^﻿/, ''));
  } catch (e) {
    console.log(`weekly-slot: store ${branch} not read (${String(e.message).split('\n')[0]})`);
    return null;
  }
}

async function cli(argv) {
  if (argv[0] !== 'plan') {
    console.error('usage: weekly-slot.mjs plan --event <name> [--now <iso>] [--state-branch <name>] [--force]');
    process.exit(2);
  }
  const now = arg(argv, '--now') ? Date.parse(arg(argv, '--now')) : Date.now();
  const branch = arg(argv, '--state-branch');
  const weekly = branch ? await readWeekly(branch) : null;
  const p = planStart({ event: arg(argv, '--event') || 'workflow_dispatch', now, weekly, force: argv.includes('--force') });
  const lines = planLines(p);
  for (const l of lines) console.log(l);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

// Not a top-level await: state-store.mjs imports this module, so it must finish evaluating before readWeekly's dynamic
// import of state-store can (a top-level await here deadlocks that cycle: Node exits 13, "unsettled top-level await").
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1); });
}
