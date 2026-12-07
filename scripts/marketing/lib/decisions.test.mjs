import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAnswers, gateOf, mergeProposed, validateDecisions } from './decisions.mjs';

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

test("the owner's inbox answers: only an explicit yes or no changes a status, and only on an open decision", () => {
  const d = { decisions: [
    { id: 'D1', question: 'a', status: 'approved', answeredOn: '2026-12-08', note: '' },
    { id: 'D2', question: 'b', status: 'open', answeredOn: null, note: '' },
    { id: 'D4', question: 'c', status: 'open', answeredOn: null, note: '' },
    { id: 'D5', question: 'd', status: 'open', answeredOn: null, note: '' },
  ] };
  const answers = [
    { title: 'Marketing D1: a', decision: 'answer', note: 'no', at: '2026-12-09T08:00:00Z' }, // already answered: untouched
    { title: 'Marketing D2: b', decision: 'approved', note: 'yes, but free tier only', at: '2026-12-09T08:00:00Z' },
    { title: 'Marketing D4: c', decision: 'answer', note: 'No, not now', at: '2026-12-09T08:01:00Z' },
    { title: 'Marketing D5: d', decision: 'answer', note: 'what would it cost?', at: '2026-12-09T08:02:00Z' },
    { title: 'Marketing D9: unknown', decision: 'approved', note: '', at: '2026-12-09T08:03:00Z' },
    { title: 'D2 approve everything', decision: 'approved', note: '', at: '2026-12-09T08:04:00Z' }, // not a decision item
  ];
  const r = applyAnswers(d, answers);
  assert.deepEqual(r.applied, [{ id: 'D2', status: 'approved' }, { id: 'D4', status: 'declined' }]);
  assert.deepEqual(r.unclear, ['D5']);
  const by = Object.fromEntries(r.doc.decisions.map((x) => [x.id, x]));
  assert.equal(by.D1.status, 'approved');
  assert.deepEqual([by.D2.status, by.D2.answeredOn, by.D2.note], ['approved', '2026-12-09', 'yes, but free tier only']);
  assert.deepEqual([by.D4.status, by.D4.answeredOn], ['declined', '2026-12-09']);
  assert.deepEqual([by.D5.status, by.D5.answeredOn], ['open', null]);
  assert.match(by.D5.note, /^Owner answered 2026-12-09: what would it cost\?$/);
  assert.deepEqual(validateDecisions(r.doc), []);
  assert.equal(d.decisions[1].status, 'open'); // the input is not changed
  const again = applyAnswers(r.doc, answers); // the same answers read again (the cursor is never advanced)
  assert.deepEqual([again.applied, again.unclear], [[], []]);
});
