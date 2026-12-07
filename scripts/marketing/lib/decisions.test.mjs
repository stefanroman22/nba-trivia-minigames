import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateOf, mergeProposed, validateDecisions } from './decisions.mjs';

const doc = { decisions: [
  { id: 'D1', question: 'Which law?', status: 'approved', answeredOn: '2026-12-08' },
  { id: 'D2', question: 'Events?', status: 'open', answeredOn: null },
  { id: 'D3', question: 'Vercel?', status: 'declined', answeredOn: '2026-12-08' },
] };

test('validation', () => {
  assert.deepEqual(validateDecisions(doc), []);
  const e = validateDecisions({ decisions: [{ id: 'X', question: '', status: 'maybe' }, { id: 'D1', question: 'q', status: 'approved' }] }).join('\n');
  assert.match(e, /id must look like D5/);
  assert.match(e, /question required/);
  assert.match(e, /status must be/);
  assert.match(e, /answeredOn/);
});

test('gate: pass only when every named decision is approved; declined wins; unknown is open', () => {
  assert.equal(gateOf({ gate: 'pipeline', decisions: [] }, doc), 'pass');
  assert.equal(gateOf({ gate: 'owner', decisions: ['D1'] }, doc), 'pass');
  assert.equal(gateOf({ gate: 'owner', decisions: ['D1', 'D2'] }, doc), 'open');
  assert.equal(gateOf({ gate: 'owner', decisions: ['D2', 'D3'] }, doc), 'declined');
  assert.equal(gateOf({ gate: 'owner', decisions: ['D9'] }, doc), 'open');
});

test('proposals: added as open, deduped by question, a taken id renumbered', () => {
  const { doc: next, added } = mergeProposed(doc, [
    { id: 'D2', question: 'New thing?', why: 'w', cost: 'none' },
    { question: 'Which law?' },
    { id: 'D7', question: 'Seven?' },
  ], { today: '2026-12-14' });
  assert.deepEqual(added, ['D4', 'D7']);
  assert.equal(next.decisions.find((d) => d.id === 'D4').status, 'open');
  assert.equal(next.decisions.length, 5);
  assert.equal(doc.decisions.length, 3, 'input untouched');
});
