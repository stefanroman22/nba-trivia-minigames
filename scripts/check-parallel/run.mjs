#!/usr/bin/env node
// The checks side by side (docs/testers/PARALLEL_CHECKS.md). .github/workflows/checks-parallel.yml runs it; what each lane
// holds: lanes.mjs. It only reads and tests THIS checkout on its own machine: no ticket, no board, no secret.
//   node scripts/check-parallel/run.mjs plan [--scope full|needed] [--live <ref>] [--last <verdict.json>]
//        the lanes of this run as a GitHub matrix (`matrix=`, `lanes=`, `scope=`, `live=` in $GITHUB_OUTPUT). needed = only what the
//        changes since --live (origin/main) can touch (scripts/release-select). With --last, the verdict of an earlier run for
//        the same live version: what passed there and the commits since cannot touch counts, so only what failed there and what
//        those commits touch runs. Whenever any of it is unclear it is a full run.
//   node scripts/check-parallel/run.mjs players [--live <ref>]
//        which test-site checks this release needs (`checks=`): always the solo one; online and sign-up when touched
//   node scripts/check-parallel/run.mjs lane <id | json> [--home <dir>] [--ports django=…,socket=…,web=…] [--repo <dir>]
//        one lane → <home>/lane-<id>.json. A failing check runs once more on its own: passed then = listed as flaky. Exit 0 =
//        passed, 1 = failed or not everything ran, 2 = bad arguments. --repo tests another checkout with these checks.
//   node scripts/check-parallel/run.mjs report --dir <dir> --lanes <json> [--scope <text>] [--live <sha>] [--out <file>]
//        every lane-*.json under <dir> → the summary page; exit 1 when a lane failed or is missing. --out: the same as JSON,
//        for the release gate (scripts/release-gate); `result=pass|fail` in $GITHUB_OUTPUT
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { PORT_SETS, formatPorts, parsePorts } from '../check-core/lib/ports.mjs';
import { FIRST, LANES, RETRY_CAP } from './lanes.mjs';
import { runSmall } from './small.mjs';
import { assess, combine, inLane, listTests, markdown, matches, matrixOf, narrowed, playersFor, usable, verdict } from './lib.mjs';

const say = (m) => console.log(`check-parallel: ${m}`);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const output = (o) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(o).map(([k, v]) => `${k}=${String(v).replace(/\s*[\r\n]+\s*/g, ' ')}\n`).join('')); };
const headOf = (dir) => String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout || '').trim();

function flags(argv, allowed) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    if (!allowed.includes(a.slice(2)) || argv[i + 1] === undefined) throw new Error(`${a}: unknown, or without a value`);
    o[a.slice(2)] = argv[++i];
  }
  return o;
}

const shaOf = (ref) => String(spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();

/** What the commits since `base` can touch (scripts/release-select) → its selection; full when it cannot be read. */
function selectSince(base) {
  const r = spawnSync(process.execPath, ['scripts/release-select/select.mjs', '--json', '--base', base], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
  try { return JSON.parse(r.stdout); } catch { return { mode: 'full', reasons: [{ text: 'what the changes touch could not be worked out' }] }; }
}

async function plan(argv) {
  const o = flags(argv, ['scope', 'live', 'last']);
  if (!['full', 'needed', undefined].includes(o.scope)) throw new Error('--scope full|needed');
  const live = shaOf(o.live || 'origin/main'), head = headOf(ROOT);
  let lanes = LANES, scope = 'Every check on every screen size.';
  if (o.scope === 'needed') {
    const last = usable(o.last ? readJson(o.last) : null, { live, isAncestor: (sha) => spawnSync('git', ['merge-base', '--is-ancestor', sha, head], { cwd: ROOT }).status === 0 });
    const { ALWAYS } = await import('../release-select/config.mjs');
    let s;
    if (last?.sha === head) s = { mode: 'small', ...ALWAYS, reasons: [{ text: 'no change since then' }] };
    else s = selectSince(last?.sha || live || 'origin/main');
    if (s.mode === 'small') {
      const failed = (last?.failing || []).map((f) => f.id).filter((id) => !id.startsWith('SRC-')); // the small tests (SRC-) run every time
      s = { ...s, ui: [...s.ui, ...failed.filter((id) => !id.startsWith('LC-'))], logic: [...s.logic, ...failed.filter((id) => id.startsWith('LC-'))] };
      const { narrow, universeOf } = await import('../release-select/lib/select.mjs');
      const all = [...new Set([...universeOf(), ...failed])];
      const tests = { ui: listTests('ui'), logic: listTests('logic') };
      // An id is not run at every size: a lane left without a test is no machine.
      lanes = narrowed(LANES, (patterns) => narrow(patterns, s, all)).filter((l) => l.small || ['ui', 'logic'].some((k) => tests[k].some((t) => inLane(l, k, t))));
      if (lanes.every((l) => l.small)) throw new Error('the selection left no test to run');
      scope = last ? `The rest passed on ${last.sha.slice(0, 7)}. Again: ${last.failing.length ? `what failed there (${last.failing.map((f) => f.id).join(', ')}), and ` : ''}what was changed since can touch (${s.reasons[0].text}).` : `Only what the changes since the live version can touch: ${s.reasons[0].text}.`;
    } else scope = `Every check: ${s.reasons[0].text}.`;
  }
  say(`${scope} ${lanes.length} lanes: ${lanes.map((l) => l.id).join(', ')}`);
  output({ matrix: JSON.stringify(matrixOf(lanes)), lanes: JSON.stringify([FIRST, ...lanes].map(({ id, title }) => ({ id, title }))), scope, live });
  return 0;
}

function players(argv) {
  const o = flags(argv, ['live']);
  const s = selectSince(o.live || 'origin/main');
  const checks = playersFor(s);
  say(`test players: ${checks.join(', ')} (${s.reasons[0].text})`);
  output({ checks: checks.join(',') });
  return 0;
}

async function lane(argv) {
  const o = flags(argv, ['home', 'ports', 'repo']);
  const what = o._[0] || '';
  const l = what.startsWith('{') ? JSON.parse(what) : [FIRST, ...LANES].find((x) => x.id === what);
  if (!l) throw new Error(`lane "${what}" is not one of ${[FIRST, ...LANES].map((x) => x.id).join(', ')}`);
  const started = Date.now();
  const home = path.resolve(o.home || path.join(uicHome(), 'parallel', l.id));
  const repo = path.resolve(o.repo || ROOT);
  const ports = o.ports || formatPorts(PORT_SETS.prod);
  parsePorts(ports);
  mkdirSync(home, { recursive: true });
  const out = path.join(home, `lane-${l.id}.json`);
  rmSync(out, { force: true }); // an earlier run's file must not speak for this one
  const env = { ...process.env, UI_CHECK_HOME: home, UI_CHECK_PORTS: ports };
  for (const k of ['UI_CHECK_RUN', 'UI_CHECK_CHECKER', 'UI_CHECK_REPO', 'UI_CHECK_STACK_READY', 'UI_CHECK_APPEND', 'UI_CHECK_MODE']) delete env[k];
  /** One checker run → { code, results }; its output goes to the console as it comes. */
  const run = (args) => new Promise((done) => {
    const c = spawn(process.execPath, [...args, '--mode', 'prod', '--repo', repo, '--ports', ports, '--keep-stack'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    c.stdout.on('data', (d) => { text += d; process.stdout.write(d); });
    c.on('error', () => done({ code: -1, results: null }));
    c.on('close', (code) => {
      const dir = [...text.matchAll(/^(?:ui|logic)-check: digest (.+)$/gm)].pop()?.[1].trim();
      done({ code: code ?? -1, results: dir ? readJson(path.join(path.dirname(dir), 'results.json')) : null });
    });
  });
  const uiArgs = (only, vp = l.ui.vp) => ['scripts/ui-check/run.mjs', '--suite', l.ui.suites, '--vp', vp, '--only', only.join(','), '--no-skip-blocked', '--skips-ok', ...(l.ui.perf ? ['--perf', l.ui.perf] : [])];
  const args = (kind, only, vp) => (kind === 'logic' ? ['scripts/logic-check/run.mjs', '--only', only.join(',')] : uiArgs(only, vp));
  const total = { passed: 0, skipped: 0, failing: [], flaky: [], infra: null };
  const save = () => {
    const f = { lane: l.id, sha: headOf(repo), minutes: Math.round((Date.now() - started) / 6000) / 10, ...total };
    writeFileSync(out, `${JSON.stringify(f, null, 2)}\n`);
    return f;
  };
  try {
    if (l.small) Object.assign(total, await runSmall(repo, 'origin/main'));
    for (const kind of ['logic', 'ui'].filter((k) => l[k])) {
      const expected = listTests(kind, env).filter((t) => inLane(l, kind, t));
      if (!expected.length) { say(`${kind}: nothing in this lane for these changes`); continue; }
      // Only what this lane has a test for: UI check calls an id without one a wrong id, and a small selection names checks of
      // every size and kind.
      const asked = (kind === 'logic' ? l.logic : l.ui.only).filter((p) => expected.some((t) => matches([p], t.id)));
      const r = await run(args(kind, asked));
      const a = assess(expected, r.results, r.code);
      total.passed += a.passed; total.skipped += a.skipped;
      if (a.infra) total.infra = a.infra;
      total.failing.push(...a.failing);
      save(); // a lane that runs out of time still names what failed
      if (!a.failing.length) continue;
      if (new Set(a.failing.map((t) => t.id)).size > RETRY_CAP) { say(`more than ${RETRY_CAP} checks failed: something basic is broken, none runs again`); continue; }
      say(`${a.failing.length} test(s) failed, each check once more on its own`);
      for (const [id, ts] of Map.groupBy(a.failing, (t) => t.id)) {
        const second = await run(args(kind, [id], [...new Set(ts.map((t) => t.project.split('@')[1]))].join(',')));
        const again = assess(ts, second.results, second.code);
        const bad = (t) => again.infra || again.failing.some((x) => x.project === t.project && x.title === t.title);
        total.failing = total.failing.filter((t) => !ts.includes(t) || bad(t));
        total.flaky.push(...ts.filter((t) => !bad(t)));
      }
    }
  } catch (e) { total.infra = String(e.message).split('\n')[0]; }
  spawnSync(process.execPath, ['scripts/ui-check/run.mjs', '--stop', '--ports', ports], { cwd: ROOT, env, stdio: 'ignore' });
  const f = save();
  const summary = `${l.title}: ${f.passed} passed, ${f.failing.length} failed, ${f.flaky.length} flaky${f.infra ? ` · ${f.infra}` : ''} · ${f.minutes} min`;
  say(summary);
  for (const t of f.failing) say(`FAILED ${t.id} at ${t.project} (${t.rules.join(', ') || 'see the log'})`);
  // on GitHub also as a note on the job: readable where the artifacts are not
  if (process.env.GITHUB_ACTIONS) for (const [id, ts] of Map.groupBy(f.failing, (t) => t.id)) console.log(`::error title=${id}::${[...new Set(ts.map((t) => t.project))].join(' ')} ${[...new Set(ts.flatMap((t) => t.rules))].join(' ').replace(/[%\r\n]/g, ' ')}`);
  return f.failing.length || f.infra ? 1 : 0;
}

function report(argv) {
  const o = flags(argv, ['dir', 'lanes', 'scope', 'live', 'out']);
  if (!o.dir || !o.lanes) throw new Error('report: --dir and --lanes are needed');
  const files = existsSync(o.dir) ? readdirSync(o.dir, { recursive: true }).filter((n) => /^lane-.+\.json$/.test(path.basename(n))).map((n) => readJson(path.join(o.dir, n))) : [];
  const sha = headOf(ROOT);
  const all = combine(JSON.parse(o.lanes), files, sha);
  const v = verdict(all, { sha, live: o.live || null, scope: o.scope || '' });
  const md = markdown(all, { sha, scope: o.scope || '', leftOut: v.leftOut });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
  if (o.out) writeFileSync(o.out, `${JSON.stringify(v, null, 2)}\n`);
  output({ result: all.ok ? 'pass' : 'fail' });
  return all.ok ? 0 : 1;
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  const fn = { plan, players, lane, report }[cmd];
  if (!fn) throw new Error('usage: run.mjs plan | players | lane <id> | report --dir <dir> --lanes <json>');
  process.exitCode = await fn(rest);
} catch (e) { console.error(`check-parallel: ${e.message}`); process.exitCode = 2; }
