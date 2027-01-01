// What the app has now against what the checks cover (docs/testers/CHECK_COVERAGE.md). Pure: run.mjs reads the files.
//   A part  = something the code itself lists: page:/online · game:wordle · api:/api/login/ · event:findMatch · admin:social
//   A feature (map.json) = a name a person uses, with its parts (or files, when the code lists nothing), and what proves it.
import { grepFor } from '../ui-check/lib/runner.mjs';

const uniq = (a) => [...new Set(a)];
const all = (re, s, i = 1) => [...String(s).matchAll(re)].map((m) => m[i]);
const noComments = (s) => String(s).replace(/^\s*(\/\/|#).*$/gm, '');

/** A list that came out empty means its reader no longer understands the code: an error, never "nothing to check". */
function some(name, list) {
  if (!list.length) throw new Error(`no ${name} found: the code that lists them changed, fix scripts/check-coverage/lib.mjs`);
  return uniq(list);
}

/** src/app files → routes. `[game]` is left out: each game is a part of its own. */
export const pagesOf = (files) => some('pages', files.map((f) => /^src\/app\/(.*?)\/?(page\.tsx|route\.ts)$/.exec(f)?.[1]).filter((r) => r !== undefined && !r.includes('['))
  .map((r) => `page:/${r.split('/').filter((x) => !/^\(.*\)$/.test(x)).join('/')}`));

/** Django urls.py files, from the root one down → `api:/<path>`. `files`: { 'backend.urls': text, … }. */
export function endpointsOf(files, root = 'backend.urls', prefix = '/') {
  const src = noComments(files[root] ?? '');
  if (!src.trim()) throw new Error(`${root} was not read`);
  return some('API addresses', [...src.matchAll(/\bpath\(\s*r?['"]([^'"]*)['"]\s*,\s*(include\(\s*['"]([\w.]+)['"])?/g)]
    .flatMap(([, p, , inc]) => (inc ? endpointsOf(files, inc, prefix + p) : [`api:${prefix}${p}`])));
}

export const eventsOf = (relayTexts) => some('game server events', relayTexts.flatMap((t) => all(/\bsocket\.on\(\s*['"`]([\w:]+)['"`]/g, noComments(t)))).filter((e) => e !== 'disconnect').map((e) => `event:${e}`);
export const adminTabsOf = (src) => some('admin tabs', all(/["'`]([\w-]+)["'`]/g, /const ADMIN_TABS = \[([^\]]*)\]/.exec(src)?.[1] ?? '')).map((t) => `admin:${t}`);
export const gamesOf = (games) => some('games', games.map((g) => `game:${g.id}`));

export const matches = (pattern, id) => new RegExp(`^${grepFor(pattern)}$`).test(`[${id}]`);
/** Ids of a CHECKS.md: the backticked first cell of each row. Self-tests and stand-in rows are not checks of the app. */
export const checkIds = (md) => uniq(all(/^\|\s*`([^`]+)`\s*\|/gm, md)).filter((id) => /^(G|AC|GM|MP|LC)-/.test(id) && !/^LC-(ST|UPG)-|-adapter$/.test(id));

const SPEC_TITLE = /\btest(?:\.\w+)?\s*\(\s*(['"`])\[([^\]]+)\]/g;
/** A spec's text → { id: { asserts, off } } per test, up to the next test's title. */
export function strength(src) {
  const at = [...String(src).matchAll(SPEC_TITLE)];
  return Object.fromEntries(at.map((m, i) => {
    const body = String(src).slice(m.index, at[i + 1]?.index);
    return [m[2].replace(/\$\{[^}]*\}/g, '<…>'), { asserts: all(/\b(expect(?:\.poll)?|violation|assert(?:\.\w+)?)\s*\(/g, body).length, off: all(/\btest\.(skip|fixme|fail)\s*\(/g, body).length }];
  }));
}

/**
 *   parts   what the app has · files  every path of the repo · map  map.json
 *   now, before   { ids: check ids, specs: { file: text } } of this version and of the live one (before may be null)
 *   added   source files added since the map was last looked through; null = that commit is not in this history
 * → { problems, notes }: problems stop a release, notes are for the reader.
 */
export function compare({ parts, files, map, now, before = null, added = [] }) {
  const has = new Set(parts), exists = new Set(files), claimed = new Set(), used = new Set(), claimedFiles = new Set();
  const problems = [], notes = [];
  const bad = (kind, text) => problems.push({ kind, text });
  const note = (kind, text) => notes.push({ kind, text });
  for (const f of map.features) {
    const gone = [...(f.parts || []).filter((p) => !has.has(p)), ...(f.files || []).filter((p) => !exists.has(p))];
    for (const p of f.parts || []) claimed.add(p);
    for (const p of f.files || []) claimedFiles.add(p);
    const hits = (f.checks || []).map((c) => [c, now.ids.filter((id) => matches(c, id) || id === c)]);
    for (const [, ids] of hits) for (const id of ids) used.add(id);
    const total = (f.parts || []).length + (f.files || []).length;
    if (total && gone.length === total) {
      note('gone', `${f.name} is no longer in the app. Its checks can go${f.checks?.length ? `: ${f.checks.join(', ')}` : ''}.`);
      continue;
    }
    if (gone.length) note('gone', `${f.name}: ${gone.join(', ')} no longer exists.`);
    for (const [c, ids] of hits) if (!ids.length) bad('lost', `${f.name} counts on the check ${c}, which does not exist.`);
    for (const t of f.tests || []) if (!exists.has(t)) bad('lost', `${f.name} counts on the test ${t}, which does not exist.`);
    if (f.gap) note('gap', `${f.name}: ${f.gap}`);
    else if (!f.checks?.length && !f.tests?.length) bad('missing', `${f.name} has no check.`);
  }
  for (const p of parts) if (!claimed.has(p)) bad('missing', `${p} is new and has no check.`);
  for (const id of now.ids) if (!used.has(id)) note('loose', `The check ${id} belongs to no feature.`);
  if (added === null) note('unseen', 'It is unknown which files were added since the last look: that commit is not in this history.');
  else for (const f of added) if (!claimedFiles.has(f)) note('unseen', `${f} was added since the last look.`);
  if (before) {
    const why = new Map((map.retired || []).map((r) => [r.check, r.why]));
    for (const id of before.ids) {
      if (now.ids.includes(id)) continue;
      if (why.get(id)) note('retired', `The check ${id} was removed: ${why.get(id)}`);
      else bad('removed', `The check ${id} was removed without a reason.`);
    }
    const sum = (specs) => Object.values(specs).map(strength).reduce((o, s) => ({ ...o, ...s }), {});
    const a = sum(before.specs), b = sum(now.specs);
    for (const [id, s] of Object.entries(a)) if (b[id] && (b[id].asserts < s.asserts || b[id].off > s.off)) note('weaker', `The check ${id} tests less than in the live version (${s.asserts} → ${b[id].asserts} assertions${b[id].off > s.off ? ', and it can now be skipped' : ''}).`);
  }
  return { problems, notes };
}

const HEAD = {
  gap: 'Known, not checked', retired: 'Checks removed on purpose', weaker: 'Checks that test less than before',
  gone: 'No longer in the app', loose: 'Checks without a feature', unseen: 'Added since the last look, maybe a new feature',
};
/** For a person: what is missing first. */
export function words({ problems, notes }, { cap = 12 } = {}) {
  const list = (xs) => [...xs.slice(0, cap).map((x) => `- ${x.text}`), ...(xs.length > cap ? [`- and ${xs.length - cap} more`] : [])];
  const o = [problems.length ? `### ${problems.length} part${problems.length === 1 ? '' : 's'} of the app not covered by the checks` : '### Every part of the app has a check or a written gap', ...list(problems)];
  for (const [kind, title] of Object.entries(HEAD)) {
    const xs = notes.filter((n) => n.kind === kind);
    if (xs.length) o.push('', `**${title} (${xs.length})**`, ...list(xs));
  }
  return `${o.join('\n')}\n`;
}
