// The decision, pure: what changed + the last full run → the checks to run. Any doubt is a full run.
import { ALSO, ALWAYS, MAX_COMMITS, MAX_LAST_FULL_AGE_DAYS, MAX_SERVICES, NOT_A_RELEASE_CHECK, ROUTE_CHECKS } from '../config.mjs';
import { PLACEHOLDER, checksForServices, loadServiceMaps } from '../../check-core/lib/services.mjs';
import { visibleGames } from '../../ui-check/lib/games-catalog.mjs';
import { grepFor } from '../../ui-check/lib/runner.mjs';
import { context, mapFile } from './map.mjs';
import { fullRun, summaryLine } from './output.mjs';

const uniq = (a) => [...new Set(a)];
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const kindOf = (id) => (id.startsWith('LC-') ? 'logic' : 'ui');

/** Does a pattern (`*` within an id) name this check id? The checkers' own --only rule. */
export const matches = (pattern, id) => new RegExp(`^${grepFor(pattern)}$`).test(`[${id}]`);

/** A pattern another one already covers is dropped (`GM-wordle-share` next to `GM-wordle-*`); ALWAYS ids stay by name. */
const compact = (ids, keep) => ids.filter((id) => keep.includes(id) || !ids.some((p) => p !== id && p.includes('*') && matches(p, id.replace(/\*/g, 'x'))));

/** The two CHECKS.md files and the playable games ("coming soon" is a tile, not a game: ui-check/lib/guest.mjs). */
export const loadCatalogue = () => ({ maps: loadServiceMaps(), games: visibleGames().filter((g) => g.id !== 'coming-soon') });

/**
 * Every release check, family rows written out per game → Map<id, services>. `scenarios` false keeps a game's scenarios as
 * one `--only` pattern (`GM-wordle-*`); true lists each (`GM-wordle-perfect`, …; a game may not have all of them).
 */
export function expand({ maps, games }, { scenarios = false } = {}) {
  const rows = maps.flatMap((m) => [...m]);
  const ids = new Set(rows.map(([id]) => id));
  const out = new Map();
  for (const [id, services] of rows) {
    if (NOT_A_RELEASE_CHECK.test(id)) continue;
    if (!id.includes('<game>')) { out.set(id, services); continue; }
    for (const g of games) {
      if (id.startsWith('MP-') && !g.online) continue;
      if (id === 'GM-SHARE-ALL-<game>' && ids.has(`GM-${g.id}-share`)) continue; // the daily games have their own share check
      const one = id.replace('<game>', g.id);
      const list = !one.includes('<scenario>') ? [one] : scenarios ? PLACEHOLDER.scenario.replace(/^\(\?:|\)$/g, '').split('|').map((s) => one.replace('<scenario>', s)) : [one.replace('<scenario>', '*')];
      for (const x of list) out.set(x, services.map((s) => (s === 'games.<game>' ? `games.${g.id}` : s)));
    }
  }
  for (const id of out.keys()) if (/[<>]/.test(id)) throw new Error(`CHECKS.md: ${id} has a placeholder this cannot fill`);
  return out;
}

/** Why the last full run does not count, or null. */
export function lastFullProblem(lastFull, now) {
  if (!lastFull || typeof lastFull !== 'object') return 'the last full run on this line is not known';
  if (lastFull.result !== 'pass') return `the last full run did not pass (${lastFull.result ?? 'no result'})`;
  const at = typeof lastFull.at === 'string' ? Date.parse(lastFull.at) : NaN;
  const age = (now - at) / 86_400_000;
  if (!Number.isFinite(age) || age < 0) return `the date of the last full run cannot be used (${lastFull.at ?? 'none'})`;
  return age > MAX_LAST_FULL_AGE_DAYS ? `the last full run is older than ${MAX_LAST_FULL_AGE_DAYS} days` : null;
}

/**
 *   changes    [{ status, path }] of the range · commits  how many it has · tree  the candidate's files (lib/graph.mjs)
 *   lastFull   { result: 'pass' | …, at: ISO time } of the last full run on this line, null when not known
 * → { version, mode, base, head, commits, reasons, services, checks, logic, ui, leftOut, summary } (docs/testers/RELEASE_SELECTION.md)
 */
export function select({ changes, commits, tree, lastFull = null, now = Date.now(), base = null, head = null, catalogue = null }) {
  const meta = { base, head, commits: commits ?? null };
  try {
    const cat = catalogue || loadCatalogue();
    const reasons = [];
    const last = lastFullProblem(lastFull, +now);
    if (last) reasons.push({ code: 'last-full', text: last });
    if (!Number.isInteger(commits) || commits < 0) reasons.push({ code: 'commits', text: 'the number of commits is not known' });
    else if (commits > MAX_COMMITS) reasons.push({ code: 'commits', text: `${commits} commits, more than ${MAX_COMMITS}` });
    if (!Array.isArray(changes) || !changes.length) return fullRun([...reasons, { code: 'no-changes', text: 'no changed file was found' }], meta);

    const ctx = context(tree);
    const onlineGames = cat.games.filter((g) => g.online).map((g) => g.id);
    const from = new Map(); // service → the first file that brought it
    const routes = new Map(); // page → the first file that reached it
    const counted = new Set(); // the relay's games are one thing, not ten
    for (const c of changes) {
      const r = mapFile(c, ctx, { onlineGames });
      if (r.full) { reasons.push({ code: r.code, text: r.why, file: c.path }); continue; }
      for (const p of r.routes || []) if (!routes.has(p)) routes.set(p, c.path);
      for (const s of r.services || []) {
        if (!from.has(s)) from.set(s, c.path);
        if (!(r.relay && s.startsWith('games.'))) counted.add(s);
      }
    }
    const services = [...from.keys()];
    if (counted.size > MAX_SERVICES) reasons.push({ code: 'services', text: `${counted.size} services affected, more than ${MAX_SERVICES}` });
    if (reasons.length) return fullRun(reasons, { ...meta, services });
    return smallRun({ from, routes, cat, meta, files: changes.length });
  } catch (e) {
    return fullRun([{ code: 'error', text: `the selection failed: ${String(e?.message ?? e).split('\n')[0]}` }], meta);
  }
}

function smallRun({ from, routes, cat, meta, files }) {
  const all = expand(cat);
  const services = [...from.keys()];
  const why = new Map([...ALWAYS.logic, ...ALWAYS.ui].map((id) => [id, 'always runs']));
  const add = (id, service, note = '') => { if (!why.has(id)) why.set(id, `${service}${note}: ${from.get(service)}`); };
  const playable = new Set(cat.games.map((g) => `games.${g.id}`));
  const active = services.filter((s) => !s.startsWith('games.') || playable.has(s));
  for (const s of active) {
    for (const id of checksForServices([s], [all])) add(id, s);
    for (const id of [...(ALSO[s] || []), ...(s.startsWith('games.') ? ALSO['games.*'] : [])]) add(id, s, ' (also looks at it)');
  }
  for (const [page, file] of routes) for (const id of ROUTE_CHECKS[page] || []) if (!why.has(id)) why.set(id, `looks at ${page}: ${file}`);
  const always = [...ALWAYS.logic, ...ALWAYS.ui];
  const ids = compact([...why.keys()], always);
  const checks = ids.map((id) => ({ id, kind: kindOf(id), why: why.get(id) }));
  const leftOut = [...all.keys()].filter((id) => !ids.some((p) => matches(p, id.replace(/\*/g, 'x'))));
  const hidden = services.filter((s) => !active.includes(s));
  const reasons = [{
    code: 'small',
    text: active.length ? `${plural(files, 'changed file')} in ${plural(meta.commits, 'commit')}, affecting ${active.join(', ')}`
      : hidden.length ? 'only hidden games changed' : 'only documentation, agent or pipeline files changed',
  }];
  if (hidden.length) reasons.push({ code: 'hidden', text: `${hidden.map((s) => s.slice(6)).join(', ')}: hidden from players, so there is no check to add` });
  const areas = uniq(leftOut.flatMap((id) => all.get(id)).filter((s) => !services.includes(s)).map((s) => (s.startsWith('games.') ? 'other games' : s))).filter((s) => s !== 'game-data');
  const out = { version: 1, mode: 'small', ...meta, reasons, services, checks, logic: ids.filter((i) => kindOf(i) === 'logic'), ui: ids.filter((i) => kindOf(i) === 'ui'), leftOut };
  return { ...out, summary: summaryLine({ ...out, leftOutAreas: areas }) };
}

/** Concrete ids for narrow(): every documented check with each game and scenario filled in. */
export const universeOf = (catalogue = loadCatalogue()) => [...expand(catalogue, { scenarios: true }).keys()];

/**
 * A gate job's `logic` or `ui` list, kept to what the selection runs → concrete ids ([] = the job has nothing to do). A full
 * selection, or one that cannot be read as small, returns the list as it is.
 */
export function narrow(jobPatterns, selection, universe) {
  if (selection?.mode !== 'small') return [...jobPatterns];
  const chosen = [...selection.logic, ...selection.ui];
  return universe.filter((id) => jobPatterns.some((p) => matches(p, id)) && chosen.some((p) => matches(p, id)));
}

/**
 * Checks that failed after the release, sorted: `holes` were left out before it (the mapping misses a link), `notRelease`
 * never run before a release (NOT_A_RELEASE_CHECK), `unknown` are in no CHECKS.md, so nothing can be said about them.
 */
export function holes(selection, failedIds, universe) {
  const out = { holes: [], notRelease: [], unknown: [] };
  for (const id of uniq(failedIds)) {
    if (NOT_A_RELEASE_CHECK.test(id)) out.notRelease.push(id);
    else if (!universe.includes(id)) out.unknown.push(id);
    else if (![...selection.logic, ...selection.ui].some((p) => matches(p, id))) out.holes.push(id);
  }
  return out;
}
