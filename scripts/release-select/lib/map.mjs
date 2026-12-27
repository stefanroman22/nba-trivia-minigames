// One changed file → what it can affect: { services: [...], routes?: [...], groups?: [...] } | { full: true, code, why } | { none: true }.
// Anything without a clear answer is full.
import { API, DISPATCHERS, GROUPS, NO_CHECKS, OFFLINE_PY, ROUTES, SHARED } from '../config.mjs';
import { globToRegExp } from '../../team/lib/qa-map.mjs';
import { buildGraph, rendererGames } from './graph.mjs';

const pathMatches = (pattern, file) => globToRegExp(pattern).test(file);
const inList = (list, file) => list.some((p) => pathMatches(p, file));
const groupOf = (file) => Object.keys(GROUPS).find((g) => inList(GROUPS[g].files, file));
const full = (code, why) => ({ full: true, code, why });

/** What the mapping reads from a commit, each part once and only when a changed file needs it. */
export function context(tree) {
  const once = (fn) => { let v; return () => (v ??= { it: fn() }).it; };
  const python = once(() => tree.listFiles()
    .filter((f) => /^backend\/.*\.py$/.test(f) && !inList(OFFLINE_PY, f) && !pathMatches('**/migrations/**', f))
    .map((f) => ({ file: f, imports: [...tree.readFile(f).matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import[ \t]*(\([^)]*\)|[^\n]*)|import[ \t]+([^\n]*))/gm)] })));
  return { graph: once(() => buildGraph(tree)), renderers: once(() => rendererGames(tree)), python };
}

/** Server modules that import `file` (backend/users/leaderboard.py) → paths. */
export function pythonImporters(file, python) {
  const parts = file.replace(/^backend\//, '').replace(/\.py$/, '').split('/');
  const name = parts.at(-1), pkg = parts.slice(0, -1).join('.'), full_ = parts.join('.');
  const word = new RegExp(`\\b${name}\\b`);
  return python.filter(({ file: f, imports }) => f !== file && imports.some(([, from, names, plain]) => {
    if (plain) return new RegExp(`\\b${full_.replace(/\./g, '\\.')}\\b`).test(plain);
    const here = f.replace(/^backend\//, '').split('/').slice(0, -1);
    const dots = /^\.*/.exec(from)[0].length;
    const abs = dots ? [...here.slice(0, here.length - (dots - 1)), ...from.slice(dots).split('.').filter(Boolean)].join('.') : from;
    return abs === full_ || (abs === pkg && (word.test(names) || names.includes('*')));
  })).map((x) => x.file);
}

/** From the file up through everything that imports it, to the pages and games that show it. */
function walk(start, ctx) {
  const { importers, unsure } = ctx.graph();
  if (unsure) return full('graph', `the imports cannot be followed: ${unsure}`);
  const services = new Set(), groups = new Set(), routes = [], seen = new Set([start]), queue = [start];
  while (queue.length) {
    const f = queue.shift();
    const via = f === start ? start : `${start} is used by ${f}, which`;
    if (inList(SHARED, f)) return full('shared', `${via} is shared by the whole app`);
    const group = groupOf(f);
    if (group) { groups.add(group); continue; }
    if (ROUTES[f]) { ROUTES[f].forEach((s) => services.add(s)); routes.push(f); continue; }
    if (f.startsWith('src/app/')) { groups.add('site'); continue; } // a page or file with no mapping: every screen
    const games = ctx.renderers().get(f);
    games?.forEach((g) => services.add(`games.${g}`));
    const up = [...(importers.get(f) || [])].filter((i) => !(games && DISPATCHERS.includes(i)));
    if (!up.length && !games) return full('unmapped', `${via} is imported by nothing this can follow`);
    for (const u of up) if (!seen.has(u)) { seen.add(u); queue.push(u); }
  }
  return { services: [...services], routes, groups: [...groups] };
}

/** `change`: { status, path } of `git diff --name-status --no-renames`. */
export function mapFile({ status, path: file }, ctx) {
  if (inList(SHARED, file)) return full('shared', `${file} is shared by the whole app`);
  if (inList(NO_CHECKS, file)) return { none: true };
  if (!/^[AM]$/.test(status)) return full('removed', `${file} was removed, renamed or changed type`);
  if (API[file]) {
    const other = pythonImporters(file, ctx.python()).filter((f) => !API[file].importedBy.includes(f));
    return other.length ? full('unmapped', `${file} is also used by ${other.join(', ')}, which the mapping does not know`) : { services: API[file].services };
  }
  if (file.startsWith('multiplayer_server/') && groupOf(file)) return { services: [], groups: [groupOf(file)] };
  if (file.startsWith('src/')) return walk(file, ctx);
  return full('unmapped', `${file} has no mapping`);
}
