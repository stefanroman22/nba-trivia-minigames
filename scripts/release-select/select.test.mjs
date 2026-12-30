// node --test "scripts/release-select/*.test.mjs"
// File mapping is tried on this checkout's real files; the changes are given by the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALSO, ALWAYS, API, DISPATCHERS, FULL, GROUPS, ROUTES, ROUTE_CHECKS, SHARED } from './config.mjs';
import { buildGraph, importsOf, rendererGames } from './lib/graph.mjs';
import { context, mapFile } from './lib/map.mjs';
import { expand, holes, loadCatalogue, matches, narrow, select, universeOf } from './lib/select.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const listed = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 28 }).stdout.toString().split('\0').filter((f) => f && existsSync(path.join(ROOT, f)));
const cache = new Map();
const tree = { listFiles: () => listed, readFile: (f) => { if (!cache.has(f)) cache.set(f, readFileSync(path.join(ROOT, f), 'utf8')); return cache.get(f); } };
/** The real files with some replaced or added. */
const treeWith = (files) => ({ listFiles: () => [...new Set([...listed, ...Object.keys(files)])], readFile: (f) => files[f] ?? tree.readFile(f) });

const M = (...paths) => paths.map((p) => ({ status: 'M', path: p }));
const run = (changes, more = {}) => select({ changes, commits: 1, tree, ...more });
const cat = loadCatalogue();
const all = expand(cat);
const universe = universeOf(cat);
const ids = (r) => [...r.logic, ...r.ui];
const alwaysIds = [...ALWAYS.logic, ...ALWAYS.ui];

/** What has to hold for every answer, whatever was asked. */
function sound(r, label = '') {
  assert.ok(['small', 'full'].includes(r.mode), label);
  assert.ok(r.logic.length && r.ui.length, `${label}: an empty list`);
  for (const id of alwaysIds) assert.ok(ids(r).includes(id), `${label}: ${id} is missing`);
  assert.ok(r.reasons.length && r.reasons.every((x) => x.code && x.text), `${label}: no reason`);
  assert.deepEqual(r.checks.map((c) => c.id).sort(), ids(r).sort(), label);
  assert.ok(r.checks.every((c) => c.why && c.kind), `${label}: a check without a reason`);
  assert.ok(!/\n/.test(r.summary) && r.summary.startsWith(`release-select: ${r.mode} — `) && r.summary.includes('left out: '), `${label}: ${r.summary}`);
  if (r.mode === 'full') { assert.deepEqual(r.leftOut, []); for (const p of [...FULL.logic, ...FULL.ui]) assert.ok(ids(r).includes(p), `${label}: ${p}`); }
  return r;
}
const isFull = (r, code) => { sound(r); assert.equal(r.mode, 'full', r.summary); if (code) assert.ok(r.reasons.some((x) => x.code === code), JSON.stringify(r.reasons)); return r; };
const isSmall = (r) => { sound(r); assert.equal(r.mode, 'small', r.summary); return r; };

// ---- the nine cases of the card

test('one game\'s renderer only: that game, on top of what always runs', () => {
  const r = isSmall(run(M('src/Game Renderers/Wordle.tsx', 'src/styles/Wordle.css')));
  assert.deepEqual(r.services, ['games.wordle']);
  for (const id of ['GM-wordle-*', 'GM-LATENCY-wordle', 'MP-GAME-wordle', 'GM-streak-first', 'GM-SHELL-01']) assert.ok(ids(r).includes(id), id);
  assert.ok(!ids(r).some((id) => /contexto|tictactoe|^G-|PROFILE|SHARE-ALL/.test(id)), ids(r).join());
  for (const id of ['GM-contexto-*', 'G-LAYOUT-01', 'AC-PROFILE-01', 'MP-GAME-tictactoe']) assert.ok(r.leftOut.includes(id), id);
  assert.match(r.checks.find((c) => c.id === 'MP-GAME-wordle').why, /Wordle/);
});

test('a profile change', () => {
  const r = isSmall(run(M('src/views/ProfileSettings.tsx')));
  assert.deepEqual(r.services, ['profile']);
  for (const id of ['AC-PROFILE-01', 'AC-PROFILE-02', 'AC-PROFILE-03', 'AC-SURF-01', 'G-PERM-03', 'G-LAYOUT-01']) assert.ok(ids(r).includes(id), id);
  assert.ok(r.leftOut.includes('LC-PROFILE-01'), 'a screen cannot change the backend');
  assert.ok(ids(isSmall(run(M('src/views/ProfileSettings.tsx', 'backend/users/photos.py')))).includes('LC-PROFILE-01'));
  assert.ok(r.leftOut.includes('GM-wordle-*') && r.leftOut.includes('MP-ROOM-01'));
});

const runs = (r, id) => ids(r).some((p) => matches(p, id));

test('the admin panel: only whether it works and who may open it, no look at any screen', () => {
  const s = run([{ status: 'M', path: 'src/components/admin/SocialTab.tsx' }, { status: 'M', path: 'src/styles/AdminSocial.css' }, { status: 'M', path: 'src/views/Admin.tsx' }]);
  assert.equal(s.mode, 'small');
  assert.ok(['AC-ADMIN-01', 'AC-ADMIN-02', 'AC-PERM-01'].every((id) => s.ui.some((p) => p === id || p === 'AC-ADMIN-*')));
  assert.ok(!s.ui.some((id) => /^(MP-|AC-LOOK|G-LAYOUT-02)/.test(id)), s.ui.join(' '));
});

test('the game server: every online check, and nothing a player does alone', () => {
  for (const f of ['multiplayer_server/src/turnGames.js', 'multiplayer_server/src/index.js', 'multiplayer_server/src/identity.js']) {
    const r = isSmall(run(M(f)));
    for (const [id] of all) if (/^(MP-|LC-ROOMS-)/.test(id)) assert.ok(runs(r, id), `${f}: ${id}`);
    for (const id of ['GM-wordle-*', 'AC-PROFILE-01', 'G-LAYOUT-01', 'LC-PROFILE-01']) assert.ok(r.leftOut.includes(id), id);
  }
  for (const f of ['multiplayer_server/Procfile', 'multiplayer_server/.railwayignore', 'multiplayer_server/Dockerfile']) isFull(run(M(f)), 'unmapped'); // how it is built
});

test('nothing online runs when nothing online can be affected (owner, 2026-12-27)', () => {
  const online = (r) => [...ids(r)].filter((id) => /^(MP-|LC-ROOMS-)/.test(id));
  for (const f of ['docs/a.md', 'src/views/ProfileSettings.tsx', 'src/views/LeaderboardPage.tsx', 'src/app/privacy/page.tsx', 'backend/users/friends.py']) assert.deepEqual(online(isSmall(run(M(f)))), [], f);
  // the header, the footer and the shared styles: only how the online screens look
  for (const f of ['src/components/Navigation.tsx', 'src/components/SiteFooter.tsx', 'src/styles/ui.css']) assert.deepEqual(online(isSmall(run(M(f)))), ['MP-LOOK-*'], f);
});

test('a page brings the checks that look at it under another service\'s tag', () => {
  const home = ['GM-streak-first', 'GM-streak-seeded', 'GM-streak-blocked', 'AC-PROFILE-01'];
  for (const f of ['src/app/page.tsx', 'src/views/Landpage.tsx', 'src/components/UserProfile.tsx']) {
    const r = isSmall(run(M(f)));
    for (const id of home) assert.ok(ids(r).includes(id) && !r.leftOut.includes(id), `${f}: ${id}`);
    assert.ok(r.checks.find((c) => c.id === 'GM-streak-first').why.includes(f));
    assert.ok(!ids(r).some((id) => id.startsWith('GM-wordle')), 'the game itself was not touched');
  }
  for (const id of home) assert.ok(!ids(run(M('src/app/privacy/page.tsx'))).includes(id), id);
  assert.deepEqual(Object.keys(ROUTE_CHECKS).filter((p) => !ROUTES[p]), []);
});

test('the matches the online checks play on Series Winner and Name the NBA Club come with those games', () => {
  const of = (f) => ids(isSmall(run(M(f))));
  for (const id of ['MP-MATCH-01', 'MP-RESULT-01', 'MP-PROP-01', 'MP-PROP-02', 'MP-RES-01', 'MP-TIMEOUT-01']) assert.ok(of('src/Game Renderers/PlayOffSeries.tsx').includes(id), id);
  for (const id of ['MP-PROP-02', 'MP-ROOM-03']) assert.ok(of('src/Game Renderers/NameLogo.tsx').includes(id), id);
});

test('every file this selection runs on is a full run', () => {
  const seen = new Set(), queue = ['scripts/release-select/select.mjs'];
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const [, to] of tree.readFile(f).matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) queue.push(path.posix.join(path.posix.dirname(f), to));
  }
  assert.ok(seen.has('scripts/team/lib/qa-map.mjs') && seen.has('scripts/check-core/lib/services.mjs'), [...seen].join());
  for (const f of seen) isFull(run(M(f)));
});

test('a file the whole site uses: every screen, online play too, but not the servers; a server file or a setting: everything', () => {
  for (const f of ['src/views/Trivia/MiniGame.tsx', 'src/components/GameArea.tsx', 'src/utils/Api.tsx', 'src/store/userSlice.tsx', 'src/components/LogInSignUp.tsx', 'src/utils/onlineWire.ts', 'src/socket.ts', 'src/components/ui/Button.tsx', 'src/components/MultiPlayer/OnlineMatch.tsx', 'src/app/[game]/page.tsx', 'src/app/new-page/page.tsx']) {
    const r = isSmall(run(M(f), { tree: treeWith({ 'src/app/new-page/page.tsx': 'export default 1' }) }));
    for (const p of GROUPS.site.checks) assert.ok(ids(r).includes(p), `${f}: ${p}`);
    assert.ok(r.leftOut.includes('LC-PROFILE-01'), f);
  }
  for (const f of ['next.config.ts', 'backend/backend/settings.py', 'backend/users/models.py', '.github/workflows/dev-ci.yml', 'tsconfig.json', '.env.production']) isFull(run(M(f)), 'shared');
});

test('a migration', () => { isFull(run([{ status: 'A', path: 'backend/trivia/migrations/0099_new.py' }]), 'shared'); });

test('a dependency bump, in every service', () => {
  for (const f of ['package.json', 'package-lock.json', 'multiplayer_server/package-lock.json', 'backend/requirements.txt']) isFull(run(M(f)), 'shared');
});

test('documentation, agent and pipeline files alone: only what always runs', () => {
  const r = isSmall(run(M('docs/team/RETRO.md', 'CLAUDE.md', '.claude/agents/seo.md', 'scripts/team/brief.mjs', 'scripts/board.mjs', 'scripts/seo/run.mjs')));
  assert.deepEqual(ids(r), alwaysIds);
  assert.equal(r.leftOut.length + alwaysIds.length, all.size + 1); // GM-series-winner-perfect is one of the family GM-series-winner-*
  for (const f of ['scripts/ui-check/lib/detect.mjs', 'scripts/logic-check/CHECKS.md', 'scripts/check-core/lib/stack.mjs', 'scripts/smoke/run.mjs', 'scripts/release-select/config.mjs']) isFull(run(M('docs/team/RETRO.md', f)));
});

test('an unknown file', () => {
  for (const f of ['something/new.xyz', 'public/logo.png', 'backend/users/views.py', 'src/types/types.tsx', 'infra/routine/setup.sh', 'scripts/dev.mjs']) isFull(run(M(f)), 'unmapped');
  isFull(run([...M('docs/a.md'), { status: 'M', path: 'something/new.xyz' }]), 'unmapped'); // one is enough
});

test('the size of a release does not count, only what it touches', () => {
  isSmall(run(M('docs/a.md'), { commits: 40 }));
  const r = isSmall(run(M('src/Game Renderers/Wordle.tsx', 'src/Game Renderers/TicTacToe.tsx', 'src/Game Renderers/Contexto.tsx', 'src/views/Landpage.tsx', 'src/views/ProfileSettings.tsx')));
  assert.ok(runs(r, 'GM-contexto-perfect') && runs(r, 'AC-PROFILE-02') && !runs(r, 'GM-who-are-ya-perfect'));
});

// ---- never empty, never without the always-run set

test('whatever is asked, the answer holds the always-run set', () => {
  const broken = { listFiles: () => { throw new Error('no tree'); }, readFile: () => { throw new Error('no file'); } };
  isFull(run(M('src/Game Renderers/Wordle.tsx'), { tree: broken }), 'error');
  isFull(run(M('src/Game Renderers/Wordle.tsx'), { tree: { listFiles: () => [], readFile: broken.readFile } }));
  isFull(run(M('src/Game Renderers/Wordle.tsx'), { tree: null }), 'error');
  isFull(run(M('docs/a.md'), { catalogue: { maps: [], games: null } }), 'error');
  isFull(run([]), 'no-changes'); isFull(run(null), 'no-changes'); isFull(run([{}]));
  const ctx = context(tree);
  for (const f of listed) { // every file of the repository, alone and removed
    sound(run(M(f)), f);
    const gone = sound(run([{ status: 'D', path: f }]), `D ${f}`);
    if (/^(src|backend|multiplayer_server)\//.test(f)) assert.ok(gone.mode === 'full' || (mapFile({ status: 'M', path: f }, ctx).groups || []).length || mapFile({ status: 'M', path: f }, ctx).none, f);
  }
});

// ---- every id is a real one

test('every id or pattern that can be chosen names a row of the two CHECKS.md files', () => {
  const real = (id) => (id.includes('*') ? universe.some((u) => matches(id, u)) : universe.includes(id));
  const services = [...new Set([...all.values()].flat())];
  for (const id of [...alwaysIds, ...FULL.logic, ...FULL.ui, ...Object.values(ALSO).flat(), ...Object.values(ROUTE_CHECKS).flat(), ...all.keys()]) assert.ok(real(id), id);
  for (const s of [...Object.values(ROUTES).flat(), ...Object.values(API).flatMap((a) => a.services), ...Object.keys(ALSO)]) {
    if (!s.startsWith('games.')) assert.ok(services.includes(s), s);
  }
  for (const f of listed.filter((x) => /^(src|backend|multiplayer_server)\//.test(x))) for (const id of ids(run(M(f)))) assert.ok(real(id) && !/[<>]/.test(id), `${f}: ${id}`);
  assert.ok(![...all.keys()].some((id) => /^(ST-|LC-ST-|LC-LIVE-|ACCEPT)|-adapter$|coming-soon|MP-GAME-who-would-win|SHARE-ALL-(wordle|contexto)/.test(id)));
});

test('every file the config names exists', () => {
  const named = [...[...SHARED, ...Object.values(GROUPS).flatMap((g) => g.files)].filter((p) => !p.includes('*')), ...DISPATCHERS, ...Object.keys(ROUTES), ...Object.keys(API), ...Object.values(API).flatMap((a) => a.importedBy)];
  for (const f of named) assert.ok(listed.includes(f), f);
});

// ---- the mapping

test('files → services', () => {
  const ctx = context(tree);
  const of = (p) => mapFile({ status: 'M', path: p }, ctx);
  const table = {
    'src/Game Renderers/Wordle.tsx': ['games.wordle'], 'src/styles/Wordle.css': ['games.wordle'], 'src/Game Renderers/PlayOffSeries.tsx': ['games.series-winner'],
    'src/styles/NameLogo.css': ['games.name-logo'], 'src/components/RoundRecap.tsx': ['games.guess-mvps', 'games.name-logo', 'games.series-winner', 'games.who-would-win'], 'src/views/ProfileSettings.tsx': ['profile'], 'src/views/Landpage.tsx': ['pages', 'friends', 'auth'], 'src/views/LeaderboardPage.tsx': ['pages', 'leaderboard', 'friends'], 'src/views/AllGames.tsx': ['pages'],
    'src/app/credits/page.tsx': ['pages'], 'backend/trivia/games/who_are_ya.py': ['games.who-are-ya'], 'backend/users/friends.py': ['friends'],
  };
  for (const [f, services] of Object.entries(table)) assert.deepEqual(new Set(of(f).services), new Set(services), f);
  // shown to every page, or by the answer review as well as by the game
  for (const f of ['src/constants/nbaTeams.ts', 'src/styles/FanFavorites.css', 'src/components/ui/PlayerPhoto.tsx', 'src/Game Renderers/RenderGame.tsx', 'src/components/review/BoardReviews.tsx']) assert.ok(of(f).groups.includes('site'), f);
  for (const f of ['backend/trivia/games/__init__.py', 'backend/trivia/games/players_index.py']) assert.ok(of(f).full, f);
  for (const status of ['D', 'R100', 'T', 'U']) assert.equal(mapFile({ status, path: 'src/Game Renderers/Wordle.tsx' }, ctx).code, 'removed');
});

test('a hidden game has no check to add, and says so', () => {
  const r = isSmall(run(M('src/Game Renderers/PackFive.tsx')));
  assert.deepEqual(ids(r), alwaysIds);
  assert.ok(r.reasons.some((x) => x.code === 'hidden' && /pack-five/.test(x.text)));
});

test('the import graph of the real tree', () => {
  const g = buildGraph(tree);
  assert.equal(g.unsure, null);
  assert.deepEqual([...g.importers.get('src/Game Renderers/Wordle.tsx')].sort(), ['src/Game Renderers/RenderGame.tsx', 'src/components/review/BoardReviews.tsx']);
  const games = [...rendererGames(tree).values()].flat();
  for (const c of cat.games) assert.ok(games.includes(c.id), c.id);
});

test('imports: every form counts, type-only ones do not, what cannot be followed is a full run', () => {
  const files = new Set(['src/a.ts', 'src/b.tsx', 'src/c/index.ts', 'src/d.css', 'src/e.json', 'src/x.ts']);
  const to = (text, file = 'src/x.ts') => importsOf(file, text, files);
  for (const text of ['import a from "./a"', 'import{a}from\'./a\'', 'import "./a"', 'export * from "./a"', 'import {\n  // don\'t\n  a,\n} from "./a";', 'const a = () => import("./a")', 'import x from "x"; import { a } from "./a.js"',
    '// import type of thing\nimport { a } from "./a"', 'import { type A } from "./a"', 'const u = new URL("./a.ts", import.meta.url)', 'import type { A } from "./a";\nimport { a } from "./a";']) assert.deepEqual(to(text), { to: ['src/a.ts'], problems: [] }, text);
  assert.deepEqual(to('import c from "./c"; import "./d.css"; import e from "./e.json?raw"').to, ['src/c/index.ts', 'src/d.css', 'src/e.json']);
  for (const text of ['import type { A } from "./a"', 'export type { A } from "./a"', 'import type A from "./a"']) assert.deepEqual(to(text).to, [], text);
  assert.deepEqual(to('@import "d.css"; @import "tailwindcss";', 'src/index.css'), { to: ['src/d.css'], problems: [] });
  for (const text of ['import a from "./gone"', 'import(`./${name}`)', 'import(name)', 'import.meta.glob("./*.ts")']) assert.ok(to(text).problems.length, text);
  isFull(run(M('src/Game Renderers/Wordle.tsx'), { tree: treeWith({ 'src/new.ts': 'import x from "./gone";' }) }), 'graph');
  isFull(run(M('src/Game Renderers/Wordle.tsx'), { tree: treeWith({ 'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["src/*"] } } }' }) }), 'graph');
});

test('a new use of a mapped file is followed: from another page, from another server module', () => {
  const r = isSmall(run(M('src/styles/Wordle.css'), { tree: treeWith({ 'src/app/profile/page.tsx': `${tree.readFile('src/app/profile/page.tsx')}\nimport "../../styles/Wordle.css";` }) }));
  assert.deepEqual(new Set(r.services), new Set(['games.wordle', 'profile']));
  for (const line of ['from users import (\n    ranks,\n    friends,\n)', 'from users.friends import search_users', 'from .friends import x', 'from . import friends', 'import users.friends']) {
    isFull(run(M('backend/users/friends.py'), { tree: treeWith({ 'backend/users/brand_new.py': `${line}\n` }) }), 'unmapped');
  }
});

// ---- what the gate and the after-release checks call

test('narrow: a gate job keeps what both lists name; a full or unreadable selection changes nothing', () => {
  const small = run(M('src/Game Renderers/Wordle.tsx'));
  assert.deepEqual(narrow(['GM-*-perfect'], small, universe).sort(), ['GM-series-winner-perfect', 'GM-wordle-perfect']);
  assert.deepEqual(narrow(['MP-GAME-*'], small, universe).sort(), ['MP-GAME-wordle']);
  assert.deepEqual(narrow(['MP-*', 'G-*'], run(M('src/utils/Api.tsx')), universe), ['MP-*', 'G-*']);
  assert.deepEqual(narrow(['LC-AUTH-*'], small, universe), ['LC-AUTH-01', 'LC-AUTH-04']);
  assert.deepEqual(narrow(['LC-PROFILE-*'], small, universe), []);
  for (const s of [run([]), null, {}]) assert.deepEqual(narrow(['LC-PROFILE-*'], s, universe), ['LC-PROFILE-*']);
});

test('holes: failed checks that had been left out, apart from those no release runs and those nobody knows', () => {
  const small = run(M('src/Game Renderers/Wordle.tsx'));
  assert.deepEqual(holes(small, ['GM-wordle-perfect', 'AC-PROFILE-01', 'GM-contexto-wrong', 'AC-PROFILE-01', 'LC-LIVE-01', 'GM-bingo-adapter', 'AC-PROFLE-01'], universe),
    { holes: ['AC-PROFILE-01', 'GM-contexto-wrong'], notRelease: ['LC-LIVE-01', 'GM-bingo-adapter'], unknown: ['AC-PROFLE-01'] });
  assert.deepEqual(holes(run([]), ['AC-PROFILE-01', 'LC-ROOMS-09', 'LC-NOPE-01'], universe), { holes: [], notRelease: [], unknown: ['LC-NOPE-01'] });
});

// ---- the command

test('the command: exit 0 and a full run on any problem, one line in the job summary, holes', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-select-'));
  try {
    const summary = path.join(dir, 'summary.md'), out = path.join(dir, 'out.json');
    const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/release-select/select.mjs'), ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });
    const cases = [['--base', 'nosuchref'], ['--head'], ['--nonsense'], ['--base', '--output=x'], ['--base', 'HEAD', '--head', 'HEAD'],
      ...['--base', '--head', '--out'].flatMap((flag) => [[flag, ''], [flag, '  ']]), ['--base', '', '--head', 'HEAD'], ['--base', 'HEAD', '--head', '', '--json']];
    for (const args of cases) {
      rmSync(out, { force: true });
      const r = cli(...args, ...(args.includes('--out') ? [] : ['--out', out]));
      assert.equal(r.status, 0, r.stderr);
      assert.match(readFileSync(summary, 'utf8').trim().split('\n').at(-1), /^release-select: full — .* — left out: nothing$/, args.join(' '));
      if (args.some((a) => !a.trim())) assert.match(readFileSync(summary, 'utf8').trim().split('\n').at(-1), /--[\w-]+ needs a value/, args.join(' '));
      if (!args.includes('--out')) assert.equal(sound(JSON.parse(readFileSync(out, 'utf8'))).mode, 'full', args.join(' '));
    }
    assert.equal(readFileSync(summary, 'utf8').trim().split('\n').length, cases.length);
    writeFileSync(out, 'an earlier selection');
    cli('--out', out, '--nonsense');
    isFull(JSON.parse(readFileSync(out, 'utf8')), 'error'); // an earlier file must not stand in for this run
    const file = path.join(dir, 'small.json');
    writeFileSync(file, JSON.stringify(run(M('docs/a.md'))));
    const h = cli('holes', '--selection', file, '--failed', 'AC-PROFILE-01,LC-AUTH-01');
    assert.equal(h.status, 1); assert.match(h.stdout, /^AC-PROFILE-01: /); assert.ok(!h.stdout.includes('LC-AUTH-01'));
    assert.equal(cli('holes', '--selection', file, '--failed', 'LC-AUTH-01').status, 0);
    const live = cli('holes', '--selection', file, '--failed', 'LC-LIVE-01');
    assert.equal(live.status, 0); assert.ok(/^LC-LIVE-01: never runs before a release/.test(live.stdout) && !/fix it/.test(live.stdout), live.stdout);
    const typo = cli('holes', '--selection', file, '--failed', 'LC-NOPE-01');
    assert.equal(typo.status, 2); assert.match(typo.stdout, /^LC-NOPE-01: unknown/);
    for (const args of [['--selection', path.join(dir, 'none.json'), '--failed', 'AC-PROFILE-01'], ['--selection', file, '--failed', ''], ['--selection', ' ', '--failed', 'AC-PROFILE-01'], []]) assert.equal(cli('holes', ...args).status, 2, args.join(' '));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
