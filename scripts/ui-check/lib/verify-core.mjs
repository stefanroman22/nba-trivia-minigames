// Re-runs findings' acceptance criteria (verify.mjs, report.mjs --validate, probe.mjs).
// - API assertions ({ api, expect }): in this process with node fetch against the stack's Django (check-core/lib/api-assert.mjs),
//   a token minted per persona (accounts.mjs roles); Logic `lc` checks: one scripts/logic-check/run.mjs --only invocation;
// - browser assertions of ALL given findings: one `accept` Playwright invocation (the spec groups them per persona + viewport);
// - checks, batched across ALL findings: per check id the union of the projects any finding names, then one invocation
//   per distinct project set (--project list, --grep of every id with exactly that set; @perf ids in their own
//   invocation; one worker for mp or @perf), so ids never run on projects nobody asked for and no id × project twice.
//   With `reuse` (report.mjs --validate on unchanged app code) check × project results come from the audited run's
//   results.json instead; only the ones absent or skipped there re-run. verify.mjs never passes it.
// Each invocation writes into its own scratch run <runDir>/<area>/pw-<stamp>-<tag>/ (UI_CHECK_RUN = '<runId>/<area>/…'),
// where <runDir> is <home>/runs/<runId>, or <home>/adhoc/<ts>/ for a runId 'adhoc/<ts>' (verify.mjs --from),
// so the audited run's results.json is never touched. After reading it, the evidence crops are copied to
// <runDir>/<area>/shots/ and the scratch dir is deleted; the `latest` pointer is restored.
// An invocation that fails before producing any result (stack, mint or setup failure) throws: such an infra error
// must never turn into a verdict. The stack is ensured once by the caller (withStack), which stops only what it started.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { UIC_ROOT } from './run-id.mjs';
import { appRepo, ensureStack, readStack, stopStack } from './stack.mjs';
import { activePorts, formatPorts } from '../../check-core/lib/ports.mjs';
import { LOGIC_RUN, UIC, grepFor, installEmergencyStop, logicCheck, playwright } from './runner.mjs';
import { checkId, checkLabel, checkProjects, expectFailVerdict, readJson } from './findings.mjs';
import { isApiAssertion, runApiAssertion } from '../../check-core/lib/api-assert.mjs';
import { assertLocalApi, closeMinter, ensureAdmin, mintTokens, userForRole } from '../../check-core/lib/accounts.mjs';

const LATEST = path.join(UIC_ROOT, 'latest');
const RUNS = path.join(UIC_ROOT, 'runs');

/** Where a run id's verify/probe output lives: <home>/runs/<id>, or <home>/adhoc/<ts> for 'adhoc/<ts>' (no audited run). */
export const resultDir = (runId) => (runId.startsWith('adhoc/') ? path.join(UIC_ROOT, ...runId.split('/')) : path.join(RUNS, runId));
const isFail = (r) => r.status === 'failed' || r.status === 'timedOut';
const firstLine = (s) => String(s || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
const pad = (n) => String(n).padStart(2, '0');
const safe = (s) => String(s).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');

export function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

const readLatest = () => { try { return readFileSync(LATEST, 'utf8'); } catch { return null; } };
const restoreLatest = (v) => { if (v !== null && readLatest() !== v) { try { writeFileSync(LATEST, v); } catch { /* best effort */ } } };

/** Run fn with console output diverted to `log` (stack helper chatter stays out of the compact output). */
async function quietly(log, fn) {
  const orig = { log: console.log, warn: console.warn, error: console.error };
  const lines = [];
  console.log = console.warn = console.error = (...a) => lines.push(a.map(String).join(' '));
  try { return await fn(); } finally {
    Object.assign(console, orig);
    mkdirSync(path.dirname(log), { recursive: true });
    appendFileSync(log, lines.join('\n') + '\n');
  }
}

/**
 * The app checkout a run tested, from its run-meta.json (run.mjs records repo, mode and ports) → { repo, ports, gone }:
 * `repo` when that checkout still exists (a `--ref main` worktree), `ports` only when `mode` is the run's own mode;
 * null fields fall back to the caller's defaults. `gone` names a recorded checkout that no longer exists.
 */
export function runApp(runId, mode) {
  const meta = readJson(path.join(resultDir(runId), 'run-meta.json'), {}) || {};
  const repo = meta.repo && existsSync(path.join(meta.repo, 'package.json')) ? path.resolve(meta.repo) : null;
  const ports = meta.ports && meta.mode === mode ? meta.ports : null;
  return { repo, ports, gone: meta.repo && !repo ? meta.repo : null };
}

let active = null; // the running withStack call: { latest, stop }
let emergencyInstalled = false;

/**
 * Ensure the stack for `mode` once (quietly, into `log`) from `repo` on `ports` (defaults: UI_CHECK_REPO / the main
 * checkout, UI_CHECK_PORTS / the mode's; both are exported to the Playwright children), run fn(), then — unless keepStack — stop ONLY the processes
 * this call started (ensureStack().started; while it is still starting, the stack.json entries that appeared since).
 * A stack kept by an earlier --keep-stack call, or started by anyone else, keeps running. Ctrl+C / errors do the same
 * and restore the `latest` pointer.
 */
export async function withStack({ mode, keepStack, log, repo = null, ports = null }, fn) {
  if (!['dev', 'prod'].includes(mode)) throw new Error(`--mode must be dev or prod (got ${mode})`);
  process.env.UI_CHECK_MODE = mode;
  if (repo) process.env.UI_CHECK_REPO = path.resolve(repo);
  if (ports) process.env.UI_CHECK_PORTS = formatPorts(ports);
  const stackPorts = activePorts(mode);
  const latest = readLatest();
  const before = new Set(((readStack({ ports: stackPorts }) || {}).started || []).map((e) => e.pid));
  let mine = null;
  const ours = () => mine || ((readStack({ ports: stackPorts }) || {}).started || []).filter((e) => !before.has(e.pid));
  const stopOurs = () => { const only = ours(); return only.length ? stopStack({ only }) : []; };
  // One signal handler per process (verify runs a dev group, then a prod group): it stops the ACTIVE group's
  // processes. A handler per group would race — the first to finish calls process.exit before the other stops.
  active = { latest, stop: stopOurs };
  if (!emergencyInstalled) {
    emergencyInstalled = true;
    installEmergencyStop(keepStack, () => active && restoreLatest(active.latest), () => (active ? active.stop() : []));
  }
  try {
    try { mine = (await quietly(log, () => ensureStack(mode, { repo: appRepo(), ports: stackPorts, keepStack }))).started; } catch (e) { throw new Error(`stack (${mode}) did not come up: ${firstLine(e.message)} — see ${log}`); }
    return await fn();
  } finally {
    restoreLatest(latest);
    if (!keepStack) await quietly(log, stopOurs).catch(() => {});
    active = null;
  }
}

let perfCache = null;
/** Check ids whose test title carries @perf (they run on one worker, as run.mjs does). */
function perfIds() {
  if (perfCache) return perfCache;
  perfCache = new Set();
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.spec\.m?js$/.test(n)) for (const m of readFileSync(p, 'utf8').matchAll(/\[([A-Za-z][\w.-]*)\]\s*@perf\b/g)) perfCache.add(m[1]);
    }
  };
  walk(path.join(UIC, 'specs'));
  return perfCache;
}

const violationLine = (v) => `${v.rule} \`${v.selector}\` on ${v.route}: ${v.measured} (expected ${v.expected})`;

/** One check × project (null: any project, a Logic `lc` check without projects) → a criterion { kind, label, outcome, lines, shot }. */
function checkCriterion(id, project, results, sdir) {
  const label = checkLabel(id, project);
  const rs = results.filter((r) => r.checkId === id && (project === null || r.project === project));
  if (!rs.length) return { kind: 'check', label, outcome: 'error', lines: [{ ok: false, error: true, text: 'did not run (no test matched this id on this project)' }], shot: null };
  const bad = rs.find(isFail);
  if (bad) {
    const vs = bad.violations || [];
    const lines = vs.length ? vs.map((v) => ({ ok: false, error: false, text: violationLine(v) })) : [{ ok: false, error: false, text: firstLine(bad.error) || bad.status }];
    if (!vs.length && bad.status === 'timedOut') lines[0].text = `timed out: ${lines[0].text}`;
    const shot = (vs.find((v) => v.shot) || {}).shot || (bad.shots || [])[0];
    return { kind: 'check', label, outcome: 'fail', lines, shot: shot ? path.join(sdir, ...shot.split('/')) : null };
  }
  // test.fail(): the run counts the marked bug as passed (digest-reporter.mjs), but it is still there: never a pass here.
  const known = rs.find((r) => r.expectedFailure);
  if (known) {
    const shot = (known.shots || [])[0];
    return { kind: 'check', label, outcome: 'fail', lines: [{ ok: false, error: false, text: known.expectedFailure }], shot: shot ? path.join(sdir, ...shot.split('/')) : null };
  }
  if (rs.every((r) => r.status === 'skipped')) return { kind: 'check', label, outcome: 'error', lines: [{ ok: false, error: true, text: `skipped: ${rs[0].skipReason || 'no reason given'}` }], shot: null };
  return { kind: 'check', label, outcome: 'pass', lines: [{ ok: true, error: false, text: 'passed' }], shot: null };
}

/** A Logic criterion only the live site can answer: an LC-LIVE- id, or `projects` naming only `live`. */
export const isLiveOnly = (c) => !!c && 'lc' in c && (/^LC-LIVE-/.test(c.lc) || (Array.isArray(c.projects) && c.projects.length > 0 && c.projects.every((p) => p === 'live')));
export const LIVE_ONLY_TEXT = 'live-only: not evaluated locally — confirmed by the live cron after promotion (verify --live evaluates it)';

/** Copy a criterion's crop out of a scratch dir (deleted afterwards) to <runDir>/<area>/shots/. */
function keepShot(file, runId, area, name) {
  if (!file || !existsSync(file)) return null;
  const out = path.join(resultDir(runId), area, 'shots', `${safe(name)}.jpg`);
  mkdirSync(path.dirname(out), { recursive: true });
  copyFileSync(file, out);
  return out;
}

/**
 * Run the acceptance of `findings` ([{ id, acceptance, guards? }]) → [{ id, outcome, criteria, firstLine, asExpected,
 * kind, reason, guards }].
 * outcome 'pass' when every criterion passes, 'error' when one could not run cleanly, else 'fail'.
 * asExpected: expectFail ? expectFailVerdict (≥ 1 clean FAIL and no error; passing criteria become guards)
 *                        : every criterion passes (guards included — the fix-loop exit is all-pass).
 * Throws when an invocation produced no result at all (infra), so callers never record a verdict for it.
 * The stack must be up (withStack). area: 'verify' | 'probe' (scratch folder name).
 * reuse: { results, dir } — the audited run's results.json and run dir (report.mjs --validate only). say: progress lines.
 * live: evaluate live-only Logic criteria (isLiveOnly) against the live site (read-only); without it (and without a
 * reuse result for them) they are guards with outcome 'live-only' that neither pass nor fail: the outcome and the
 * expect-fail verdict are judged on the other criteria, and a finding with nothing else passes with LIVE_ONLY_TEXT.
 */
export async function verifyFindings(findings, { runId, expectFail = false, log, area = 'verify', mode = process.env.UI_CHECK_MODE || 'dev', keepScratch = false, reuse = null, say = console.log, live = false }) {
  const base = stamp();
  const env = { UI_CHECK_MODE: mode, UI_CHECK_KEEP_STACK: '1', UI_CHECK_STACK_READY: '1' };
  const scratches = [];
  const scratch = (tag) => {
    const dir = path.join(resultDir(runId), area, `pw-${base}-${safe(tag)}`);
    // UI_CHECK_RUN is relative to <home>/runs (run-id.mjs): an adhoc dir reads '../adhoc/<ts>/…'.
    const run = path.relative(RUNS, dir).split(path.sep).join('/');
    mkdirSync(dir, { recursive: true });
    scratches.push(dir);
    return { run, dir };
  };
  const crit = new Map(findings.map((f) => [f.id, []]));
  const latest = readLatest();
  try {
    // 1. Every browser assertion of every finding: one invocation (API assertions run in 1b, in this process).
    const items = findings.flatMap((f) => (f.acceptance.assertions || []).map((assertion, i) => ({
      findingId: f.id, n: i + 1, assertion, label: `${assertion.persona} ${assertion.viewport} ${assertion.route}`,
    })).filter((it) => !isApiAssertion(it.assertion)));
    if (items.length) {
      const { run, dir } = scratch('accept');
      const file = path.join(dir, 'assertions.json');
      writeFileSync(file, JSON.stringify(items, null, 2));
      const code = await playwright(['accept'], { workers: Math.min(4, items.length), env: { ...env, UI_CHECK_RUN: run, UI_CHECK_ASSERT_FILE: file }, log });
      const written = existsSync(path.join(dir, 'accept')) ? readdirSync(path.join(dir, 'accept')).filter((n) => n.endsWith('.json')).length : 0;
      if (code !== 0 && !written) {
        const setup = readJson(path.join(dir, 'results.json'), []).find((r) => /^stack-/.test(r.project) && isFail(r));
        throw new Error(`the accept invocation failed before any assertion ran (exit ${code}${setup ? `; ${setup.project}: ${firstLine(setup.error)}` : ''}) — infra, no verdict recorded; see ${log}`);
      }
      const results = readJson(path.join(dir, 'results.json'), []);
      for (const it of items) {
        const label = `assertion #${it.n}`;
        const r = readJson(path.join(dir, 'accept', `${it.findingId}-${it.n}.json`));
        if (r) crit.get(it.findingId).push({ kind: 'assertion', label, outcome: r.outcome, lines: r.lines, shot: r.shot ? path.join(dir, ...r.shot.split('/')) : null, url: r.url });
        else {
          const entry = results.find((x) => x.title.startsWith(`[ACCEPT ${it.findingId}#${it.n}]`));
          const why = entry ? `${entry.status}: ${firstLine(entry.error) || 'no result written'}` : `did not run (see ${log})`;
          crit.get(it.findingId).push({ kind: 'assertion', label, outcome: 'error', lines: [{ ok: false, error: true, text: why }], shot: null });
        }
      }
    }
    // 1b. API assertions ({ api, expect }): node fetch against the active stack's Django, a token minted per persona
    //     (guest: none; logic.admin promoted first). A status/path mismatch is a clean fail; a request that cannot be
    //     made, a non-local API base or a failed mint is an error.
    const apiItems = findings.flatMap((f) => (f.acceptance.assertions || []).map((assertion, i) => ({ findingId: f.id, n: i + 1, assertion }))
      .filter((it) => isApiAssertion(it.assertion)));
    if (apiItems.length) {
      const tokens = new Map(); // persona → access token | Error
      const tokenFor = async (persona) => {
        if (persona === 'guest') return null;
        if (!tokens.has(persona)) {
          try {
            const user = userForRole(persona);
            if (persona === 'logic.admin') await ensureAdmin(user);
            tokens.set(persona, (await mintTokens([user]))[user].access);
          } catch (e) { tokens.set(persona, e); }
        }
        const t = tokens.get(persona);
        if (t instanceof Error) throw t;
        return t;
      };
      try {
        let origin = null, originError = null;
        try { origin = assertLocalApi(readStack()?.api); } catch (e) { originError = e; }
        for (const it of apiItems) {
          const label = `assertion #${it.n}`;
          const errorOf = (text) => ({ kind: 'assertion', label, outcome: 'error', lines: [{ ok: false, error: true, text }], shot: null });
          if (originError) { crit.get(it.findingId).push(errorOf(firstLine(originError.message))); continue; }
          let token;
          try { token = await tokenFor(it.assertion.api.persona); } catch (e) { crit.get(it.findingId).push(errorOf(`token for ${it.assertion.api.persona}: ${firstLine(e.message)}`)); continue; }
          const r = await runApiAssertion(it.assertion, { origin, token });
          crit.get(it.findingId).push({ kind: 'assertion', label, outcome: r.outcome, lines: r.lines, shot: null, url: r.url });
        }
      } finally {
        closeMinter();
      }
    }
    // 2. Checks, across ALL findings: every check × project once. With `reuse` (the audited run's results.json, code
    //    unchanged since) a result that FAILED or passed there is the verdict; absent or skipped ones re-run. Re-runs are
    //    batched: per check id the union of the projects still needed, then ONE invocation per distinct project set
    //    (--grep of all its ids; @perf ids apart, on one worker, as in run.mjs; mp sets on one worker). Logic Check
    //    criteria ({ lc, projects? }) re-run in ONE `scripts/logic-check/run.mjs --only <ids>` invocation (2b).
    const source = new Map(); // `${id}|${project ?? '*'}` → { results, dir } the criterion is read from
    const need = new Map(); // ui check id → Set(project) to run
    const needLc = new Set(); // lc ids to run
    const liveOnly = new Set(); // srcKeys of live-only lc criteria left unevaluated (no --live, no reuse result)
    const srcKey = (id, p) => `${id}|${p ?? '*'}`;
    let reused = 0;
    for (const f of findings) for (const c of f.acceptance.checks || []) for (const p of checkProjects(c)) {
      const id = checkId(c);
      const lc = 'lc' in c;
      if (source.has(srcKey(id, p)) || liveOnly.has(srcKey(id, p)) || (lc ? needLc.has(id) : (need.get(id) || new Set()).has(p))) continue;
      const rs = reuse ? reuse.results.filter((r) => r.checkId === id && (p === null || r.project === p)) : [];
      if (rs.length && !rs.every((r) => r.status === 'skipped')) { source.set(srcKey(id, p), reuse); reused++; continue; }
      if (lc && !live && isLiveOnly(c)) { liveOnly.add(srcKey(id, p)); continue; }
      if (lc) { needLc.add(id); continue; }
      if (!need.has(id)) need.set(id, new Set());
      need.get(id).add(p);
    }
    const groups = new Map();
    for (const [id, ps] of need) {
      const projects = [...ps].sort();
      const perf = perfIds().has(id);
      const key = `${projects.join(',')}${perf ? ' @perf' : ''}`;
      if (!groups.has(key)) groups.set(key, { projects, perf, ids: [] });
      groups.get(key).ids.push(id);
    }
    if (reused || groups.size || needLc.size) say(`checks: ${reuse ? `${reused} check × project result(s) reused from the run's results.json · ` : ''}${groups.size} Playwright invocation(s)`
      + [...groups.values()].map((g) => `\n  [${g.projects.join(' ')}]${g.perf ? ' @perf' : ''} ${g.ids.join(', ')}`).join('')
      + (needLc.size ? `\n  logic-check ${[...needLc].join(', ')}` : ''));
    let k = 0;
    for (const { projects, perf, ids } of groups.values()) {
      const serial = perf || projects.some((p) => p.startsWith('mp@'));
      const { run, dir } = scratch(`checks-${++k}`);
      const code = await playwright(projects, { workers: serial ? 1 : Math.min(4, projects.length * ids.length), grep: grepFor(ids.join(',')), env: { ...env, UI_CHECK_RUN: run }, log });
      const results = readJson(path.join(dir, 'results.json'), []);
      if (code !== 0 && !results.some((r) => ids.includes(r.checkId))) {
        const setup = results.find((r) => /^stack-/.test(r.project) && isFail(r));
        throw new Error(`the check invocation for ${ids.join(', ')} failed before any check ran (exit ${code}${setup ? `; ${setup.project}: ${firstLine(setup.error)}` : ''}) — infra, no verdict recorded; see ${log}`);
      }
      for (const id of ids) for (const p of projects) source.set(srcKey(id, p), { results, dir });
    }
    // 2b. Logic Check criteria: one runner invocation into a scratch run (UI_CHECK_RUN), read with the same results.json
    //     shape. Until scripts/logic-check/run.mjs exists every lc criterion is an `error` (never a verdict).
    let lcMissing = false;
    if (needLc.size) {
      if (!existsSync(LOGIC_RUN)) lcMissing = true;
      else {
        const ids = [...needLc];
        const { run, dir } = scratch('logic');
        const code = await logicCheck(ids, { mode, env: { ...env, UI_CHECK_RUN: run }, log });
        const results = readJson(path.join(dir, 'results.json'), []);
        if (code !== 0 && !results.some((r) => needLc.has(r.checkId))) {
          throw new Error(`the logic-check invocation for ${ids.join(', ')} failed before any check ran (exit ${code}) — infra, no verdict recorded; see ${log}`);
        }
        for (const f of findings) for (const c of f.acceptance.checks || []) if ('lc' in c) for (const p of checkProjects(c)) if (!source.has(srcKey(c.lc, p))) source.set(srcKey(c.lc, p), { results, dir });
      }
    }
    for (const f of findings) for (const c of f.acceptance.checks || []) for (const p of checkProjects(c)) {
      const id = checkId(c);
      const s = source.get(srcKey(id, p));
      if (!s && liveOnly.has(srcKey(id, p))) {
        crit.get(f.id).push({ kind: 'check', label: checkLabel(id, p), outcome: 'live-only', guard: true, lines: [{ ok: true, error: false, text: LIVE_ONLY_TEXT }], shot: null });
        continue;
      }
      if (!s && 'lc' in c && lcMissing) {
        crit.get(f.id).push({ kind: 'check', label: checkLabel(id, p), outcome: 'error', lines: [{ ok: false, error: true, text: 'logic-check runner not installed (scripts/logic-check/run.mjs)' }], shot: null });
        continue;
      }
      crit.get(f.id).push(checkCriterion(id, p, s.results, s.dir));
    }
    // 3. Keep the evidence, drop the scratch runs.
    for (const [id, list] of crit) for (const c of list) c.shot = keepShot(c.shot, runId, area, `${id}-${c.label}`);
  } finally {
    restoreLatest(latest);
    if (!keepScratch) for (const d of scratches) { try { rmSync(d, { recursive: true, force: true }); } catch { /* a locked file: leave it */ } }
  }

  return findings.map((f) => {
    const guardSet = new Set(f.guards || []);
    const criteria = crit.get(f.id).map((c) => (guardSet.has(c.label) ? { ...c, guard: true } : c));
    // Live-only criteria left unevaluated neither pass nor fail: judge the rest; nothing else → pass, noted.
    const judged = criteria.filter((c) => c.outcome !== 'live-only');
    const waiting = criteria.filter((c) => c.outcome === 'live-only');
    const outcome = (judged.length ? judged.every((c) => c.outcome === 'pass') : waiting.length > 0) ? 'pass' : judged.some((c) => c.outcome === 'error') ? 'error' : 'fail';
    const bad = judged.find((c) => c.outcome !== 'pass');
    const liveNote = waiting.length ? ` · ${waiting.map((c) => c.label).join(', ')}: ${LIVE_ONLY_TEXT}` : '';
    const badLine = bad ? `${bad.label}${bad.guard ? ' (guard)' : ''}: ${(bad.lines.find((l) => !l.ok) || bad.lines[0] || { text: '' }).text}` : `${judged.length} criteria pass${liveNote}`;
    if (expectFail) {
      const v = expectFailVerdict(judged);
      const marked = criteria.map((c) => (v.guards.includes(c.label) ? { ...c, guard: true, note: 'guard (passes before fix)' } : c));
      return { id: f.id, outcome, firstLine: badLine, criteria: marked, ...v };
    }
    return { id: f.id, outcome, firstLine: badLine, criteria, asExpected: outcome === 'pass', kind: null, reason: null, guards: [...guardSet] };
  });
}

/** <runDir>/verify/<id>.json (<home>/adhoc/<ts>/verify/ for an 'adhoc/<ts>' run id): everything about one verification. */
export function writeDetail(runId, r, extra = {}) {
  const file = path.join(resultDir(runId), 'verify', `${r.id}.json`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...r, ...extra, at: new Date().toISOString() }, null, 2));
  return file;
}
