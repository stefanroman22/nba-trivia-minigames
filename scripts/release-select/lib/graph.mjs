// Who imports whom in src/, read from a commit (never the working tree): the tree is { listFiles() → paths,
// readFile(path) → text }. An edge too many costs a few checks, a missing one hides a broken page, so every relative
// string that names a file counts as an import, unless each time it is a type-only one. What cannot be followed at all
// makes the graph unsure, which is a full run.
import path from 'node:path';

const CODE = /^src\/.*\.(tsx?|jsx?|mjs|cjs|css)$/;
const EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css'];

const RELATIVE = /(['"`])(\.{1,2}\/[^'"`\n]*)\1/g;
const TYPE_ONLY = /(?<![\w.$])(?:import|export)\s+type\s+(?!from\b)(?:(?!\b(?:import|export)\b)[^'"`;])*?\bfrom\s*(['"])(\.{1,2}\/[^'"\n]*)\1/g;
const IMPORTING = /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\(|@import(?:\s+url\()?)\s*$/; // what stands before an import's string
const COMPUTED = /(?<![\w.$])(?:import|require)\s*\(\s*(?:[^\s'"`)]|`[^`]*\$\{)|\bimport\.meta\.(?:glob|webpackContext)|\brequire\.context/;

/** Paths of the tree a relative specifier can mean (all of them: `x.ts` next to `x.tsx` are both kept). */
function resolve(from, spec, files) {
  const p = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec.replace(/[?#].*$/, ''))).replace(/\/$/, '');
  const bases = [p, p.replace(/\.[cm]?jsx?$/, '')];
  return [...new Set(bases.flatMap((b) => EXT.flatMap((e) => [b + e, `${b}/index${e}`])))].filter((f) => files.has(f));
}

/** One file's imports → { to: paths, problems: [text] }. */
export function importsOf(file, text, files) {
  const to = new Set(), problems = [];
  const typeOnly = new Set([...text.matchAll(TYPE_ONLY)].map((m) => m.index + m[0].length)); // where each such string ends
  for (const m of text.matchAll(RELATIVE)) {
    if (typeOnly.has(m.index + m[0].length)) continue;
    const hits = resolve(file, m[2], files);
    hits.forEach((h) => to.add(h));
    if (!hits.length && IMPORTING.test(text.slice(Math.max(0, m.index - 40), m.index))) problems.push(`${file} imports ${m[2]}, which is not there`);
  }
  if (file.endsWith('.css')) {
    for (const m of text.matchAll(/@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g)) { // in CSS `x.css` is relative too
      const hits = resolve(file, m[1], files);
      hits.forEach((h) => to.add(h));
      if (!hits.length && m[1].endsWith('.css') && !/^https?:/.test(m[1])) problems.push(`${file} imports ${m[1]}, which is not there`);
    }
    for (const m of text.matchAll(/url\(\s*(\.{1,2}\/[^'")\s]+)/g)) resolve(file, m[1], files).forEach((h) => to.add(h));
  } else if (COMPUTED.test(text)) problems.push(`${file} imports a path it computes`);
  to.delete(file);
  return { to: [...to], problems };
}

/** → { importers: Map<file, Set<file>>, unsure: null | text }. */
export function buildGraph(tree) {
  const files = new Set(tree.listFiles());
  const importers = new Map();
  const problems = [];
  // An alias would hide imports from this reader: none exists today, and one that appears must be taught here first.
  if (files.has('tsconfig.json') && /"(paths|baseUrl|rootDirs)"\s*:/.test(tree.readFile('tsconfig.json'))) problems.push('tsconfig.json has import aliases');
  if (files.has('package.json') && JSON.parse(tree.readFile('package.json')).imports) problems.push('package.json has import aliases');
  for (const f of files) if (/^next\.config\.\w+$/.test(f) && /\b(resolveAlias|alias)\b/.test(tree.readFile(f))) problems.push(`${f} has import aliases`);
  let read = 0;
  for (const f of files) {
    if (!CODE.test(f)) continue;
    read += 1;
    const { to, problems: p } = importsOf(f, tree.readFile(f), files);
    problems.push(...p);
    for (const t of to) { if (!importers.has(t)) importers.set(t, new Set()); importers.get(t).add(f); }
  }
  if (!read) problems.push('no source file was found');
  return { importers, unsure: problems.length ? problems.join('; ') : null };
}

export const RENDER_GAME = 'src/Game Renderers/RenderGame.tsx';

/** RenderGame.tsx's two tables → Map<renderer file, game ids>. Throws when either cannot be read whole. */
export function rendererGames(tree) {
  const files = new Set(tree.listFiles());
  const text = tree.readFile(RENDER_GAME);
  const fileOf = new Map([...text.matchAll(/const\s+(\w+)\s*=\s*preloadable\(\s*\(\)\s*=>\s*import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => [m[1], resolve(RENDER_GAME, m[2], files)[0]]));
  const body = /\bconst RENDERERS\b[^\n]*=\s*\{\n([\s\S]*?)\n\};/.exec(text)?.[1];
  if (!body || !fileOf.size) throw new Error('RenderGame.tsx: the renderer tables changed shape');
  const out = new Map();
  for (const line of body.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter(Boolean)) {
    const m = /^["']?([a-z0-9-]+)["']?\s*:\s*(\w+),?$/.exec(line);
    const file = m && fileOf.get(m[2]);
    if (!file) throw new Error(`RenderGame.tsx: cannot read the renderer line "${line}"`);
    out.set(file, [...(out.get(file) || []), m[1]]);
  }
  return out;
}
