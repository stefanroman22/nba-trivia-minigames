// node --test scripts/security/report.test.mjs — ticket, PR comment, fix spec (lib/report.mjs) and detector parsing (lib/detect.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectSteps } from '../team/lib/steps.mjs';
import { addedLines, parseClaudeResult } from './lib/detect.mjs';
import { fixSpec, gateComment, groupFindings, ownerItem, prComment, weeklyRecord, weeklyTicket } from './lib/report.mjs';

const mk = (fp, o = {}) => ({ fingerprint: fp, tool: 'claude', rule: 'idor', category: 'idor', priority: 1, severity: 'high', confidence: 9, title: `t-${fp}`, file: 'backend/users/views.py', line: 10, snippet: 'x', exploitPath: `path-${fp}`, fix: [`Scope the query in \`backend/users/views.py\``], acceptance: 'B gets 404', verify: 'backend/users/tests/test_x.py asserts 404', rootCause: 'unscoped-rooms', area: 'backend', ...o });
const secret = mk('s1', { tool: 'gitleaks', category: 'secret', priority: 4, severity: 'critical', rootCause: 'leaked-secrets', file: '.env', area: 'other', fix: ['Revoke / rotate it first.', 'Read it from the environment in `.env`.'] });
const low = mk('l1', { severity: 'low', category: 'data-leak', priority: 3, rootCause: 'log-email', area: 'backend' });

test('groups: one per root cause and area, most severe first; all secrets in one group', () => {
  const g = groupFindings([low, mk('a'), mk('b'), secret, mk('c', { area: 'frontend', file: 'src/x.ts' })]);
  assert.deepEqual(g.map((x) => x.key), ['leaked-secrets', 'unscoped-rooms::backend', 'unscoped-rooms::frontend', 'log-email::backend']);
  assert.equal(g[1].findings.length, 2);
});

test('weekly ticket: P0 for high+, numbered steps across groups name files (the brief takes them as the plan), secrets say revoke first', () => {
  const t = weeklyTicket([mk('a'), mk('b', { file: 'backend/users/rooms.py', fix: ['Check membership in `backend/users/rooms.py`'] }), secret, low], { date: '2026-10-30', runId: 'r1' });
  assert.equal(t.priority, 'P0');
  assert.match(t.title, /^\[security\] Weekly scan 2026-10-30: 4 new \(1 critical, 2 high, 1 low\)$/);
  assert.match(t.source, /^security-check fp:a,b,s1,l1|^security-check fp:/);
  assert.match(t.body, /Owner actions first[\s\S]*Revoke \/ rotate every credential/);
  assert.match(t.body, /Deleting it from the code alone is not a fix/);
  const steps = detectSteps(t.body);
  assert.equal(steps.hasPlan, true);
  assert.deepEqual(steps.steps.map((s) => s.n), steps.steps.map((_, i) => i + 1));
  assert.ok(t.body.indexOf('Leaked secrets') < t.body.indexOf('t-a'));
  for (const h of ['### Affected files', '### Fix steps', '### Acceptance criteria', '### How to verify (test to add)']) assert.ok(t.body.includes(h), h);
});

test('weekly ticket is public: no exploit path, no code, no attachment, no commit or line of a leaked secret', () => {
  const hist = { ...secret, fingerprint: 's2', commit: 'abcdef1234567', line: 7, file: 'backend/.env.old' };
  const t = weeklyTicket([mk('a', { snippet: 'Room.objects.get(pk=pk)' }), hist, low], { date: '2026-12-11', runId: 'r1' });
  for (const x of ['path-a', 'path-s2', 'path-l1', 'Why it is exploitable', 'Room.objects.get(pk=pk)', 'abcdef1', 'backend/.env.old:7', 'findings.json']) assert.ok(!t.body.includes(x), x);
  assert.match(t.body, /`backend\/.env.old` — /);
  assert.match(t.body, /`backend\/users\/views.py:10` — /);
});

test('owner item: only for leaked secrets, a question naming the ticket, nothing about where', () => {
  assert.equal(ownerItem([mk('a'), low]), null);
  const i = ownerItem([secret, { ...secret, fingerprint: 's2' }, mk('a')], { ticket: 't-20261211-security' });
  assert.equal(i.kind, 'question');
  assert.equal(i.division, 'security');
  assert.equal(i.ticket, null);
  assert.match(i.title, /^Revoke 2 leaked credentials/);
  assert.match(i.why, /ticket t-20261211-security/);
  assert.ok(!i.why.includes('.env'));
});

test('weekly record: one plain sentence of counts; partial on a failed detector or a missing ticket', () => {
  const quiet = weeklyRecord({ still: ['x', 'y'], resolved: ['z'] });
  assert.equal(quiet.status, 'ok');
  assert.equal(quiet.summary, 'The weekly security scan found nothing new, 2 earlier findings are still open and 1 was fixed since the last scan.');
  assert.deepEqual(quiet.items, []);
  assert.equal(weeklyRecord({}).summary, 'The weekly security scan found nothing new.');
  const busy = weeklyRecord({ fresh: [mk('a'), secret], ticket: 't-20261211-sec', secrets: 1 });
  assert.equal(busy.status, 'ok');
  assert.equal(busy.summary, 'The weekly security scan found 2 new issues (1 critical, 1 high) and filed one ticket for the pipeline to fix them; a leaked credential needs you to revoke it.');
  assert.deepEqual(busy.items, [{ title: 'Security scan: 2 new (1 critical, 1 high)', result: 'filed', ref: 't-20261211-sec' }]);
  assert.deepEqual(busy.counts, { new: 2, stillOpen: 0, resolved: 0, secrets: 1 });
  const broken = weeklyRecord({ fresh: [low], failed: ['osv'] });
  assert.equal(broken.status, 'partial');
  assert.match(broken.summary, /did not file the ticket; the dependency check did not run, so a backup trigger this week runs the scan again\.$/);
  for (const r of [quiet, busy, broken]) assert.ok(!/path-|views\.py|\.env/.test(r.summary));
});

test('gate comment: what and where for the next attempt, never the exploit path or the code', () => {
  const c = gateComment([mk('a', { snippet: 'Room.objects.get(pk=pk)' }), secret]);
  assert.match(c, /^Security gate blocked the push to main \(2 high\/critical finding\(s\)\)/);
  assert.match(c, /in backend\/users\/views.py:10/);
  assert.match(c, /- Scope the query in `backend\/users\/views.py`/);
  assert.match(c, /revoked by the owner/);
  assert.ok(!c.includes('path-a') && !c.includes('Room.objects.get(pk=pk)') && !c.includes('path-s1'));
});

test('PR comment: no exploit paths (public repo), one marker, secret warning', () => {
  const c = prComment({ blockingFindings: [mk('a'), secret], otherFindings: [low], result: 'fail', rounds: 2, maxRounds: 2, autofix: true });
  assert.ok(c.startsWith('<!-- security-scan -->'));
  assert.ok(!c.includes('path-a') && !c.includes('path-l1'));
  assert.match(c, /a human has to fix or dismiss/);
  assert.match(c, /revoke \/ rotate it at the provider now/);
  assert.match(prComment({ result: 'pass' }), /No findings with confidence ≥ 8/);
});

test('fix spec: numbered steps naming files, then the findings with their exploit path', () => {
  const s = fixSpec([low, mk('a')], { branch: 'feat/x', pr: 12, round: 1 });
  assert.equal(detectSteps(s).steps.length, 2);
  assert.match(s, /path-a/);
  assert.match(s, /PR #12 → main/);
});

test('addedLines: added line numbers of the head side per file', () => {
  const diff = ['diff --git a/a.py b/a.py', '--- a/a.py', '+++ b/a.py', '@@ -3,0 +4,2 @@', '+x = 1', '+y = 2', '@@ -9 +11 @@', '-old', '+new', 'diff --git a/gone.py b/gone.py', '--- a/gone.py', '+++ /dev/null', '@@ -1 +0,0 @@', '-z'].join('\n');
  const m = addedLines(diff);
  assert.deepEqual([...m.get('a.py')], [4, 5, 11]);
  assert.equal(m.has('gone.py'), false);
});

test('parseClaudeResult: fenced or bare JSON; no findings array throws', () => {
  assert.deepEqual(parseClaudeResult('Done.\n```json\n{"findings": []}\n```'), []);
  assert.equal(parseClaudeResult('x {"findings": [{"rule": "a"}]} y').length, 1);
  assert.throws(() => parseClaudeResult('{"nope": 1}'));
});
