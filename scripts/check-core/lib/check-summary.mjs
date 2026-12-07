#!/usr/bin/env node
// The end of a weekly run (scripts/check-run.mjs): its run record on the board (docs/team/BOARD.md, division `checks`,
// name `checks-weekly`) and one technical line for the log and $GITHUB_STEP_SUMMARY. check-run.mjs writes what it saw to
// a state JSON as it goes; this builds both from it (plus the pending deferrals of <home>/channel.json).
//   node scripts/check-core/lib/check-summary.mjs --state <state.json> [--home <dir>] [--exit <code>] [--record] [--dry-run]
// Prints the technical line, then `record <status>: <summary>`. --record writes the run record (notify.mjs run, never fails
// the caller); --dry-run with --record prints it only. The owner is not told anything here: the tickets go to the pipeline.
// State (every field optional): { startedAt, endedAt, runs: { logicCatchUp, uiCatchUp, logic, ui, uiLive },
//   exits: { <same keys>: code }, cards: { logic: { new, regression, skipped, errors }, ui: { … }, checkBugs: { new, seen, errors } },
//   filed: [{ title, ref }], blocks: { new, kept }, resolved, unverified: { checks: [ids the judges / triage dropped as check
//   bugs] }, notes: [ "…" ] }
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uicHome } from './home.mjs';
import { channelPath, readChannel } from './channel.mjs';
import { runRecord } from './team-state.mjs';

export const LINE_MAX = 400;

/** Text squeezed to one line of at most LINE_MAX characters. */
export function oneLine(text) {
  const s = String(text ?? '').trim().replace(/\s*\r?\n\s*/g, ' · ').replace(/\s+/g, ' ').trim();
  return s.length > LINE_MAX ? `${s.slice(0, LINE_MAX - 1)}…` : s;
}

/** Seconds → `1h 42m` / `12m` / `40s`. */
export function duration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

const cardsText = (c) => {
  if (!c) return 'no cards pushed';
  const made = (c.new || 0) + (c.regression || 0);
  return `${made} card(s) created${c.regression ? ` (${c.regression} regression)` : ''}${c.errors ? `, ${c.errors} push error(s)` : ''}`;
};
const runText = (id, exit) => (id ? `${id}${exit !== undefined && exit !== null ? ` exit ${exit}` : ''}` : 'not run');

/** The technical line of a weekly run (log, step summary). `deferred`: pending deferred checks in channel.json. Pure. */
export function summaryLine(state = {}, { deferred = 0 } = {}) {
  const runs = state.runs || {}, exits = state.exits || {}, cards = state.cards || {}, blocks = state.blocks || {};
  const sec = state.durationSec ?? ((Date.parse(state.endedAt) - Date.parse(state.startedAt)) / 1000);
  const parts = [`nba-checks ${Number.isFinite(sec) ? duration(sec) : '?'}`];
  if (runs.logicCatchUp || runs.uiCatchUp) parts.push(`catch-up logic ${runText(runs.logicCatchUp, exits.logicCatchUp)}, ui ${runText(runs.uiCatchUp, exits.uiCatchUp)}`);
  parts.push(`logic ${runText(runs.logic, exits.logic)}: ${cardsText(cards.logic)}, ${blocks.new || 0} block(s) written${blocks.kept ? ` (+${blocks.kept} kept)` : ''}`);
  parts.push(`ui ${runText(runs.ui, exits.ui)} + live ${runText(runs.uiLive, exits.uiLive)}: ${cardsText(cards.ui)}`);
  parts.push(`resolved ${state.resolved || 0}`, `deferred ${deferred}`);
  const un = state.unverified;
  if (un && (un.checks || []).length) {
    const c = cards.checkBugs || {};
    parts.push(`UNVERIFIED ${un.checks.length} check(s) (${un.checks.join(', ')}): ${c.new || 0} new check-bug card(s), ${c.seen || 0} still open${c.errors ? `, ${c.errors} push error(s)` : ''}`);
  }
  for (const n of state.notes || []) if (n) parts.push(String(n));
  return oneLine(parts.join(' · '));
}

/** Notes that mean some failures were not turned into tickets this week (the run did its job only in part). */
const UNFINISHED = /triage needed|judges needed|did not finish|agent timed out|were not carded|push error|state store .*failed/;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * → { status: ok|partial|failed, summary: one plain sentence, counts, items } for the run record. `exitCode`: check-run's.
 * Pure. Counts only, no paths or run ids: the record is public.
 */
export function runSummary(state = {}, { exitCode = 0, deferred = 0 } = {}) {
  const cards = state.cards || {};
  const sum = (k) => ['logic', 'ui'].reduce((a, c) => a + ((cards[c] || {})[k] || 0), 0);
  const filed = sum('new'), regressions = sum('regression'), seen = sum('skipped');
  const outdated = (cards.checkBugs || {}).new || 0;
  const errors = sum('errors') + ((cards.checkBugs || {}).errors || 0);
  const resolved = state.resolved || 0;
  const unfinished = (state.notes || []).filter((n) => UNFINISHED.test(String(n))).length;
  const status = exitCode !== 0 ? 'failed' : unfinished || errors ? 'partial' : 'ok';
  let summary;
  if (status === 'failed') {
    summary = /aborted/.test((state.notes || []).join(' '))
      ? 'The weekly checks stopped part-way, so this week has no complete result; the next trigger this week tries again.'
      : 'The weekly checks could not finish because a checker crashed or produced no results; the next trigger this week tries again.';
  } else {
    const parts = [];
    parts.push(filed + regressions ? `filed ${plural(filed + regressions, 'new ticket')} for the pipeline${regressions ? ` (${regressions} for something that broke again)` : ''}` : 'found no new problem');
    if (seen) parts.push(`saw ${plural(seen, 'known problem')} still open`);
    if (resolved) parts.push(`confirmed ${plural(resolved, 'fix', 'fixes')} on the live code`);
    if (outdated) parts.push(`flagged ${plural(outdated, 'check')} that ${outdated === 1 ? 'is' : 'are'} out of date`);
    summary = `The weekly checks ran on the live code and ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
    if (status === 'partial') summary = `${summary.slice(0, -1)}, but some failures could not be sorted into tickets this time.`;
  }
  const counts = { filed: filed + regressions, regressions, stillOpen: seen, resolved, outdatedChecks: outdated, blocked: (state.blocks || {}).new || 0, deferred };
  const items = (state.filed || []).map((f) => ({ title: String(f.title || ''), result: 'filed', ref: String(f.ref || '') }));
  return { status, summary, counts, items };
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--record') o.record = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--state' || a === '--home' || a === '--exit') { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); o[a.slice(2)] = v; }
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let o;
  try { o = args(process.argv.slice(2)); } catch (e) { console.error(`check-summary: ${e.message}`); process.exit(2); }
  if (!o.state) { console.error('usage: node scripts/check-core/lib/check-summary.mjs --state <state.json> [--home <dir>] [--exit <code>] [--record] [--dry-run]'); process.exit(2); }
  let state;
  try { state = JSON.parse(readFileSync(o.state, 'utf8').replace(/^﻿/, '')); } catch (e) { console.error(`check-summary: ${o.state}: ${e.message}`); process.exit(2); }
  const home = o.home ? path.resolve(o.home) : uicHome();
  const deferred = readChannel({ file: channelPath(home) }).deferred.filter((d) => !d.resolvedAt).length;
  console.log(summaryLine(state, { deferred }));
  const r = runSummary(state, { exitCode: Number(o.exit || 0), deferred });
  console.log(`record ${r.status}: ${r.summary}`);
  if (o.record && !o.dryRun) {
    runRecord({ division: 'checks', name: 'checks-weekly', status: r.status, summary: r.summary,
      record: { startedAt: state.startedAt || null, finishedAt: state.endedAt || null, counts: r.counts, items: r.items }, log: console.log });
  }
}
