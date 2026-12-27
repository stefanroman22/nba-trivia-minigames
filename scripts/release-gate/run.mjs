#!/usr/bin/env node
// The release gate's words on the board (docs/testers/README.md "Release gate"). The checks themselves are the checks side by
// side (.github/workflows/checks-parallel.yml) and the test players on the test site (test-site.yml), started by dev-ci.yml.
//   node scripts/release-gate/run.mjs report --verdict <file> --test-site <job result> --sha <sha> --run-url <url> [--dry-run]
//   node scripts/release-gate/run.mjs report --skipped --sha <sha> --actor <login> --reason <text> --run-url <url> [--dry-run]
//        the run record (testers / release-gate) and, for a blocked release, one inbox item. A missing verdict file is a
//        blocked release. On a ci-test/** branch it prints both and writes nothing. Exit 0; both are best effort there
//        (what blocks a release is the commit status). With --skipped the record is the condition: it is read back from
//        the board, exit 1 when it is not there or may not be written. Exit 2 = bad arguments.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { needsYou, runRecord, takeToken } from '../check-core/lib/team-state.mjs';
import { allRuns } from '../lib/board-model.mjs';
import { openStore } from '../lib/board-store.mjs';
import { inboxItem, mayWrite, recordOf, verdictOf } from './lib/gate.mjs';

const say = (m) => console.log(`release-gate: ${m}`);
const FLAGS = ['verdict', 'test-site', 'sha', 'run-url', 'actor', 'reason'];

export function parseArgs([cmd, ...rest]) {
  if (cmd !== 'report') throw new Error('usage: run.mjs report --verdict <file> --test-site <result> --sha <sha> | report --skipped …');
  const o = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--skipped' || a === '--dry-run') { o[a.slice(2)] = true; continue; }
    if (!a.startsWith('--') || !FLAGS.includes(a.slice(2)) || rest[i + 1] === undefined) throw new Error(`unknown or incomplete argument ${a}`);
    o[a.slice(2)] = rest[++i];
  }
  if (!/^[0-9a-f]{40}$/.test(o.sha || '')) throw new Error('--sha must be a full commit id');
  if (o.skipped ? !(o.actor && o.reason) : !o.verdict) throw new Error(o.skipped ? '--skipped needs --actor and --reason' : '--verdict is required');
  return o;
}

/** What `report` writes → { record, item, write }. */
export function reportPlan(o, v, ref = process.env.GITHUB_REF || '') {
  const url = o['run-url'] || null;
  const skip = o.skipped ? { sha: o.sha, reason: o.reason, actor: o.actor } : null;
  return { record: { ...recordOf(v, skip), url }, item: skip ? null : inboxItem(v, url), write: mayWrite({ ref, dryRun: o['dry-run'] }) };
}

/**
 * Is this run record on the board? `written`: runRecord's answer. notify.mjs exits 0 whatever happens (a record never
 * fails a run), so its word is not enough: the board is read again and has to hold the record under the id it printed.
 */
export function recordIsThere(written, summary, readBoard) {
  try {
    const { id } = JSON.parse(String(written.out).split('\n').pop());
    return !!id && allRuns(readBoard(), 'testers').some(({ rec }) => rec.id === id && rec.name === 'release-gate' && rec.summary === summary);
  } catch { return false; }
}

function readBoard() {
  const token = takeToken();
  if (token) process.env.TEAM_STATE_TOKEN = token; // openStore reads it here; no later child sees it
  let store;
  try { store = openStore(); } finally { delete process.env.TEAM_STATE_TOKEN; }
  return store.read();
}

function cmdReport(o) {
  let v = null;
  if (!o.skipped) {
    try { v = JSON.parse(readFileSync(o.verdict, 'utf8')); } catch { say(`no verdict in ${o.verdict}: the checks stopped before they had one`); }
    v = verdictOf(v, o.sha, o['test-site']);
  }
  const { record, item, write } = reportPlan(o, v);
  if (!write) {
    console.log(JSON.stringify({ dryRun: true, record, item }, null, 2));
    if (!o.skipped || o['dry-run']) return 0;
    console.error('release-gate: a skip needs its run record, and this run may not write one: no release');
    return 1;
  }
  if (item) needsYou(item, { log: say }); // first, so the record counts it
  const { status, summary, ...rest } = record;
  const written = runRecord({ division: 'testers', name: 'release-gate', status, summary, record: rest, log: say });
  if (!o.skipped || recordIsThere(written, summary, readBoard)) return 0;
  console.error('release-gate: the run record of this skip is not on the board: no release without it');
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = cmdReport(parseArgs(process.argv.slice(2))); } catch (e) { console.error(`release-gate: ${e.message}`); process.exitCode = 2; }
}
