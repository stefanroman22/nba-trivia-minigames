// The release gate's decisions, pure (scripts/release-gate/run.mjs does the I/O; tests: ../gate.test.mjs).
// It fails closed: a release passes only when every job of the selection reported, on the released commit, that every
// check it lists ran and passed. Whatever cannot be read counts as blocked.
//
// gate-<id>.json, one per job: { job, sha, minutes, infra, checks: [{ id, vp, words, outcome }] }
//   outcome  pass | flaky (failed, then passed when run again on its own) | fail
//   infra    null, or why the job's result cannot be trusted (the app did not start, a check did not run): blocked
import { checkOutcomes } from '../../smoke/lib/smoke-state.mjs';
import { AFTER_RELEASE, DEFAULT_TIMEOUT_MIN, GATE_JOBS, RETRY_CAP } from './selection.mjs';

const uniq = (a) => [...new Set(a)];
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Does a selection pattern (`*` within an id) name this check id? The checkers' own --only rule (ui-check/lib/runner.mjs grepFor). */
export function matches(pattern, id) {
  const re = String(pattern).split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[\\w.-]*');
  return new RegExp(`^${re}$`).test(String(id));
}

/** Every id documented in a CHECKS.md (the backticked first cell of a table row). A family row keeps its placeholders. */
export const documentedIds = (md) => [...String(md).matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((m) => m[1]);

/** A family row's id (`MP-GAME-<game>`) as one concrete id, so a pattern can be tried on it. */
const sample = (id) => id.replace(/<[a-z]+>/g, 'x');

/** `families` (id prefixes) against the selection → the problems, one line each ([] = every id is in exactly one job). */
export function coverage(ids, families, jobs = GATE_JOBS) {
  const out = [];
  for (const id of uniq(ids).filter((i) => !AFTER_RELEASE.test(i) && families.some((f) => i.startsWith(f)))) {
    const by = jobs.filter((j) => [...(j.logic || []), ...(j.ui || [])].some((p) => matches(p, sample(id)))).map((j) => j.id);
    if (by.length !== 1) out.push(by.length ? `${id} is run by ${by.join(' and ')}: once is enough` : `${id} is run by no job`);
  }
  return out;
}

/**
 * The ids a run of `patterns` has to bring back one by one: every documented id of a family that runs whole. A family row
 * with a placeholder (`MP-GAME-<game>`) names no single id; its pattern still has to match something (assess).
 */
export const mustRun = (documented, families, patterns) =>
  uniq(documented.filter((id) => !/[<>]/.test(id) && families.some((f) => id.startsWith(f)) && patterns.some((p) => matches(p, id))));

/** The workflow's matrix. */
export const matrix = (jobs = GATE_JOBS) => ({
  include: jobs.map((j) => ({ id: j.id, title: j.title, timeoutMin: j.timeoutMin || DEFAULT_TIMEOUT_MIN, postgres: j.postgres || '' })),
});

/** The viewport (or multiplayer pair) of a UI check result: its project is `<suite>@<vp>`. */
const vpOf = (r) => String(r.project || '').split('@')[1] || '';

/**
 * One checker run read against what it was asked to run.
 *   patterns  the selection's ids · gaps  ids that must not exist · vps  UI check's viewports, null for Logic Check
 *   must      ids that each need a result (mustRun): a pattern of ten checks is not proved by nine
 *   code      the runner's exit code · results  its results.json (null when there is none)
 * → { failing, passing: [{ id, vp, words }], infra }. `infra` is set when the run does not prove every pattern:
 * the runner could not run, a pattern matched nothing, a documented check gave no result, a check was skipped or is missing on a viewport.
 */
export function assess({ patterns, must = [], gaps = [], vps = null, code, results }) {
  const list = (Array.isArray(results) ? results : []).filter((r) => r?.checkId && !/^stack-/.test(String(r.project || '')));
  const mine = list.filter((r) => patterns.some((p) => matches(p, r.checkId)));
  const o = checkOutcomes(mine);
  const describe = (id) => {
    const rows = mine.filter((r) => r.checkId === id);
    const bad = rows.filter((r) => r.status === 'failed' || r.status === 'timedOut');
    const where = uniq((bad.length ? bad : rows).map(vpOf).filter(Boolean));
    return { id, vp: vps ? where.join(', ') : '', words: oneLine(String(rows[0]?.title || id).replace(/^\s*\[[^\]]*\]|\s@[a-z]+\b/g, ' ')) || id };
  };
  const failing = o.failing.map(describe), passing = o.passing.map(describe);
  const infra = [];
  if (code !== 0 && code !== 1) infra.push(`the checks could not run (exit ${code})`);
  else if (code === 1 && !failing.length) infra.push('the runner failed without naming a check');
  if (!list.length) infra.push('nothing ran');
  else {
    for (const p of patterns) if (!mine.some((r) => matches(p, r.checkId))) infra.push(`${p} did not run`);
    for (const id of must) if (!mine.some((r) => r.checkId === id)) infra.push(`${id} did not run`);
    for (const id of uniq(mine.map((r) => r.checkId))) {
      const ran = mine.filter((r) => r.checkId === id && r.status !== 'skipped');
      const missing = vps ? vps.filter((v) => !ran.some((r) => vpOf(r) === v)) : [];
      if (!ran.length) infra.push(`${id} was skipped`);
      else if (missing.length) infra.push(`${id} did not run on ${missing.join(', ')}`);
    }
    for (const r of list) if (gaps.some((g) => matches(g, r.checkId))) infra.push(`${r.checkId}: this one cannot be checked yet`);
  }
  return { failing, passing, infra: infra.length ? uniq(infra).join('; ') : null };
}

/** More failures than the cap: something basic broke, retrying each would only take the time. */
export const retriable = (failing, cap = RETRY_CAP) => failing.length <= cap;

/** The job's checks after its retries. `passedAgain`: the failing ids whose second run, on its own, passed. */
export const outcomes = ({ failing, passing, passedAgain = [] }) => [
  ...failing.map((c) => ({ ...c, outcome: passedAgain.includes(c.id) ? 'flaky' : 'fail' })),
  ...passing.map((c) => ({ ...c, outcome: 'pass' })),
];

const GOOD = ['pass', 'flaky'];
/** Is this job's file a pass? (Anything it says that is not known to be good is not.) */
export const jobPassed = (f) => !!f && !f.infra && Array.isArray(f.checks) && f.checks.length > 0 && f.checks.every((c) => GOOD.includes(c?.outcome));

/**
 * All jobs' files → the verdict: { result: pass | fail, sha, mode, description, jobs, failing, flaky, passed }.
 *   files       the parsed gate-<id>.json files (an unreadable one is simply absent)
 *   jobsResult  GitHub's own result of the parallel jobs, when known: a file left by an earlier attempt of the same run
 *               must not stand in for a job that crashed this time
 */
export function verdict({ files, sha, mode = 'release', jobsResult = null, jobs = GATE_JOBS }) {
  const rows = jobs.map((j) => {
    const f = (files || []).find((x) => x?.job === j.id);
    let infra = null;
    if (!f) infra = 'did not report (it crashed, was cancelled or ran out of time)';
    else if (!sha || f.sha !== sha) infra = `tested ${String(f.sha || 'an unknown commit').slice(0, 7)}, not the commit being released`;
    else if (f.infra) infra = oneLine(f.infra);
    else if (!Array.isArray(f.checks) || !f.checks.length) infra = 'reported no check';
    const checks = (Array.isArray(f?.checks) ? f.checks : []).map((c) => ({ job: j.id, id: String(c?.id), vp: c?.vp || '', words: oneLine(c?.words || c?.id), outcome: GOOD.includes(c?.outcome) ? c.outcome : 'fail' }));
    return { id: j.id, title: j.title, minutes: f?.minutes ?? null, infra, checks, ok: !infra && jobPassed(f) };
  });
  const all = rows.flatMap((r) => r.checks);
  const failing = all.filter((c) => c.outcome === 'fail');
  const flaky = all.filter((c) => c.outcome === 'flaky');
  const clean = rows.length > 0 && rows.every((r) => r.ok);
  const stopped = clean && jobsResult !== null && jobsResult !== 'success' ? `the parallel jobs ended "${jobsResult}"` : null;
  const result = clean && !stopped ? 'pass' : 'fail';
  const passed = all.length - failing.length;
  const why = [...failing.map((c) => c.id), ...rows.filter((r) => r.infra).map((r) => `job ${r.id} did not finish`), ...(stopped ? [stopped] : [])];
  const description = cut(result === 'pass' ? `${plural(passed, 'check')} passed${flaky.length ? `, ${flaky.length} only on the second try` : ''}` : `blocked: ${uniq(why).join(', ')}`, 140);
  return { result, sha, mode, description, stopped, jobs: rows.map(({ checks, ...r }) => ({ ...r, checks: checks.length })), failing, flaky, passed };
}

/** The verdict report reads when the gate stopped before it wrote one. */
export const noVerdict = (sha, mode = 'release', jobs = GATE_JOBS) => verdict({ files: [], sha, mode, jobs });

const checkLine = (c) => `- **${c.id}**${c.vp ? ` (${c.vp})` : ''}: ${c.words}`;
const infraLines = (v) => [...v.jobs.filter((j) => j.infra).map((j) => `- **${j.title}**: ${j.infra}`), ...(v.stopped ? [`- ${v.stopped}`] : [])];

/** The job summary (public: check ids and what they test, nothing else). */
export function summaryMarkdown(v) {
  const s7 = String(v.sha || '?').slice(0, 7);
  const lines = [`## Release gate: ${v.result === 'pass' ? 'passed' : 'blocked'}`, ''];
  lines.push(v.result === 'pass'
    ? `Every selected check passed on ${s7} (${plural(v.passed, 'check')}).`
    : `${s7} may not be released: what is listed here failed, or could not be checked.`);
  if (v.mode === 'test') lines.push('', 'Test run: nothing is promoted, whatever the result.');
  if (v.failing.length) lines.push('', '### Failed', ...v.failing.map(checkLine));
  const infra = infraLines(v);
  if (infra.length) lines.push('', '### Could not be checked', ...infra);
  if (v.flaky.length) lines.push('', '### Flaky: failed, then passed when run again on its own', ...v.flaky.map(checkLine));
  lines.push('', '| Job | Result | Checks | Minutes |', '|---|---|---|---|');
  for (const j of v.jobs) lines.push(`| ${j.title} | ${j.ok ? 'passed' : 'blocked'} | ${j.checks} | ${j.minutes ?? '-'} |`);
  return `${lines.join('\n')}\n`;
}

/** What stopped the release, in plain words, for the inbox and the run record. */
const whatFailed = (v) => [...v.failing.map((c) => `${cut(c.words, 110)} (${c.id})`), ...v.jobs.filter((j) => j.infra).map((j) => `"${j.title}" could not be checked: ${cut(j.infra, 110)}`), ...(v.stopped ? [v.stopped] : [])];

/**
 * The owner's inbox item for a blocked release, or null. One per commit: the board refreshes an open item with the same
 * division and title (scripts/lib/board-model.mjs openItem), so the title holds the commit and nothing that can differ
 * between two runs of it.
 */
export function inboxItem(v, runUrl = null) {
  if (v.result === 'pass') return null;
  const what = whatFailed(v);
  const shown = what.slice(0, 4);
  return {
    kind: 'failed', division: 'testers', key: `release-gate:${v.sha}`,
    title: `Release blocked: checks failed on ${String(v.sha).slice(0, 7)}`,
    why: cut(`Nothing went live. ${shown.join('; ')}${what.length > shown.length ? `; and ${what.length - shown.length} more` : ''}.`, 600),
    look: runUrl,
  };
}

/** The run record (division testers, name release-gate). `skip`: the owner releases without the gate, { sha, reason, actor }. */
export function recordOf(v, skip = null) {
  if (skip) {
    return { status: 'skipped', summary: cut(`${oneLine(skip.actor)} released ${String(skip.sha).slice(0, 7)} without the release gate. Reason: ${oneLine(skip.reason)}`, 300), counts: {}, items: [] };
  }
  const s7 = String(v.sha).slice(0, 7);
  const unchecked = v.jobs.filter((j) => j.infra).length;
  const counts = { passed: v.passed, failing: v.failing.length, flaky: v.flaky.length, notChecked: unchecked };
  const items = [
    ...v.failing.map((c) => ({ title: `${c.id}: ${cut(c.words, 150)}`, result: 'failed', ref: '' })),
    ...v.jobs.filter((j) => j.infra).map((j) => ({ title: `${j.title}: ${cut(j.infra, 150)}`, result: 'failed', ref: '' })),
    ...v.flaky.map((c) => ({ title: `${c.id}: passed only on the second try`, result: 'passed', ref: '' })),
  ];
  if (v.result === 'pass') {
    return { status: 'ok', counts, items, summary: `The release gate passed ${s7}: login, profile, every game and online play work (${plural(v.passed, 'check')}${v.flaky.length ? `, ${v.flaky.length} only on the second try` : ''}).` };
  }
  const parts = [v.failing.length ? `${plural(v.failing.length, 'check')} failed` : '', unchecked ? `${plural(unchecked, 'part')} could not be checked` : '', v.stopped || ''].filter(Boolean);
  return { status: 'failed', counts, items, summary: `The release gate blocked ${s7}: ${parts.join(' and ')}. Nothing went live.` };
}

/**
 * May this report write to the board? Only for a real promotion: a test run (its mode, or a ci-test branch) prints and
 * writes nothing, whatever it was called with.
 */
export const mayWrite = ({ mode, ref = '', dryRun = false }) => !dryRun && mode === 'release' && !/^refs\/heads\/ci-test\//.test(ref);
