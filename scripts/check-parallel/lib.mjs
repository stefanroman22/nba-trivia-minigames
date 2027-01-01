// The decisions of the parallel checks, pure but for listTests (scripts/check-parallel/run.mjs does the rest).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from '../check-core/lib/home.mjs';
import { MP_PAIRS, VIEWPORTS } from '../ui-check/lib/viewports.mjs';
import { grepFor } from '../ui-check/lib/runner.mjs';
import { LANES, timeoutMin } from './lanes.mjs';

const PW_CLI = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const idOf = (title) => (/\[([A-Za-z][\w.-]*)\]/.exec(title) || [])[1] || null;
export const matches = (patterns, id) => new RegExp(`^${grepFor(patterns.join(','))}$`).test(`[${id}]`);

/** Every test of a checker as Playwright lists it → [{ id, project, title, perf }]. `kind`: ui | logic. */
export function listTests(kind, env = process.env) {
  const r = spawnSync(process.execPath, [PW_CLI, 'test', '-c', `scripts/${kind}-check`, '--list', '--reporter=json'], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  let doc;
  try { doc = JSON.parse(r.stdout); } catch { throw new Error(`the ${kind} tests could not be listed: ${String(r.stderr || r.stdout).trim().split('\n')[0]}`); }
  if (doc.errors?.length) throw new Error(`the ${kind} tests could not be listed: ${String(doc.errors[0].message).split('\n')[0]}`);
  const out = [];
  const walk = (s) => {
    for (const x of s.suites || []) walk(x);
    for (const t of s.specs || []) for (const p of t.tests) out.push({ id: idOf(t.title), project: p.projectName, title: t.title, perf: /@perf\b/.test(t.title) });
  };
  walk(doc);
  return out.filter((t) => t.id && !/^(selftest|stack-|accept|live$|test-site$|guest-live@)/.test(t.project));
}

/** The Playwright projects of a lane's `ui` part. */
export function projectsOf({ suites, vp }) {
  const names = vp === 'all' ? Object.keys(VIEWPORTS) : vp.split(',');
  return suites.split(',').flatMap((s) => (s === 'multiplayer' ? names.filter((n) => MP_PAIRS[n]).map((n) => `mp@${n}`) : names.map((n) => `${s}@${n}`)));
}

/** Is this listed test one of the lane's? */
export function inLane(lane, kind, t) {
  if (kind === 'logic') return !!lane.logic && matches(lane.logic, t.id);
  if (!lane.ui || !projectsOf(lane.ui).includes(t.project) || !matches(lane.ui.only, t.id)) return false;
  return lane.ui.perf ? t.perf === (lane.ui.perf === 'only') : true;
}

/** Tests in no lane, or in more than one → one line each. */
export function holes(tests, kind, lanes = LANES) {
  return tests.flatMap((t) => {
    const by = lanes.filter((l) => inLane(l, kind, t)).map((l) => l.id);
    return by.length === 1 ? [] : [`${t.id} at ${t.project}: ${by.length ? `in ${by.join(' and ')}` : 'in no lane'}`];
  });
}

/** The lanes, each kept to the check ids of a small selection (scripts/release-select); a lane with nothing left is dropped. `narrow`: its function. The small tests always run. */
export function narrowed(lanes, narrow) {
  return lanes.flatMap((l) => {
    if (l.small) return [l];
    const n = { ...l, ...(l.logic ? { logic: narrow(l.logic) } : {}), ...(l.ui ? { ui: { ...l.ui, only: narrow(l.ui.only) } } : {}) };
    return n.logic?.length || n.ui?.only.length ? [n] : [];
  });
}

export const matrixOf = (lanes) => ({ include: lanes.map((l) => ({ id: l.id, title: l.title, timeout: timeoutMin(l), lane: JSON.stringify(l) })) });

const FAILED = ['failed', 'timedOut', 'interrupted'];
/**
 * What a lane should have run against what it brought back. Every listed test needs a result: a check that vanished is not
 * a pass. → { failing: [{ id, project, title }], passed, skipped, infra: null | why }
 */
export function assess(expected, results, code) {
  const key = (id, project, title) => `${project} ${id} ${title}`;
  const got = new Map((results || []).filter((r) => r?.checkId && !/^stack-/.test(String(r.project))).map((r) => [key(r.checkId, r.project, r.title), r]));
  const infra = [], failing = [];
  let passed = 0, skipped = 0;
  const lost = [];
  for (const t of expected) {
    const r = got.get(key(t.id, t.project, t.title));
    if (!r) lost.push(`${t.id} at ${t.project}`);
    else if (FAILED.includes(r.status)) failing.push({ id: t.id, project: t.project, title: t.title, rules: [...new Set((r.violations || []).map((v) => v.rule))] });
    else if (r.status === 'skipped') skipped++;
    else passed++;
  }
  if (code !== 0 && code !== 1) infra.push(`the checker could not run (exit ${code})`);
  if (code === 1 && !failing.length && !lost.length) infra.push('the checker failed without naming a check');
  if (lost.length) infra.push(`${lost.length} of ${expected.length} tests gave no result (${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ', …' : ''})`);
  return { failing, passed, skipped, infra: infra.join('; ') || null };
}

/** All lanes' files → { ok, rows }, in the order of `lanes`; the first one is the reachability check. A lane without a file did not finish. */
export function combine(lanes, files, sha) {
  const file = (l) => files.find((x) => x?.lane === l.id);
  const first = lanes[0] && file(lanes[0]);
  const started = first && !first.infra && !first.failing.length;
  const rows = lanes.map((l) => {
    const f = file(l);
    const infra = !f ? (started ? 'did not finish' : 'not started, the first check did not pass') : f.sha !== sha ? 'tested another commit' : f.infra;
    return { id: l.id, title: l.title, minutes: f?.minutes ?? null, passed: f?.passed ?? 0, skipped: f?.skipped ?? 0, failing: f?.failing || [], flaky: f?.flaky || [], infra, page: f?.page || '' };
  });
  return { ok: rows.length > 0 && rows.every((r) => !r.infra && !r.failing.length), rows };
}

const words = (t) => t.title.replace(/^\s*\[[^\]]*\]|\s?@[a-z]+\b/g, '').trim().slice(0, 140);
/**
 * All lanes as the release gate and the next run read them: one entry per check, with the sizes it failed at. `live`: the
 * version players had when this ran. `leftOut`: the lanes nothing of ran.
 */
export function verdict({ ok, rows }, { sha, live = null, scope = '' }) {
  const by = (k) => [...Map.groupBy(rows.flatMap((r) => r[k]), (t) => t.id)].map(([id, ts]) => ({ id, where: [...new Set(ts.map((t) => t.project.split('@')[1] || 'backend'))].join(', '), words: words(ts[0]) }));
  return {
    result: ok ? 'pass' : 'fail', sha, live, scope, passed: rows.reduce((n, r) => n + r.passed, 0), failing: by('failing'), flaky: by('flaky'),
    unchecked: rows.filter((r) => r.infra).map((r) => ({ title: r.title, why: r.infra })), leftOut: LANES.filter((l) => !rows.some((r) => r.id === l.id)).map((l) => l.title),
  };
}

/**
 * An earlier verdict this run may build on, or null: the same live version, a commit this one contains, and every part
 * finished (a part that did not run says nothing about what would have failed).
 */
export function usable(v, { live, isAncestor }) {
  const ok = v && live && v.live === live && /^[0-9a-f]{40}$/.test(v.sha || '') && ['pass', 'fail'].includes(v.result) && Array.isArray(v.failing) && v.failing.every((f) => /^[\w.-]+$/.test(f?.id || ''))
    && Array.isArray(v.unchecked) && !v.unchecked.length && (v.result === 'pass') === !v.failing.length;
  return ok && isAncestor(v.sha) ? v : null;
}

/** The test-site checks (scripts/test-site) a release needs, by its selection. */
export function playersFor(s) {
  if (s?.mode !== 'small') return ['TS-SOLO-01', 'TS-ONLINE-01', 'TS-SIGNUP-01'];
  const any = (re) => [...s.logic, ...s.ui].some((id) => re.test(id));
  return ['TS-SOLO-01', ...(any(/^(MP-(?!LOOK)|LC-ROOMS-)/) ? ['TS-ONLINE-01'] : []), ...(any(/^(AC-\*|AC-SIGNUP|LC-SIGNUP)/) ? ['TS-SIGNUP-01'] : [])];
}

/** The run's summary page (public: check ids and what they test, no screenshots). */
export function markdown({ ok, rows }, { sha, scope, leftOut = [] }) {
  const all = (k) => rows.flatMap((r) => r[k]);
  const grouped = (list) => [...Map.groupBy(list, (t) => t.id)].map(([id, ts]) => `- **${id}** at ${[...new Set(ts.map((t) => t.project.split('@')[1] || 'the backend'))].join(', ')}: ${words(ts[0])}${ts[0].rules?.length ? ` (${[...new Set(ts.flatMap((t) => t.rules))].join(', ')})` : ''}`);
  const o = [`## ${ok ? 'All checks passed' : 'Not everything passed'} on ${sha.slice(0, 7)}`, '', scope, ''];
  if (all('failing').length) o.push('### Failed twice', ...grouped(all('failing')), '');
  const broken = rows.filter((r) => r.infra);
  if (broken.length) o.push('### Could not be checked', ...broken.map((r) => `- **${r.title}**: ${r.infra}`), '');
  if (all('flaky').length) o.push('### Failed once, passed on the second try', ...grouped(all('flaky')), '');
  if (leftOut.length) o.push('### Not run: not needed for these changes', ...leftOut.map((t) => `- ${t}`), '');
  o.push('| Part | Result | Passed | Failed | Minutes |', '|---|---|---|---|---|');
  for (const r of rows) o.push(`| ${r.title} | ${r.infra ? 'not finished' : r.failing.length ? 'failed' : 'passed'} | ${r.passed} | ${r.failing.length} | ${r.minutes ?? '-'} |`);
  for (const r of rows) if (r.page) o.push('', r.page.trim());
  return `${o.join('\n')}\n`;
}
