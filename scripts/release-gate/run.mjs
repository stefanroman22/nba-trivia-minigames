#!/usr/bin/env node
// The release gate (docs/testers/README.md "Release gate"): the checks a commit has to pass before it may reach players,
// picked in lib/selection.mjs, run by the existing checkers on a production build of THIS checkout (its own sqlite, a
// local relay, no secret). .github/workflows/release-gate-run.yml runs it; decisions are in lib/gate.mjs.
//   node scripts/release-gate/run.mjs matrix
//        the parallel jobs as a GitHub matrix (also `matrix=` in $GITHUB_OUTPUT). Exit 1 when a check of a family that
//        must run whole (EVERY) is in no job: a gate with a hole does not start.
//   node scripts/release-gate/run.mjs job <id> [--ports django=…,socket=…,web=…] [--home <dir>] [--out <file>]
//        one job of the selection → gate-<id>.json (default <home>/gate-<id>.json). Each checker runs once, then every
//        failing check once more on its own (none when more than RETRY_CAP failed). The file is written before the retries too, so a job that
//        runs out of time still names what failed. Exit 0 = the job passed, 1 = it
//        blocks the release, 2 = bad arguments. Home: <uicHome>/release-gate/<id>; child output goes to its
//        logs/gate-<id>.log, the console shows check ids only (the repo and its logs are public).
//   node scripts/release-gate/run.mjs verdict --dir <dir> --sha <sha> [--mode release|test] [--jobs-result <r>] [--out <file>]
//        every gate-*.json → verdict.json, the job summary, `result=pass|fail` and `description=` in $GITHUB_OUTPUT.
//        Exit 0 whatever the verdict (the workflow turns red on `result`), 2 = bad arguments.
//   node scripts/release-gate/run.mjs report --verdict <file> --sha <sha> --run-url <url> [--dry-run]
//   node scripts/release-gate/run.mjs report --skipped --sha <sha> --actor <login> --reason <text> --run-url <url> [--dry-run]
//        the run record (testers / release-gate) and, for a blocked release, one inbox item. A missing verdict file is a
//        blocked release. A test run (its mode, or a ci-test/** branch) prints both and writes nothing.
//        Exit 0; the record and the item are best effort there (what blocks a release is the commit status). With --skipped
//        the record is the condition: it is read back from the board, exit 1 when it is not there or may not be written.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { parsePorts } from '../check-core/lib/ports.mjs';
import { LOGIC_CHECKS_MD, UI_CHECKS_MD } from '../check-core/lib/services.mjs';
import { needsYou, runRecord, takeToken } from '../check-core/lib/team-state.mjs';
import { allRuns } from '../lib/board-model.mjs';
import { openStore } from '../lib/board-store.mjs';
import { EVERY, GATE_JOBS, GATE_PORTS } from './lib/selection.mjs';
import { assess, coverage, documentedIds, inboxItem, jobPassed, matrix, mayWrite, mustRun, noVerdict, outcomes, recordOf, retriable, summaryMarkdown, verdict } from './lib/gate.mjs';

/**
 * The jobs this run is about, read here once and handed to every command: `matrix` starts them, `job` runs one,
 * `verdict` expects a result from each. A narrower list per release would replace this value (and has to be the same for
 * all three, or the verdict waits for jobs that never started: blocked). Today it is always the whole selection.
 */
const JOBS = GATE_JOBS;

const say = (m) => console.log(`release-gate: ${m}`);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const output = (o) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(o).map(([k, v]) => `${k}=${String(v).replace(/\s*[\r\n]+\s*/g, ' ')}\n`).join('')); };
/** Every check id the two CHECKS.md files document. */
const documentedChecks = () => [LOGIC_CHECKS_MD, UI_CHECKS_MD].flatMap((f) => documentedIds(readFileSync(f, 'utf8')));
const SHA_RE = /^[0-9a-f]{40}$/;

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const FLAGS = {
    matrix: [], job: ['ports', 'home', 'out'], verdict: ['dir', 'sha', 'mode', 'jobs-result', 'out'],
    report: ['verdict', 'sha', 'run-url', 'actor', 'reason'],
  };
  if (!FLAGS[cmd]) throw new Error('usage: run.mjs matrix | job <id> | verdict --dir <dir> --sha <sha> | report --verdict <file> --sha <sha>');
  const o = { cmd };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (cmd === 'job' && !a.startsWith('--') && !o.id) { o.id = a; continue; }
    if (cmd === 'report' && (a === '--skipped' || a === '--dry-run')) { o[a.slice(2)] = true; continue; }
    if (!a.startsWith('--') || !FLAGS[cmd].includes(a.slice(2))) throw new Error(`${cmd}: unknown argument ${a}`);
    if (rest[i + 1] === undefined) throw new Error(`${a} needs a value`);
    o[a.slice(2)] = rest[++i];
  }
  if (cmd === 'job') {
    if (!JOBS.some((j) => j.id === o.id)) throw new Error(`job: "${o.id ?? ''}" is not one of ${JOBS.map((j) => j.id).join(', ')}`);
    o.ports ||= GATE_PORTS;
    parsePorts(o.ports);
  }
  if (cmd === 'verdict' && !o.dir) throw new Error('verdict: --dir is required');
  if ((cmd === 'verdict' || cmd === 'report') && !SHA_RE.test(o.sha || '')) throw new Error(`${cmd}: --sha must be a full commit id`);
  if (cmd === 'verdict' && !['release', 'test'].includes(o.mode ||= 'release')) throw new Error('--mode release|test');
  if (cmd === 'report' && o.skipped && !(o.actor && o.reason)) throw new Error('report --skipped: --actor and --reason are required');
  if (cmd === 'report' && !o.skipped && !o.verdict) throw new Error('report: --verdict is required');
  return o;
}

/** The checker invocation for some ids of a job. `kind`: logic | ui. */
export function checkerArgs(entry, kind, ids, ports) {
  const common = ['--only', ids.join(','), '--mode', 'prod', '--ref', '.', '--keep-stack', '--no-skip-blocked', '--ports', ports];
  return kind === 'logic' ? ['scripts/logic-check/run.mjs', ...common] : ['scripts/ui-check/run.mjs', '--suite', entry.suites, '--vp', entry.vp, ...common];
}

/** One child, its output to the log file → { code, lines }. A signal or a failed start is code -1: never a pass. */
function child(cmd, args, { logFile, env = process.env, shell = false }) {
  return new Promise((resolveP) => {
    appendFileSync(logFile, `\n> ${[cmd, ...args].join(' ')}\n`);
    const c = spawn(cmd, args, { cwd: ROOT, env, shell, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    const onData = (d) => { text += d; appendFileSync(logFile, d); };
    c.stdout.on('data', onData); c.stderr.on('data', onData);
    c.on('error', (e) => { appendFileSync(logFile, `${e.message}\n`); resolveP({ code: -1, lines: [] }); });
    c.on('close', (code) => resolveP({ code: code ?? -1, lines: text.split(/\r?\n/) }));
  });
}

/**
 * One job → the gate-<id>.json object. `run(kind, ids)` → { code, results } and `runCommand()` → { code } do the work
 * (injected by the tests). `documented`: the ids of the CHECKS.md files. `save(object)` gets what is known so far, always
 * in a state that blocks: it is what the verdict reads when the job is stopped before its end.
 */
export async function runJob(entry, { run, runCommand, documented, save = () => {}, log = say }) {
  if (entry.command) {
    const first = await runCommand();
    let outcome = first.code === 0 ? 'pass' : 'fail';
    const checks = () => [{ id: entry.id, vp: '', words: entry.title, outcome }];
    if (outcome === 'fail') {
      save({ infra: null, checks: checks() });
      log(`${entry.id} failed (exit ${first.code}): running it once more`);
      if ((await runCommand()).code === 0) outcome = 'flaky';
    }
    log(`${entry.id}: ${outcome}`);
    return { infra: null, checks: checks() };
  }
  const vpsOf = (kind) => (kind === 'ui' ? entry.vp.split(',') : null);
  const failing = [], passing = [];
  const passedAgain = [];
  let infra = null;
  const checks = () => outcomes({ failing: failing.map(({ kind: _kind, ...c }) => c), passing, passedAgain });
  const kinds = ['logic', 'ui'].filter((k) => entry[k]?.length);
  for (const kind of kinds) {
    const patterns = entry[kind];
    const gaps = kind === 'ui' ? entry.gaps || [] : [];
    const r = await run(kind, [...patterns, ...gaps]);
    const a = assess({ patterns, must: mustRun(documented, EVERY, patterns), gaps, vps: vpsOf(kind), ...r });
    failing.push(...a.failing.map((c) => ({ ...c, kind })));
    passing.push(...a.passing);
    log(`${kind}: ${a.passing.length} passed, ${a.failing.length} failed${a.failing.length ? ` (${a.failing.map((c) => c.id).join(', ')})` : ''}${a.infra ? ` · ${a.infra}` : ''}`);
    if (a.infra) { infra = `${kind === 'ui' ? 'UI check' : 'Logic Check'}: ${a.infra}`; break; } // blocked already; the next checker would meet the same stack
    if (kind !== kinds.at(-1)) save({ infra: 'stopped before every check had run', checks: checks() });
  }
  if (failing.length && !infra) {
    save({ infra, checks: checks() });
    if (!retriable(failing)) log(`${failing.length} checks failed: something basic is broken, none is run again`);
    else {
      for (const c of failing) {
        const r = await run(c.kind, [c.id]);
        const a = assess({ patterns: [c.id], vps: vpsOf(c.kind), ...r });
        const ok = r.code === 0 && !a.infra && !a.failing.length && a.passing.some((x) => x.id === c.id);
        if (ok) passedAgain.push(c.id);
        log(`${c.id} on its own: ${ok ? 'passed (flaky)' : 'failed again'}`);
      }
    }
  }
  return { infra, checks: checks() };
}

async function cmdJob(o) {
  const entry = JOBS.find((j) => j.id === o.id);
  const started = Date.now();
  const home = path.resolve(o.home || path.join(uicHome(), 'release-gate', entry.id));
  const out = path.resolve(o.out || path.join(home, `gate-${entry.id}.json`));
  mkdirSync(path.join(home, 'logs'), { recursive: true });
  mkdirSync(path.dirname(out), { recursive: true });
  const logFile = path.join(home, 'logs', `gate-${entry.id}.log`);
  writeFileSync(logFile, '');
  rmSync(out, { force: true }); // an earlier run's file must not speak for this one
  // Each checker run picks its own run id, in this job's home and on this job's ports.
  const env = { ...process.env, UI_CHECK_HOME: home, UI_CHECK_PORTS: o.ports };
  for (const k of ['UI_CHECK_RUN', 'UI_CHECK_CHECKER', 'UI_CHECK_REPO', 'UI_CHECK_STACK_READY', 'UI_CHECK_APPEND', 'UI_CHECK_MODE']) delete env[k];
  const node = (args) => child(process.execPath, args, { logFile, env });
  const stop = () => node(['scripts/ui-check/run.mjs', '--stop', '--ports', o.ports]);
  const run = async (kind, ids) => {
    const r = await node(checkerArgs(entry, kind, ids, o.ports));
    const dg = r.lines.map((l) => /^(?:ui|logic)-check: digest (.+)$/.exec(l)).filter(Boolean).pop();
    return { code: r.code, results: dg ? readJson(path.join(path.dirname(dg[1].trim()), 'results.json')) : null };
  };
  const sha = String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).stdout || '').trim();
  say(`${entry.id} (${entry.title}) on ${sha.slice(0, 7)} · ports ${o.ports} · log ${logFile}`);
  let known = null; // the last thing written
  const save = (r) => {
    known = r;
    const file = { job: entry.id, sha, minutes: Math.round((Date.now() - started) / 6000) / 10, ...r };
    writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
    return file;
  };
  let r;
  try {
    if (!entry.command) {
      await stop();
      // A server that is not ours on these ports would be tested instead of this commit (the stack reuses what listens).
      // The relay of a job that just ended takes 3 s to close (multiplayer_server SIGTERM), hence the short wait.
      const { isPortOpen } = await import('../check-core/lib/stack.mjs');
      const until = Date.now() + 10_000;
      for (const [name, port] of Object.entries(parsePorts(o.ports))) {
        while (await isPortOpen(port)) {
          if (Date.now() > until) throw new Error(`port ${port} (${name}) is already in use`);
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }
    r = await runJob(entry, { run, save, documented: documentedChecks(), runCommand: () => child(entry.command, [], { logFile, env, shell: true }) });
  } catch (e) {
    r = { infra: String(e.message).split('\n')[0], checks: known?.checks || [] };
    say(`stopped: ${r.infra}`);
  } finally {
    if (!entry.command) await stop();
  }
  const file = save(r);
  say(`${entry.id}: ${jobPassed(file) ? 'passed' : 'blocks the release'} · ${file.checks.length} check(s) · ${file.minutes} min · ${out}`);
  return jobPassed(file) ? 0 : 1;
}

function cmdVerdict(o) {
  const names = existsSync(o.dir) ? readdirSync(o.dir).filter((n) => /^gate-[\w-]+\.json$/.test(n)) : [];
  const v = verdict({ files: names.map((n) => readJson(path.join(o.dir, n))).filter(Boolean), sha: o.sha, mode: o.mode, jobsResult: o['jobs-result'] || null, jobs: JOBS });
  writeFileSync(path.resolve(o.out || path.join(o.dir, 'verdict.json')), `${JSON.stringify(v, null, 2)}\n`);
  const md = summaryMarkdown(v);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
  console.log(`result=${v.result}\ndescription=${v.description}`);
  output({ result: v.result, description: v.description });
  return 0;
}

/** What `report` writes → { record, item, write }. */
export function reportPlan(o, v, ref = process.env.GITHUB_REF || '') {
  const url = o['run-url'] || null;
  const skip = o.skipped ? { sha: o.sha, reason: o.reason, actor: o.actor } : null;
  return { record: { ...recordOf(v, skip), url }, item: skip ? null : inboxItem(v, url), write: mayWrite({ mode: skip ? 'release' : v.mode, ref, dryRun: o['dry-run'] }) };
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
    v = readJson(o.verdict);
    if (!v?.result || v.sha !== o.sha) { say(`no verdict for ${o.sha.slice(0, 7)} in ${o.verdict}: the gate stopped before it had one`); v = noVerdict(o.sha, 'release', JOBS); }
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

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.error(`release-gate: ${e.message}`); return 2; }
  if (o.cmd === 'matrix') {
    const holes = coverage(documentedChecks(), EVERY);
    if (holes.length) { for (const h of holes) console.error(`release-gate: ${h} (scripts/release-gate/lib/selection.mjs)`); return 1; }
    const m = JSON.stringify(matrix(JOBS));
    console.log(m);
    output({ matrix: m });
    return 0;
  }
  if (o.cmd === 'job') return cmdJob(o);
  return o.cmd === 'verdict' ? cmdVerdict(o) : cmdReport(o);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
