// node --test "scripts/check-coverage/*.test.mjs": what an update of the checks may never do without a person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from './guard.mjs';

const MAP = 'scripts/check-coverage/map.json', CAT = 'scripts/ui-check/CHECKS.md', SPEC = 'scripts/ui-check/specs/guest/a.spec.mjs', PY = 'backend/users/test_a.py';
const map = (features, stopRelease = true) => JSON.stringify({ stopRelease, features });
const home = { name: 'Home', parts: ['page:/'], checks: ['G-NAV-01'] }, shop = { name: 'Shop', parts: ['page:/shop'], checks: ['G-SHOP-01'], tests: [PY] };
const row = (...ids) => ids.map((i) => `| \`${i}\` | pages | x |`).join('\n');
const spec = (o) => Object.entries(o).map(([id, body]) => `test('[${id}] x', async () => { ${body} });`).join('\n');
const pkg = (scripts, more) => JSON.stringify({ scripts, ...more });
const base = {
  [MAP]: map([home, shop]), [CAT]: row('G-NAV-01', 'G-SHOP-01'), [SPEC]: spec({ 'G-NAV-01': 'expect(1); expect(2);', 'G-SHOP-01': 'expect(1);' }),
  [PY]: 'self.assertEqual(1, 1)\nself.assertTrue(1)', 'package.json': pkg({ lint: 'eslint .' }),
};
const run = (edit, { parts = ['page:/', 'page:/shop'], problems } = {}) => {
  const now = { ...base, ...edit };
  return judge({ changed: Object.keys(edit), parts, exists: (f) => now[f] != null, before: (f) => base[f] ?? null, now: (f) => now[f] ?? null, problems }).join('\n');
};

test('a new check with its feature may be merged, and so may a stronger one', () => {
  assert.equal(run({ [MAP]: map([home, shop, { name: 'New', parts: ['page:/new'], checks: ['G-NEW-01'] }]), [CAT]: row('G-NAV-01', 'G-SHOP-01', 'G-NEW-01'),
    [SPEC]: spec({ 'G-NAV-01': 'expect(1); expect(2); expect(3);', 'G-SHOP-01': 'expect(1);', 'G-NEW-01': 'expect(1);' }), 'package.json': pkg({ lint: 'eslint .', 'test:new': 'node scripts/test-new.mjs' }), 'scripts/test-new.mjs': 'assert.ok(1)' }), '');
});

test('the app, the lanes, the detectors, the workflows and this guard are out of reach', () => {
  for (const f of ['src/a.tsx', 'backend/users/views.py', 'multiplayer_server/src/index.js', 'scripts/check-parallel/lanes.mjs', 'scripts/check-coverage/guard.mjs', 'scripts/ui-check/lib/fixtures.mjs', '.github/workflows/dev-ci.yml', 'CLAUDE.md']) assert.match(run({ [f]: 'x' }), /is not a check/, f);
});

test('a check goes only when the app lost what it checks', () => {
  const without = { [MAP]: map([home]), [CAT]: row('G-NAV-01'), [SPEC]: spec({ 'G-NAV-01': 'expect(1); expect(2);' }), [PY]: null };
  assert.match(run(without), /G-SHOP-01 was removed[\s\S]*small test/);
  assert.equal(run(without, { parts: ['page:/'] }), '');
});

test('a check never becomes easier, can be skipped, or asserts nothing', () => {
  assert.match(run({ [SPEC]: spec({ 'G-NAV-01': 'expect(1);', 'G-SHOP-01': 'expect(1);' }) }), /G-NAV-01 became easier/);
  assert.match(run({ [SPEC]: spec({ 'G-NAV-01': 'test.skip(true); expect(1); expect(2);', 'G-SHOP-01': 'expect(1);' }) }), /can be skipped/);
  assert.match(run({ [SPEC]: spec({ 'G-NAV-01': 'expect(1); expect(2);', 'G-SHOP-01': 'expect(1);', 'G-NEW-01': '' }) }), /asserts nothing/);
  assert.match(run({ [PY]: 'self.assertTrue(1)' }), /small test/);
  assert.match(run({ [PY]: '@unittest.skip("x")\nself.assertEqual(1, 1)\nself.assertTrue(1)' }), /small test/);
});

test('no exception instead of a check, no setting turned off, no proof taken away', () => {
  assert.match(run({ [MAP]: map([home, shop, { name: 'New', parts: ['page:/new'], gap: 'later' }]) }), /exception was written/);
  assert.match(run({ [MAP]: map([home, shop], false) }), /stopRelease/);
  assert.match(run({ [MAP]: map([home, { name: 'Shop', parts: ['page:/shop'], gap: 'x' }]) }), /has no check any more/);
  assert.match(run({ [MAP]: map([home, shop]) }, { problems: [{ text: 'page:/new is new and has no check.' }] }), /page:\/new/);
});

test('package.json: only the scripts of small tests', () => {
  assert.match(run({ 'package.json': pkg({ lint: 'true' }) }), /package\.json/);
  assert.match(run({ 'package.json': pkg({ lint: 'eslint .', postinstall: 'node x.mjs' }) }), /package\.json/);
  assert.match(run({ 'package.json': pkg({ lint: 'eslint .' }, { dependencies: { a: '1' } }) }), /package\.json/);
});
