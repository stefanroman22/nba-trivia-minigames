#!/usr/bin/env node
// May an update of the checks be merged into dev without a person? (docs/testers/CHECK_COVERAGE.md "Without approval"). It answers
// for whoever would have to read the code: an update may add and correct checks, never make them easier.
//   node scripts/check-coverage/guard.mjs [--base origin/dev]     exit 0 = yes, 1 = no, with the reasons, 2 = it could not be read
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkIds, matches, strength } from './lib.mjs';
import { appParts, coverage } from './run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAP = 'scripts/check-coverage/map.json';
const CATALOGUES = ['scripts/ui-check/CHECKS.md', 'scripts/logic-check/CHECKS.md'];
const SPEC = /^scripts\/(ui|logic)-check\/specs\/(?!selftest|accept|test-site).*\.spec\.mjs$/;
const SMALL = /^(scripts\/test-[\w-]+\.mjs|multiplayer_server\/test\/.*\.js|backend\/(.*\/)?(tests\/.*|test_\w+)\.py)$/;
/** All an update may touch: checks, their catalogue and the map. Not the app, the lanes, the detectors, the workflows or this guard. */
const mayTouch = (f) => SPEC.test(f) || SMALL.test(f) || CATALOGUES.includes(f) || f === MAP || f === 'package.json' || /^scripts\/ui-check\/games\/[\w-]+\.mjs$/.test(f);

/** How much a small test tests: its assertions and how often it steps aside. */
export const weight = (src) => ({
  asserts: [...String(src).matchAll(/\bassert(?:\.\w+)?\s*\(|\bself\.assert\w+\s*\(|^\s*assert\s/gm)].length,
  off: [...String(src).matchAll(/\b(?:test|it|describe)\.(?:skip|todo)\b|\bskip\s*:|@(?:unittest\.)?skip\w*|\bskipTest\s*\(/g)].length,
});
const easier = (a, b) => b.asserts < a.asserts || b.off > a.off;

/**
 *   changed   every file that differs · parts, exists   what this version has: the parts of the app, (path) → boolean
 *   before, now   (path) → text, or null when it is not there
 *   problems  what the comparison still misses
 * → the reasons it may not be merged; none = it may.
 */
export function judge({ changed, parts, exists, before, now, problems = [] }) {
  const no = [], has = new Set(parts);
  for (const f of changed) if (!mayTouch(f)) no.push(`${f} is not a check`);
  for (const p of problems) no.push(p.text);
  const was = JSON.parse(before(MAP) ?? '{"features":[]}'), is = JSON.parse(now(MAP));
  if (is.stopRelease !== was.stopRelease) no.push('stopRelease was changed');
  const lost = (f) => [...(f.parts || []).filter((p) => !has.has(p)), ...(f.files || []).filter((p) => !exists(p))].length > 0;
  /** Did the app itself lose something this check or test stood for? The only reason to take one out or make it smaller. */
  const appLost = (kind, id) => was.features.some((f) => lost(f) && (f[kind] || []).some((c) => c === id || (kind === 'checks' && matches(c, id))));

  const old = new Map(was.features.map((f) => [f.name, f]));
  for (const f of is.features) {
    const o = old.get(f.name);
    if (f.gap && f.gap !== o?.gap && !f.checks?.length && !f.tests?.length) no.push(`${f.name}: an exception was written instead of a check`);
  }
  // a feature may be renamed or joined with another, but nothing the app still has may lose its proof
  const proof = (m, p) => m.features.filter((f) => [...(f.parts || []), ...(f.files || [])].includes(p)).flatMap((f) => [...(f.checks || []), ...(f.tests || [])]);
  for (const p of new Set(was.features.flatMap((f) => [...(f.parts || []), ...(f.files || [])]))) {
    if ((has.has(p) || exists(p)) && proof(was, p).length && !proof(is, p).length) no.push(`${p} is still in the app and has no check any more`);
  }

  const ids = (read) => checkIds(CATALOGUES.map((f) => read(f) ?? '').join('\n'));
  const nowIds = ids(now);
  for (const id of ids(before)) if (!nowIds.includes(id) && !appLost('checks', id)) no.push(`the check ${id} was removed, but what it checks is still in the app`);
  const specs = (read) => Object.assign({}, ...changed.filter((f) => SPEC.test(f)).map((f) => strength(read(f) ?? '')));
  const a = specs(before), b = specs(now);
  for (const [id, s] of Object.entries(a)) {
    if (appLost('checks', id)) continue;
    if (!b[id]) no.push(`the test of ${id} is gone`);
    else if (easier(s, b[id])) no.push(`the check ${id} became easier (${s.asserts} → ${b[id].asserts} assertions${b[id].off > s.off ? ', and it can be skipped' : ''})`);
  }
  for (const [id, s] of Object.entries(b)) if (!a[id] && !s.asserts && !/<…>/.test(id)) no.push(`the new check ${id} asserts nothing`);
  for (const f of changed.filter((x) => SMALL.test(x) && before(x) !== null)) {
    if (easier(weight(before(f)), weight(now(f) ?? '')) && !appLost('tests', f)) no.push(`the small test ${f} became easier or is gone`);
  }
  if (changed.includes('package.json')) {
    const [p, q] = [before, now].map((read) => JSON.parse(read('package.json')));
    const added = Object.keys(q.scripts).filter((k) => !(k in p.scripts));
    if (!added.every((k) => /^test:[\w-]+$/.test(k) && /^node (--experimental-strip-types )?scripts\/test-[\w-]+\.mjs$/.test(q.scripts[k]))) no.push('package.json: a new script that is not a small test');
    for (const k of added) delete q.scripts[k];
    for (const k of Object.keys(p.scripts)) if (!(k in q.scripts) && !exists(/scripts\/test-[\w-]+\.mjs/.exec(p.scripts[k])?.[0] ?? 'package.json')) delete p.scripts[k];
    if (JSON.stringify(p) !== JSON.stringify(q)) no.push('package.json: more than the scripts of small tests changed');
  }
  return no;
}

async function main(argv) {
  const base = argv[0] === '--base' && argv[1] ? argv[1] : 'origin/dev';
  if (argv.length && argv[0] !== '--base') throw new Error('usage: guard.mjs [--base <ref>]');
  const git = (args, may = false) => {
    const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0 && !may) throw new Error(`git ${args[0]}: ${String(r.stderr).trim().split('\n')[0]}`);
    return r.status === 0 ? r.stdout : null;
  };
  if (git(['status', '--porcelain']).trim()) throw new Error('commit first: it judges the commit, not the working tree');
  if (git(['merge-base', '--is-ancestor', base, 'HEAD'], true) === null) throw new Error(`${base} is not in this branch: merge it first`);
  const changed = git(['diff', '--name-only', '--no-renames', base, 'HEAD']).split('\n').filter(Boolean);
  const files = git(['ls-files']).split('\n').filter(Boolean), here = new Set(files);
  const no = judge({
    changed, parts: await appParts(files), exists: (f) => here.has(f), problems: (await coverage({ base: 'origin/main' })).problems,
    before: (f) => git(['show', `${base}:${f}`], true), now: (f) => git(['show', `HEAD:${f}`], true),
  });
  console.log(no.length ? `Not without a person:\n${no.map((x) => `- ${x}`).join('\n')}` : `May be merged: ${changed.length} file(s), no check became easier.`);
  return no.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (e) { console.error(`check-coverage guard: ${e.message}`); process.exitCode = 2; }
}
