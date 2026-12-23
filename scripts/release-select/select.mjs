#!/usr/bin/env node
// Which checks a release has to run (docs/testers/RELEASE_SELECTION.md): a small, isolated one only those its changes can
// affect, a big or unclear one everything. Numbers and lists: config.mjs.
//   node scripts/release-select/select.mjs [--base origin/main] [--head HEAD] [--last-full <file>] [--json] [--out <file>]
//        --last-full  JSON { "result": "pass", "at": "<ISO time>" } of the last full run on this line. Without it: full.
//        --out        also write the JSON there. The summary line goes to $GITHUB_STEP_SUMMARY when that is set.
//        Exit 0 whatever is chosen; anything that goes wrong is a full run. Exit 1 only when --out could not be written.
//   node scripts/release-select/select.mjs holes --selection <file> --failed <id,id>
//        checks that failed after a release and had been left out. Exit 0 = none, 1 = at least one, 2 = bad arguments, or
//        no hole but an id that is in no CHECKS.md.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fullRun } from './lib/output.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Read from this checkout, not from the candidate: they have to be the same there, or the ids would not fit. */
const CATALOGUE = ['src/utils/GameUtils.tsx', 'src/utils/roomSizes.ts', 'scripts/ui-check/CHECKS.md', 'scripts/logic-check/CHECKS.md'];

function git(args, { input, ok = [0] } = {}) {
  const r = spawnSync('git', args, { cwd: ROOT, input, maxBuffer: 1 << 29, windowsHide: true });
  if (r.error || !ok.includes(r.status)) throw new Error(`git ${args[0]}: ${r.error?.message || String(r.stderr).trim().split('\n')[0] || `exit ${r.status}`}`);
  return r;
}
const text = (r) => r.stdout.toString('utf8');

/** A commit's files, for lib/graph.mjs. The source files are read in one go. */
export function gitTree(sha) {
  const files = text(git(['ls-tree', '-r', '--name-only', '-z', sha])).split('\0').filter(Boolean);
  const code = files.filter((f) => /^(src\/.*\.(tsx?|jsx?|mjs|cjs|css)|backend\/.*\.py|tsconfig\.json|package\.json|next\.config\.\w+)$/.test(f));
  let cache = null;
  const load = () => {
    const buf = git(['cat-file', '--batch'], { input: code.map((f) => `${sha}:${f}\n`).join('') }).stdout;
    cache = new Map();
    let at = 0;
    for (const f of code) {
      const nl = buf.indexOf(10, at);
      const m = /^[0-9a-f]+ blob (\d+)$/.exec(buf.toString('utf8', at, nl));
      if (!m) throw new Error(`git cat-file: ${f} could not be read`);
      cache.set(f, buf.toString('utf8', nl + 1, nl + 1 + Number(m[1])));
      at = nl + 2 + Number(m[1]);
    }
  };
  return {
    listFiles: () => files,
    readFile: (f) => { if (!cache) load(); if (!cache.has(f)) throw new Error(`${f} is not in ${sha.slice(0, 7)}`); return cache.get(f); },
  };
}

/** Fills `o` with every flag that can be read, then throws the first problem. A blank value (an unset shell variable) is one. */
function parse(argv, flags, o) {
  let problem = null;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i], name = flag.replace(/^--/, '');
    if (!flag.startsWith('--') || !Object.hasOwn(flags, name)) { problem ??= `unknown argument ${flag}`; continue; }
    if (flags[name] === false) { o[name] = true; continue; }
    const value = argv[i + 1]?.startsWith('--') ? undefined : argv[++i];
    if (value?.trim()) o[name] = value; else problem ??= `${flag} needs a value`;
  }
  if (problem) throw new Error(problem);
}

/** The range → what lib/select.mjs needs. Throws when it is not a range this clone can answer for. */
function readRange(baseRef, headRef) {
  const sha = (ref) => text(git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { ok: [0, 1] })).trim() || (() => { throw new Error(`"${ref}" is not a commit here`); })();
  const base = sha(baseRef), head = sha(headRef);
  if (text(git(['rev-parse', '--is-shallow-repository'])).trim() !== 'false') throw new Error('this clone is shallow, so the range may be incomplete (check out with fetch-depth: 0)');
  if (git(['merge-base', '--is-ancestor', base, head], { ok: [0, 1] }).status) throw new Error(`${baseRef} is not contained in ${headRef}, so the range does not say what changes`);
  if (git(['diff', '--quiet', head, '--', ...CATALOGUE], { ok: [0, 1] }).status) throw new Error(`this checkout lists other games or checks than ${headRef}`);
  const parts = text(git(['diff', '--name-status', '--no-renames', '-z', base, head])).split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < parts.length; i += 2) changes.push({ status: parts[i], path: parts[i + 1] });
  return { base, head, changes, commits: Number(text(git(['rev-list', '--count', `${base}..${head}`]))), tree: gitTree(head) };
}

async function decide(argv, o) {
  try {
    parse(argv, { base: '', head: '', 'last-full': '', out: '', json: false }, o);
    delete process.env.UI_CHECK_REPO; // the game catalogue is this checkout's
    const { select } = await import('./lib/select.mjs');
    let lastFull = null;
    if (o['last-full']) { try { lastFull = JSON.parse(readFileSync(o['last-full'], 'utf8')); } catch { /* not known: full */ } }
    return select({ ...readRange(o.base ?? 'origin/main', o.head ?? 'HEAD'), lastFull });
  } catch (e) {
    return fullRun([{ code: 'error', text: `the range could not be read: ${String(e?.message ?? e).split('\n')[0]}` }], { base: o.base ?? null, head: o.head ?? null });
  }
}

async function holesCommand(argv) {
  let selection, failed, lib, universe;
  try {
    const o = {};
    parse(argv, { selection: '', failed: '' }, o);
    if (!o.selection) throw new Error('--selection needs a file');
    selection = JSON.parse(readFileSync(o.selection, 'utf8'));
    failed = String(o.failed ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!Array.isArray(selection.logic) || !Array.isArray(selection.ui)) throw new Error('--selection is not a selection file');
    if (!failed.length) throw new Error('--failed needs check ids');
    delete process.env.UI_CHECK_REPO; // the game catalogue is this checkout's
    lib = await import('./lib/select.mjs');
    universe = lib.universeOf();
  } catch (e) { console.error(`release-select holes: ${e.message}`); return 2; }
  const found = lib.holes(selection, failed, universe);
  for (const id of found.holes) console.log(`${id}: failed after the release and had been left out before it: a hole in the mapping, fix it in scripts/release-select/ in the same ticket`);
  for (const id of found.notRelease) console.log(`${id}: never runs before a release (live site, self-test or stand-in row), so it is no hole in the mapping`);
  for (const id of found.unknown) console.log(`${id}: unknown, no CHECKS.md has this id: check the spelling`);
  if (!found.holes.length && !found.unknown.length) console.log('no hole: every failed release check was among those chosen');
  return found.holes.length ? 1 : found.unknown.length ? 2 : 0;
}

async function main(argv) {
  if (argv[0] === 'holes') return holesCommand(argv.slice(1));
  const o = {};
  // An earlier selection must not stand in for this one, also when the arguments after it are bad.
  const outAt = argv.indexOf('--out');
  if (outAt >= 0 && argv[outAt + 1]) { try { rmSync(argv[outAt + 1], { force: true }); } catch { /* reported when it is written */ } }
  const r = await decide(argv, o);
  let code = 0;
  const json = `${JSON.stringify(r, null, 2)}\n`;
  if (o.out) { try { writeFileSync(o.out, json); } catch (e) { console.error(`release-select: --out was not written: ${e.message}`); code = 1; } }
  if (process.env.GITHUB_STEP_SUMMARY) { try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${r.summary}\n`); } catch { /* the line is printed below */ } }
  if (o.json) process.stdout.write(json);
  else {
    for (const c of r.checks) console.log(`${c.id}  —  ${c.why}`);
    for (const x of r.reasons) console.log(`${x.code}: ${x.text}`);
    console.log(r.summary);
  }
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
