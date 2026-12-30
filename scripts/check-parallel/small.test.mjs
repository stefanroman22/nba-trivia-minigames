// node --test "scripts/check-parallel/*.test.mjs": the lane of small tests finds every one, and never calls a failure passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOT } from '../check-core/lib/home.mjs';
import { NOT_HERE, failedNames, matchesApp, runSmall, siteTests } from './small.mjs';
import { combine, markdown, usable, verdict } from './lib.mjs';

test('every small test of the site is found by itself; the ones left out have a reason and exist', () => {
  const found = siteTests(ROOT);
  assert.ok(found.length >= 29, `${found.length} found`);
  assert.ok(found.every((t) => /^SRC-[\w-]+$/.test(t.id)) && new Set(found.map((t) => t.id)).size === found.length);
  for (const [name, why] of Object.entries(NOT_HERE)) assert.ok(why && !found.some((t) => t.id === `SRC-${name.slice(5)}`));
});

test('what failed is named', () => {
  assert.deepEqual(failedNames('✔ fine (1ms)\n✖ adds up (0.5ms)\n✖ failing tests:\n✖ adds up (0.5ms)\nFAIL: test_login (users.tests.T)\n'), ['adds up', 'test_login (users.tests.T)']);
});

const problem = { problems: [{ kind: 'missing', text: 'page:/new is new and has no check.' }], notes: [] };
test('something new without a check fails the lane, or only warns when the setting is off', async () => {
  const stop = await matchesApp(null, async () => ({ ...problem, stops: true }));
  assert.match(stop.failing[0].title, /page:\/new is new/);
  const warn = await matchesApp(null, async () => ({ ...problem, stops: false }));
  assert.deepEqual(warn.failing, []);
  assert.match(warn.page, /Only a warning[\s\S]*page:\/new/);
  assert.equal((await matchesApp(null, async () => { throw new Error('unreadable'); })).failing.length, 1);
});

test('a small test that fails twice fails the release; the verdict can be built on, and the page is shown', async () => {
  const node = (id, src) => ({ id, title: id, cmd: [process.execPath, '-e', src], cwd: ROOT });
  const f = await runSmall(ROOT, null, [node('SRC-ok', ''), node('SRC-bad', 'process.exit(1)')]);
  assert.deepEqual(f.failing.map((x) => x.id).filter((id) => id !== 'SRC-COVERAGE'), ['SRC-bad']);
  assert.ok(f.passed >= 1);
  const sha = 'a'.repeat(40), live = 'b'.repeat(40);
  const all = combine([{ id: 'small', title: 'Small tests' }], [{ lane: 'small', sha, ...f }], sha);
  assert.equal(all.ok, false);
  assert.match(markdown(all, { sha, scope: '' }), /\*\*SRC-bad\*\*[\s\S]*Do the checks match the app\?/);
  assert.ok(usable(verdict(all, { sha, live }), { live, isAncestor: () => true }));
});
