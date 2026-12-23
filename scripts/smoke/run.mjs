#!/usr/bin/env node
// The daily smoke ("the testers", docs/testers/README.md): a few basic checks picked from Logic Check and UI check
// (lib/selection.mjs) on a local stack of main, once a day. A green day runs scripts only: no model, no ticket.
// A failure becomes a board ticket (docs/team/BOARD.md) through the checkers' own path (the Logic triage / the UI judges
// validate it, then scripts/check-core/board-push.mjs files it, deduped by source), the pipeline fixes it, and the next day's smoke
// re-checks it. A failure that persists costs no model after the first day: lib/smoke-state.mjs remembers which card
// carries each failing check (smoke.json on the checks state store) and only comments "seen again" on it.
//   node scripts/smoke/run.mjs [--ref main | --repo <dir>] [--mode prod|dev] [--ports django=…,socket=…,web=…]
//        [--home <dir>] [--state-branch checks-state | --no-state] [--board live|dry] [--record on|off] [--agents on|off]
//        [--agent-model sonnet|haiku] [--agent-timeout-sec 1200] [--install-claude <version>] [--force] [--scheduled]
//        [--holder <id>] [--keep-stack] [--dry-run]
//   node scripts/smoke/run.mjs plan --event <schedule|workflow_dispatch|push> [--state-branch <name>] [--force] [--now <iso>]
//        the workflow's first step: `run=true|false` (+ slot, status, reason; also to $GITHUB_OUTPUT), read-only
// Order:
//   0. lock <home>/smoke.lock; the day's lease in smoke.json (the period starts 03:00 UTC, lib/period.mjs: another run in
//      flight, or an ok run of this period → exit 0 unless --force); stop a stale stack on --ports
//   1. Logic Check --only <LOGIC_CHECKS> (the stack comes up here, kept), then UI check --suite games,account,multiplayer
//      --only <UI_CHECKS> --vp phone-390,desktop-1366 --skip-slow --no-skip-blocked
//   2. all passed → step 5. Failures: each failing check whose recorded card is open (or Done without a commit, or
//      Done with its fix not on origin/main yet) is known → one "seen again in run <id>" comment per card, no agent.
//   3. a checker with an unknown failure → its agent through `claude -p --model <agent-model>` (sonnet by default,
//      haiku allowed, never a larger model for this session; its subagents: UI judges opus, Logic triage sonnet): Logic: the
//      logic-check skill's step 2, then report.mjs --validate; UI: the ui-check skill's steps 2-3 (judges + validate)
//   4. board-push --checker logic|ui --target main (dedupe by Source: an open card gets a comment, a Done-and-shipped
//      one a Regression card) and check-bugs.mjs; the cards they name are recorded per check
//   5. checks that pass again leave smoke.json's `open` map; their card gets "re-checked: passes again in smoke run <id>"
//   6. stop the stack; the cards ledger synced to the store (only when the board was written); the lease → the outcome;
//      prune <home>/runs to the newest 7 per checker; summary to the log and $GITHUB_STEP_SUMMARY; one run record on the
//      board (division testers, name smoke-daily; --record off: none). A run skipped by the lease writes no record.
// Home: <uicHome>/smoke (its own runs, stack.json, accounts, ledger copy), so the smoke never pushes the weekly run's
// runs out of retention. Log: <home>/logs/smoke-<ts>.log (child output and agent transcripts, never the console: the
// Actions log is public). CHECKS_STATE_TOKEN (Actions) pushes the store and team-state and is removed from the env before
// any child; only the board-writing children (board-push, check-bugs) get it back, as TEAM_STATE_TOKEN.
// Exit 0 = the run did its job (every failure known or carded) or was skipped; 1 = infra (a checker exit 2, no digest)
// or failures nobody carded (agents off or unavailable, triage unfinished, push errors); 2 = bad arguments.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { latestDailySlot, planLines, planPeriod } from '../check-core/lib/period.mjs';
import { DEFAULT_BRANCH, acquirePeriodLease, readPeriodDoc, readStore, releasePeriodLease, storeGit, sync } from '../check-core/lib/state-store.mjs';
import { LOGIC_CHECKS, SLOT, SMOKE_PORTS, STATE_FILE, UI_CHECKS, UI_SUITES, UI_VIEWPORTS } from './lib/selection.mjs';
import { byCard, cardsOfRun, checkOutcomes, classifyFailures, nextOpen, recordOf, runsToPrune, summaryLines } from './lib/smoke-state.mjs';
import { ledgerPath, readLedger } from '../check-core/lib/cards-ledger.mjs';
import { isTicketId, runRecord, useToken } from '../check-core/lib/team-state.mjs';

const WIN = process.platform === 'win32';
const CI = process.env.GITHUB_ACTIONS === 'true';
const PORTS_RE = /^django=\d+,socket=\d+,web=\d+$/;
export const AGENT_MODELS = ['sonnet', 'haiku']; // routine triage: never a larger model
const LEASE_TTL_MIN = 180;
const KEEP_RUNS = 7;

export function parseArgs(argv) {
  const o = {
    cmd: 'run', event: 'workflow_dispatch', now: null, ports: SMOKE_PORTS, ref: 'main', repo: null, mode: 'prod', home: null,
    stateBranch: process.env.CHECKS_STATE_BRANCH || DEFAULT_BRANCH, state: true, board: 'live', record: true, agents: true, agentModel: 'sonnet',
    agentTimeoutSec: 1200, installClaude: null, force: false, scheduled: false, holder: null, keepStack: false, dryRun: false,
  };
  const onOff = (a, v) => { if (v !== 'on' && v !== 'off') throw new Error(`${a} on|off`); return v === 'on'; };
  let i = 0;
  if (argv[0] === 'plan') { o.cmd = 'plan'; i = 1; }
  for (; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`); return v; };
    if (a === '--event') o.event = val();
    else if (a === '--now') o.now = Date.parse(val());
    else if (a === '--ports') o.ports = val();
    else if (a === '--ref') o.ref = val();
    else if (a === '--repo') o.repo = path.resolve(val());
    else if (a === '--mode') o.mode = val();
    else if (a === '--home') o.home = path.resolve(val());
    else if (a === '--state-branch') o.stateBranch = val();
    else if (a === '--no-state') o.state = false;
    else if (a === '--board') o.board = val();
    else if (a === '--record') o.record = onOff(a, val());
    else if (a === '--agents') o.agents = onOff(a, val());
    else if (a === '--agent-model') o.agentModel = val();
    else if (a === '--agent-timeout-sec') o.agentTimeoutSec = Number(val());
    else if (a === '--install-claude') o.installClaude = val();
    else if (a === '--force') o.force = true;
    else if (a === '--scheduled') o.scheduled = true;
    else if (a === '--holder') o.holder = val();
    else if (a === '--keep-stack') o.keepStack = true;
    else if (a === '--dry-run') o.dryRun = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!PORTS_RE.test(o.ports)) throw new Error('--ports must look like django=8220,socket=4220,web=5394');
  if (!['prod', 'dev'].includes(o.mode)) throw new Error('--mode prod|dev');
  if (!['live', 'dry'].includes(o.board)) throw new Error('--board live|dry');
  if (!AGENT_MODELS.includes(o.agentModel)) throw new Error(`--agent-model ${AGENT_MODELS.join('|')} (routine triage never uses a larger model)`);
  if (!Number.isFinite(o.agentTimeoutSec) || o.agentTimeoutSec < 60) throw new Error('--agent-timeout-sec must be ≥ 60');
  if (!/^[\w.\/-]+$/.test(o.stateBranch) || ['main', 'dev'].includes(o.stateBranch)) throw new Error('--state-branch: a branch name, never main or dev');
  if (o.installClaude && !/^[\w.-]+$/.test(o.installClaude)) throw new Error('--install-claude <version>');
  if (o.now !== null && !Number.isFinite(o.now)) throw new Error('--now <iso>');
  o.holder ||= CI ? `smoke-cloud-${process.env.GITHUB_RUN_ID || 'run'}-${process.env.GITHUB_RUN_ATTEMPT || '1'}` : `smoke-${WIN ? 'windows' : 'local'}-${os.hostname()}-${process.pid}`;
  return o;
}

/** The checker invocations (pure: the dry-run plan and the run share them). */
export function stepArgs(o) {
  const P = ['--ports', o.ports];
  const app = o.repo ? ['--repo', o.repo] : ['--ref', o.ref];
  return {
    stop: ['scripts/ui-check/run.mjs', '--stop', ...P],
    logic: ['scripts/logic-check/run.mjs', '--only', LOGIC_CHECKS.join(','), '--mode', o.mode, ...app, '--keep-stack', ...P],
    ui: ['scripts/ui-check/run.mjs', '--suite', UI_SUITES, '--only', UI_CHECKS.join(','), '--vp', UI_VIEWPORTS, '--skip-slow', '--no-skip-blocked',
      '--mode', o.mode, ...app, '--keep-stack', ...P],
    validate: (id) => ['scripts/ui-check/report.mjs', '--run', id, '--validate', '--keep-stack'],
    push: (id, checker) => ['scripts/check-core/board-push.mjs', '--run', id, '--checker', checker, '--target', targetOf(o), ...(o.board === 'dry' ? ['--dry-run'] : [])],
    checkBugs: (id) => ['scripts/check-core/check-bugs.mjs', '--run', id, ...(o.board === 'dry' ? ['--dry-run'] : [])],
  };
}

/** Cards of a main run fix production (Target main, the hotfix flow); any other code goes to dev. */
export const targetOf = (o) => (!o.repo && o.ref === 'main' ? 'main' : 'dev');

export const triagePrompt = (run, o) => `Run only step 2 (Triage) of the logic-check skill (.claude/skills/logic-check/SKILL.md) for runDir ${run.runDir}, runId ${run.id}, mode ${o.mode}. The stack is up on ${o.ports} (kept). Do not run the suites, report.mjs, board-push, channel.mjs or run.mjs --stop: scripts/smoke/run.mjs runs those. Return at most 10 lines.`;
export const judgesPrompt = (run, o) => `Run only steps 2 and 3 of the ui-check skill (.claude/skills/ui-check/SKILL.md) for runDir ${run.runDir}, runId ${run.id}, mode ${o.mode}: dispatch the judges for the suites that ran, then node scripts/ui-check/report.mjs --run ${run.id} --validate --ports ${o.ports} (one re-dispatch round; always pass these --ports). The stack is up on ${o.ports} (kept). Do not run steps 1, 1b, 3b or 4: scripts/smoke/run.mjs runs the suites, pushes the cards and stops the stack. Return at most 10 lines.`;

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const clock = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const readJson = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const iso = (t) => new Date(t).toISOString();
const smokeHome = (o) => o.home || path.join(process.env.UI_CHECK_HOME ? path.resolve(process.env.UI_CHECK_HOME) : uicHome(), 'smoke');

/** `plan`: the workflow's first step. Read-only; an unreadable store → run (the run's own lease decides). */
function plan(o) {
  let doc = null;
  if (o.state) {
    try {
      const { sha, files } = readStore(storeGit({ cwd: ROOT, branch: o.stateBranch }));
      doc = sha ? readPeriodDoc(files, STATE_FILE) : { lease: null, runs: [] };
    } catch (e) { console.log(`smoke: store ${o.stateBranch} not read (${String(e.message).split('\n')[0]})`); }
  }
  const p = planPeriod({ event: o.event, now: o.now ?? Date.now(), latestSlot: (t) => latestDailySlot(t, SLOT), doc, force: o.force });
  const lines = planLines(p);
  for (const l of lines) console.log(l);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  return 0;
}

function planText(o, home) {
  const s = stepArgs(o);
  const n = (a) => `node ${a.join(' ')}`;
  return [
    'smoke (dry run) - nothing is executed',
    `home     ${home} (UI_CHECK_HOME for every child)`,
    `store    ${o.state ? `${o.stateBranch} ${STATE_FILE}; holder ${o.holder}${o.force ? '; --force' : ''}` : 'off (--no-state)'}`,
    `app      ${o.repo ? `--repo ${o.repo}` : `--ref ${o.ref}`} · mode ${o.mode} · ports ${o.ports} · cards Target ${targetOf(o)}`,
    `board    ${o.board} · record ${o.record ? 'on' : 'off'} · agents ${o.agents ? `${o.agentModel} (only on a failure nobody carded yet)` : 'off'}`,
    `0. lease ${STATE_FILE} (period from ${iso(latestDailySlot(Date.now(), SLOT))}); ${n(s.stop)}`,
    `1. ${n(s.logic)}`,
    `   ${n(s.ui)}`,
    '2. failing checks with an open card → "seen again" comment, no agent',
    `3. unknown failures → claude -p --model ${o.agentModel}: Logic triage + ${n(s.validate('<logic run>'))} / UI judges + validate`,
    `4. ${n(s.push('<run>', '<logic|ui>'))}; ${n(s.checkBugs('<run>'))}`,
    '5. checks passing again leave the open map; their card gets "re-checked: passes again"',
    `6. ${n(s.stop)}; store sync (ledger); lease release; prune runs (keep ${KEEP_RUNS} per checker); run record (testers/smoke-daily)`,
  ];
}

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.log(`smoke: ${e.message}`); return 2; }
  if (o.cmd === 'plan') return plan(o);
  const started = new Date();
  const home = smokeHome(o);
  if (o.dryRun) { for (const l of planText(o, home)) console.log(l); return 0; }

  // Every child (checkers, board-push, the agents' probes) works in the smoke home and on the smoke ports.
  process.env.UI_CHECK_HOME = home;
  process.env.UI_CHECK_PORTS = o.ports;
  delete process.env.UI_CHECK_RUN; delete process.env.UI_CHECK_CHECKER; // each checker picks its own run id
  process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS = '1800000';
  const { checkerResult, lastMatch } = await import('../check-run.mjs');
  const { loadBugs, bugKey } = await import('../check-core/check-bugs.mjs');
  const { cliClient, seenText, seenRe } = await import('../check-core/board-push.mjs');

  const logDir = path.join(home, 'logs');
  mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `smoke-${stamp(started)}.log`);
  const log = (m) => { const line = `${clock()} ${m}`; console.log(line); appendFileSync(logFile, line + '\n'); };
  const toLog = (s) => appendFileSync(logFile, s.endsWith('\n') ? s : s + '\n');
  const lock = path.join(home, 'smoke.lock');
  if (existsSync(lock)) {
    const old = readFileSync(lock, 'utf8').trim();
    if (old && alive(old)) { console.log(`smoke already running (pid ${old}); exiting.`); return 0; }
    rmSync(lock, { force: true });
  }
  writeFileSync(lock, String(process.pid));

  const token = process.env.CHECKS_STATE_TOKEN || null;
  delete process.env.CHECKS_STATE_TOKEN; // the store's and the board's pushes only: no agent ever sees it
  useToken(token); // this process's board calls (lib/team-state.mjs)
  const boardEnv = token ? { ...process.env, TEAM_STATE_TOKEN: token } : process.env;
  const git = o.state ? storeGit({ cwd: ROOT, branch: o.stateBranch, token }) : null;
  const S = stepArgs(o);
  const slot = latestDailySlot(started.getTime(), SLOT);
  const sum = { status: 'ok', holder: o.holder, period: iso(slot), checkers: {}, known: [], agents: [], agentModel: o.agentModel, cards: null, cleared: [], notes: [] };
  let leaseHeld = false, skipped = false, open = {}, ledgerTouched = false;
  const runs = {}; // checker → { id, runDir, digest, code, failing, passing }

  const runNode = (args, { quiet = false, board = false } = {}) => new Promise((resolveP) => {
    if (!quiet) log(`> node ${args.join(' ')}`);
    const lines = [];
    const child = spawn(process.execPath, args, { cwd: ROOT, env: board ? boardEnv : process.env, windowsHide: true });
    let buf = '';
    const onData = (d) => {
      const s = String(d); toLog(s.replace(/\n$/, ''));
      buf += s; const parts = buf.split(/\r?\n/); buf = parts.pop(); lines.push(...parts);
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('close', (code) => { if (buf) lines.push(buf); if (!quiet) log(`  exit ${code}`); resolveP({ code: code ?? 1, lines }); });
    child.on('error', (e) => { log(`  spawn failed: ${e.message}`); resolveP({ code: 1, lines }); });
  });
  const hasClaude = () => spawnSync('claude', ['--version'], { shell: WIN, stdio: 'ignore', windowsHide: true }).status === 0;
  const ensureClaude = () => {
    if (hasClaude()) return true;
    if (!o.installClaude) return false;
    log(`> npm install -g @anthropic-ai/claude-code@${o.installClaude} (a failure needs an agent)`);
    const r = spawnSync('npm', ['install', '-g', '--no-audit', '--no-fund', `@anthropic-ai/claude-code@${o.installClaude}`], { shell: WIN, encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 });
    toLog(`${r.stdout || ''}${r.stderr || ''}`);
    return r.status === 0 && hasClaude();
  };
  const runClaude = (label, prompt) => new Promise((resolveP) => {
    log(`> claude --model ${o.agentModel} -p (${label}), watchdog ${o.agentTimeoutSec} s`);
    const args = ['--dangerously-skip-permissions', '--model', o.agentModel, '-p'];
    const child = WIN
      ? spawn(`claude ${args.join(' ')}`, { cwd: ROOT, env: process.env, shell: true, windowsHide: true })
      : spawn('claude', args, { cwd: ROOT, env: process.env, detached: true });
    child.stdout.on('data', (d) => toLog(String(d)));
    child.stderr.on('data', (d) => toLog(String(d)));
    child.stdin.end(prompt);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        else process.kill(-child.pid, 'SIGKILL');
      } catch { /* already gone */ }
    }, o.agentTimeoutSec * 1000);
    child.on('close', (code) => { clearTimeout(timer); if (timedOut) { log(`  agent timed out: ${label}`); resolveP('timeout'); } else { log(`  claude exit ${code}`); resolveP('done'); } });
    child.on('error', (e) => { clearTimeout(timer); log(`  claude failed to start: ${e.message}`); resolveP('missing'); });
  });
  let client = null;
  const board = () => (client ||= cliClient({ root: ROOT }));
  /** One comment per card and run (skipped on a card in QA, or when it is already there). */
  const comment = (card, text, runId) => {
    if (!isTicketId(card)) return; // a Notion page id from before the board: nothing to comment on
    if (o.board === 'dry') { log(`  (dry: would comment on ${card}: ${text})`); return; }
    try {
      if (board().listComments(card).some((x) => (runId ? seenRe(runId) : null)?.test(String(x.text || '')) || String(x.text || '') === text)) return;
      board().comment(card, text);
      ledgerTouched = true;
      log(`  commented on ${card}: ${text}`);
    } catch (e) { sum.notes.push(`comment on ${card} failed: ${String(e.message).split('\n')[0]}`); }
  };

  try {
    log(`smoke ${stamp(started)} | repo ${ROOT} | home ${home} | ports ${o.ports} | store ${git ? o.stateBranch : 'off'} | holder ${o.holder} | board ${o.board} | agents ${o.agents ? o.agentModel : 'off'}`);

    // 0. One run per day: the lease of this day's period.
    if (git) {
      try {
        const l = acquirePeriodLease(git, { file: STATE_FILE, slot, holder: o.holder, ttlMin: LEASE_TTL_MIN, force: o.force, scheduled: o.scheduled, where: CI ? 'github-actions' : os.hostname() });
        if (l.status === 'busy') { log(`skipped: another smoke run holds the lease (${l.lease.holder} until ${l.lease.until})`); skipped = true; return 0; }
        if (l.status === 'done') { log(`skipped: today's smoke already finished ok (${l.run.holder}, ${l.run.startedAt}); --force runs anyway`); skipped = true; return 0; }
        leaseHeld = true;
        open = readPeriodDoc(readStore(git).files, STATE_FILE).open || {};
        log(`lease acquired until ${l.lease.until} · ${Object.keys(open).length} check(s) with a recorded card`);
      } catch (e) { const m = `state store unavailable (${String(e.message).split('\n')[0]}): no lease, no card memory`; log(m); sum.notes.push(m); }
    }
    await runNode(S.stop);

    // 1. The checks. Logic first: it brings the stack up (kept) and UI check reuses it.
    for (const [name, args] of [['logic', S.logic], ['ui', S.ui]]) {
      const r = await runNode(args);
      const c = checkerResult(name, r.lines, r.code);
      const results = c.runDir ? readJson(path.join(c.runDir, 'results.json'), []) : [];
      const { failing, passing } = checkOutcomes(results);
      runs[name] = { ...c, failing, passing };
      sum.checkers[name] = { id: c.id, code: c.code, failing };
      log(`  ${name} run ${c.id} exit ${c.code} · ${passing.length} passed · ${failing.length} failing${failing.length ? `: ${failing.join(', ')}` : ''}`);
      if ((c.code !== 0 && c.code !== 1) || !c.digest) { sum.status = 'failed'; sum.notes.push(`${name} infra exit ${c.code} (run ${c.id || '-'}), see ${path.basename(logFile)}`); }
      else if (c.code === 1 && !failing.length) { sum.status = 'failed'; sum.notes.push(`${name} exit 1 with no failing check in results.json (run ${c.id})`); }
    }

    // 2. Failures already carried by a card: a comment, no model.
    const allFailing = [...(runs.logic?.failing || []), ...(runs.ui?.failing || [])];
    let unknown = [];
    if (allFailing.length) {
      const lookup = (card) => {
        const c = board().getCard(card);
        return { status: c.status, commit: c.commit || null, onMain: c.status === 'Done' && c.commit ? board().isShipped(c.commit) : false };
      };
      const cls = classifyFailures(allFailing, open, lookup);
      sum.known = cls.known;
      unknown = cls.unknown;
      for (const name of ['logic', 'ui']) {
        const r = runs[name];
        if (!r?.id) continue;
        for (const { card, checks } of byCard(cls.known.filter((k) => k.why === 'open' && k.status !== 'QA' && r.failing.includes(k.check)))) {
          comment(card, `${seenText(r.id)} (daily smoke: ${checks.join(', ')})`, r.id);
        }
      }
      if (cls.known.length) log(`known failures (no agent): ${cls.known.map((k) => `${k.check} → ${k.card} (${k.why})`).join(', ')}`);
    }

    // 3-4. Unknown failures: the checker's agent validates, board-push and check-bugs file the cards.
    const carded = {};
    for (const name of ['logic', 'ui']) {
      const r = runs[name];
      if (!r?.digest || !r.failing.some((c) => unknown.includes(c))) continue;
      const findingsFile = path.join(r.runDir, 'findings.json');
      if (!o.agents) { sum.status = 'failed'; sum.notes.push(`${name} failures not carded (--agents off): ${r.failing.filter((c) => unknown.includes(c)).join(', ')}`); continue; }
      if (!ensureClaude()) { sum.status = 'failed'; sum.notes.push(`${name} failures not carded: claude is not available`); continue; }
      const t = await runClaude(`${name} ${name === 'logic' ? 'triage' : 'judges'} ${r.id}`, name === 'logic' ? triagePrompt(r, o) : judgesPrompt(r, o));
      sum.agents.push(`${name} ${t}`);
      if (name === 'logic' && existsSync(path.join(r.runDir, 'findings', 'logic.json'))) {
        const v = await runNode(S.validate(r.id));
        if (v.code !== 0) sum.notes.push(`logic validate exit ${v.code}`);
      }
      if (!existsSync(findingsFile)) { sum.status = 'failed'; sum.notes.push(`${name} ${r.id}: the agent did not finish (no findings.json): failures not carded`); continue; }
      const p = await runNode(S.push(r.id, name), { board: true });
      const m = lastMatch(p.lines, /^board-push done: (\d+) new \S (\d+) regression \S (\d+) skipped \S (\d+) error/);
      const cards = (sum.cards ||= {})[name] = { new: 0, regression: 0, skipped: 0, errors: 0 };
      if (m) Object.assign(cards, { new: +m[1], regression: +m[2], skipped: +m[3], errors: +m[4] }); else if (p.code !== 0) cards.errors += 1;
      if (cards.errors) { sum.status = 'failed'; sum.notes.push(`${name} board-push: ${cards.errors} error(s)`); }
      const { bugs } = loadBugs(r.runDir);
      if (bugs.length) await runNode(S.checkBugs(r.id), { board: true });
      if (o.board === 'live') {
        ledgerTouched = true;
        const doc = readJson(findingsFile, {});
        Object.assign(carded, cardsOfRun({ runId: r.id, findings: Array.isArray(doc?.findings) ? doc.findings : [], ledger: readLedger(ledgerPath(home)), bugs, bugKey }));
      }
    }

    // 5. The card memory: failing checks keep / get their card, checks that pass again leave it (and say so).
    if (git && leaseHeld && o.board === 'live') {
      let next = open;
      for (const name of ['logic', 'ui']) {
        const r = runs[name];
        if (!r?.id || !r.digest) continue;
        const n = nextOpen(next, { ran: [...r.failing, ...r.passing], failing: r.failing, carded, runId: r.id });
        next = n.open;
        for (const { card, checks } of byCard(n.cleared)) comment(card, `re-checked: ${checks.join(', ')} pass${checks.length === 1 ? 'es' : ''} again in smoke run ${r.id}`, null);
        sum.cleared.push(...n.cleared);
      }
      open = next;
    }
  } catch (e) {
    sum.status = 'failed';
    log(`smoke aborted: ${e.message}`);
    sum.notes.push(`aborted: ${String(e.message).split('\n')[0]}`);
  } finally {
    if (!skipped) {
      if (!o.keepStack) await runNode(S.stop);
      if (git && ledgerTouched) {
        try { sync({ git, home, message: `checks-state: smoke cards (${o.holder})`, log }); }
        catch (e) { sum.notes.push(`store sync failed: ${String(e.message).split('\n')[0]}`); }
      }
      sum.minutes = Math.round((Date.now() - started.getTime()) / 60000);
      if (leaseHeld) {
        const compact = { checkers: sum.checkers, known: sum.known.length, cards: sum.cards, cleared: sum.cleared.length };
        const keepOpen = open;
        try { releasePeriodLease(git, { file: STATE_FILE, holder: o.holder, status: sum.status, summary: compact, mutate: o.board === 'live' ? (d) => ({ ...d, open: keepOpen }) : null }); }
        catch (e) { log(`lease not released (it expires on its own): ${String(e.message).split('\n')[0]}`); }
      }
      try {
        const runsDir = path.join(home, 'runs');
        for (const id of runsToPrune(existsSync(runsDir) ? readdirSync(runsDir) : [], KEEP_RUNS)) rmSync(path.join(runsDir, id), { recursive: true, force: true });
      } catch (e) { log(`prune failed: ${e.message}`); }
      const lines = summaryLines(sum);
      for (const l of lines) log(l);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.map((l) => `- ${l}`).join('\n')}\n`);
      if (o.record) {
        const rec = recordOf(sum);
        runRecord({ division: 'testers', name: 'smoke-daily', status: rec.status, summary: rec.summary,
          record: { startedAt: started.toISOString(), finishedAt: new Date().toISOString(), counts: rec.counts, items: rec.items }, log });
      }
    }
    rmSync(lock, { force: true });
  }
  return sum.status === 'ok' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
