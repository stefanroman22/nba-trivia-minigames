// node --test scripts/ui-check/fade-summary.test.mjs: a jump is reported, a fade the machine never drew is not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fadeSummary } from './lib/guest.mjs';

const on = (t, o = 1) => ({ t, present: true, o }), off = (t) => ({ t, present: false });

test('blind only when no frame was drawn around the change', () => {
  const jump = fadeSummary([on(0), on(16), off(33)]);
  assert.deepEqual([jump.intermediate, jump.blind], [0, false]);
  const starved = fadeSummary([on(0), on(110), off(230)]);
  assert.deepEqual([starved.intermediate, starved.blind], [0, true]);
  assert.equal(fadeSummary([on(0), on(200), on(216), off(232)]).blind, false); // slow elsewhere does not excuse a jump
  assert.equal(fadeSummary([on(0), on(16, 0.6), off(33)]).intermediate, 1);
});
