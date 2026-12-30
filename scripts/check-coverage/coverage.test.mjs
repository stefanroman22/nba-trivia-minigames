// node --test "scripts/check-coverage/*.test.mjs": a new part of the app without a check is a problem, a removed one says
// its checks can go, and a reader that no longer understands the code never answers "nothing to check".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminTabsOf, checkIds, compare, endpointsOf, eventsOf, gamesOf, pagesOf, strength, words } from './lib.mjs';
import { coverage, readMap } from './run.mjs';

const app = { parts: ['page:/', 'page:/online'], files: ['src/a.ts', 't.py'], now: { ids: ['G-NAV-01', 'MP-ROOM-01'], specs: {} } };
const map = (features, more) => ({ features, retired: [], ...more });
const home = { name: 'Home', parts: ['page:/'], checks: ['G-NAV-*'] }, online = { name: 'Online', parts: ['page:/online'], checks: ['MP-*'] };
const kinds = (list) => list.map((x) => x.kind);

test('everything covered: no problem, no note', () => {
  assert.deepEqual(compare({ ...app, map: map([home, online]) }), { problems: [], notes: [] });
});

test('a new page without a check is a problem; a written gap makes it a note', () => {
  assert.match(compare({ ...app, map: map([home]) }).problems[0].text, /page:\/online is new and has no check/);
  const r = compare({ ...app, map: map([home, { ...online, checks: undefined, gap: 'waits' }]) });
  assert.deepEqual([r.problems.length, r.notes.filter((n) => n.kind === 'gap').length], [0, 1]);
  assert.equal(compare({ ...app, map: map([home, { name: 'Online', parts: ['page:/online'] }]) }).problems.length, 1);
});

test('a removed feature is a note that names its checks, never a problem', () => {
  const r = compare({ ...app, map: map([home, online, { name: 'Old', parts: ['page:/old'], checks: ['G-OLD-01'] }]) });
  assert.deepEqual(r.problems, []);
  assert.match(r.notes[0].text, /Old is no longer in the app.*G-OLD-01/);
});

test('a feature that counts on a check or a test that does not exist is a problem', () => {
  assert.deepEqual(kinds(compare({ ...app, map: map([{ ...home, checks: ['G-NAV-01', 'G-GONE-01'] }, { ...online, tests: ['gone.py'] }]) }).problems), ['lost', 'lost']);
});

test('a check removed since the live version needs a reason', () => {
  const before = { ids: [...app.now.ids, 'G-OLD-01'], specs: {} };
  assert.deepEqual(kinds(compare({ ...app, before, map: map([home, online]) }).problems), ['removed']);
  const r = compare({ ...app, before, map: map([home, online], { retired: [{ check: 'G-OLD-01', why: 'the page is gone' }] }) });
  assert.deepEqual([kinds(r.problems), kinds(r.notes)], [[], ['retired']]);
});

test('a check that asserts less, or can now be skipped, is named', () => {
  const spec = (body) => ({ ids: app.now.ids, specs: { 'a.spec.mjs': `test('[G-NAV-01] works', async () => { ${body} });` } });
  const at = (body) => kinds(compare({ ...app, map: map([home, online]), before: spec('expect(1); expect(2);'), now: spec(body) }).notes);
  assert.deepEqual(at('expect(1); expect(2); expect(3);'), []);
  assert.deepEqual(at('expect(1);'), ['weaker']);
  assert.deepEqual(at('test.skip(true); expect(1); expect(2);'), ['weaker']);
  assert.deepEqual(strength("test(`[GM-${g.id}-x] a`, () => { expect(1); });"), { 'GM-<…>-x': { asserts: 1, off: 0 } });
});

test('source files added since the last look are named, and an unknown commit is said', () => {
  assert.deepEqual(kinds(compare({ ...app, map: map([home, online]), added: ['src/a.ts'] }).notes), ['unseen']);
  assert.deepEqual(kinds(compare({ ...app, map: map([{ ...home, files: ['src/a.ts'] }, online]), added: ['src/a.ts'] }).notes), []);
  assert.match(compare({ ...app, map: map([home, online]), added: null }).notes[0].text, /unknown/);
});

test('the readers', () => {
  assert.deepEqual(pagesOf(['src/app/page.tsx', 'src/app/(site)/online/page.tsx', 'src/app/[game]/page.tsx', 'src/app/ads.txt/route.ts']), ['page:/', 'page:/online', 'page:/ads.txt']);
  assert.deepEqual(endpointsOf({ 'backend.urls': "path('api/', include('users.urls')),\n# path('old/', x)", 'users.urls': "path('login/', v)" }), ['api:/api/login/']);
  assert.deepEqual(eventsOf(["socket.on('findMatch', f); socket.on('disconnect', g);"]), ['event:findMatch']);
  assert.deepEqual(adminTabsOf("const ADMIN_TABS = ['games', 'social'] as const"), ['admin:games', 'admin:social']);
  assert.deepEqual(checkIds('| `G-NAV-01` | x |\n| `LC-ST-01` | x |\n| `ST-1` | x |'), ['G-NAV-01']);
  for (const f of [() => pagesOf([]), () => eventsOf(['']), () => adminTabsOf('const TABS = []'), () => gamesOf([]), () => endpointsOf({})]) assert.throws(f);
});

test('the real map: every entry is readable, and this version is compared without an error', async () => {
  const m = readMap();
  assert.equal(typeof m.stopRelease, 'boolean');
  assert.match(m.reviewed.commit, /^[0-9a-f]{40}$/);
  assert.equal(new Set(m.features.map((f) => f.name)).size, m.features.length);
  for (const r of m.retired) assert.ok(r.check && r.why, 'a removed check has a reason');
  const r = await coverage(); // whether it has problems is the release's question, not this test's
  assert.equal(r.stops, m.stopRelease && r.problems.length > 0);
  assert.match(words(r), /^### /);
});
