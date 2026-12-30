#!/usr/bin/env node
// Do the checks still match the app? (docs/testers/CHECK_COVERAGE.md). Reads files and git, runs nothing.
//   node scripts/check-coverage/run.mjs [--base origin/main] [--json]
//        --base: the version to compare the checks with (removed or loosened ones). Exit 0 = every part has a check or a
//        written gap; 1 = something is missing; 2 = it could not be read.
//   node scripts/check-coverage/run.mjs parts      what the app has, one per line
//   node scripts/check-coverage/run.mjs changed    exit 0 = dev moved since map.json was last looked through, 3 = it did not
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { adminTabsOf, checkIds, compare, endpointsOf, eventsOf, gamesOf, pagesOf, words } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');
const git = (args) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) throw new Error(`git ${args[0]}: ${String(r.stderr || r.error?.message).trim().split('\n')[0]}`);
  return r.stdout;
};
const CATALOGUES = ['scripts/ui-check/CHECKS.md', 'scripts/logic-check/CHECKS.md'];
const isSpec = (f) => /^scripts\/(ui|logic)-check\/specs\/(?!selftest|accept|test-site).*\.spec\.mjs$/.test(f);
/** Files a player or the owner can notice: not tests, styles, texts, data or migrations. */
const isSource = (f) => /^(src\/.*\.tsx?|multiplayer_server\/src\/.*\.js|backend\/.*\.py)$/.test(f) && !/\.d\.ts$|\/(tests|migrations|management|data_pipeline|data_static|questions)\/|\/(test_\w+|tests|__init__|apps|admin)\.py$/.test(f);
// tracked files plus the new ones of this checkout, without the deleted ones, so it also answers before a commit
const tracked = () => git(['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter((f) => f && existsSync(path.join(ROOT, f)));
export const readMap = () => JSON.parse(read('scripts/check-coverage/map.json'));

export async function appParts(files = tracked()) {
  delete process.env.UI_CHECK_REPO; // the game catalogue is this checkout's
  const { visibleGames } = await import('../ui-check/lib/games-catalog.mjs');
  const urls = files.filter((f) => /^backend\/.*urls\.py$/.test(f));
  return [
    ...pagesOf(files), ...gamesOf(visibleGames().filter((g) => g.id !== 'coming-soon')),
    ...endpointsOf(Object.fromEntries(urls.map((f) => [f.slice('backend/'.length, -3).replaceAll('/', '.'), read(f)]))),
    ...eventsOf(files.filter((f) => /^multiplayer_server\/src\/.*\.js$/.test(f)).map(read)), ...adminTabsOf(read('src/views/Admin.tsx')),
  ];
}

export async function coverage({ base = null } = {}) {
  const files = tracked(), map = readMap();
  let before = null;
  if (base) {
    const show = (f) => git(['show', `${base}:${f}`]);
    const specs = git(['ls-tree', '-r', '--name-only', base]).split('\n').filter(isSpec);
    before = { ids: checkIds(CATALOGUES.map(show).join('\n')), specs: Object.fromEntries(specs.map((f) => [f, show(f)])) };
  }
  let added = null;
  try { added = git(['diff', '--name-only', '--diff-filter=A', '--no-renames', map.reviewed.commit, 'HEAD']).split('\n').filter(isSource); } catch { /* not in this history: said in the notes */ }
  const now = { ids: checkIds(CATALOGUES.map(read).join('\n')), specs: Object.fromEntries(files.filter(isSpec).map((f) => [f, read(f)])) };
  const r = compare({ parts: await appParts(files), files, map, now, before, added });
  return { ...r, stops: map.stopRelease !== false && r.problems.length > 0 };
}

async function main(argv) {
  if (argv[0] === 'parts') { console.log((await appParts()).join('\n')); return 0; }
  if (argv[0] === 'changed') {
    const { commit, date } = readMap().reviewed;
    const n = git(['diff', '--name-only', commit, 'HEAD']).split('\n').filter((f) => isSource(f) || isSpec(f)).length;
    console.log(`${n} source file(s) changed since the last look (${commit.slice(0, 7)}, ${date})`);
    return n ? 0 : 3;
  }
  const at = argv.indexOf('--base'), base = at < 0 ? null : argv[at + 1];
  const extra = argv.filter((a, i) => a !== '--json' && i !== at && (at < 0 || i !== at + 1));
  if (extra.length || (at >= 0 && !base)) throw new Error('usage: run.mjs [--base <ref>] [--json] | parts | changed');
  const r = await coverage({ base });
  console.log(argv.includes('--json') ? JSON.stringify(r, null, 2) : words(r, { cap: Infinity }));
  return r.problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (e) { console.error(`check-coverage: ${e.message}`); process.exitCode = 2; }
}
