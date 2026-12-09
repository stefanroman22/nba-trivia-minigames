// node --test scripts/security/report.test.mjs — public ticket, private advisory, gate, PR comment, fix spec (lib/report.mjs) and detector parsing (lib/detect.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectSteps } from '../team/lib/steps.mjs';
import { addedLines, parseClaudeResult } from './lib/detect.mjs';
import { advisoryIds } from './lib/advisory.mjs';
import { advisoryTokenItem, fixSpec, gateAdvisory, gateComment, groupFindings, ownerItem, prComment, weeklyAdvisories, weeklyRecord, weeklyTicket } from './lib/report.mjs';

const mk = (fp, o = {}) => ({ fingerprint: fp, tool: 'claude', rule: 'idor', category: 'idor', priority: 1, severity: 'high', confidence: 9, title: `t-${fp}`, file: 'backend/users/views.py', line: 10, snippet: 'x', exploitPath: `path-${fp}`, fix: [`Scope the query in \`backend/users/views.py\``], acceptance: 'B gets 404', verify: 'backend/users/tests/test_x.py asserts 404', rootCause: 'unscoped-rooms', area: 'backend', ...o });
const secret = mk('s1', { tool: 'gitleaks', category: 'secret', priority: 4, severity: 'critical', rootCause: 'leaked-secrets', file: '.env', area: 'other', fix: ['Revoke / rotate it first.', 'Read it from the environment in `.env`.'] });
const low = mk('l1', { severity: 'low', category: 'data-leak', priority: 3, rootCause: 'log-email', area: 'backend' });

test('groups: one per root cause and area, most severe first; all secrets in one group', () => {
  const g = groupFindings([low, mk('a'), mk('b'), secret, mk('c', { area: 'frontend', file: 'src/x.ts' })]);
  assert.deepEqual(g.map((x) => x.key), ['leaked-secrets', 'unscoped-rooms::backend', 'unscoped-rooms::frontend', 'log-email::backend']);
  assert.equal(g[1].findings.length, 2);
});

const ID = 'GHSA-2345-6789-cfgh';
const run = () => [mk('a'), mk('b', { file: 'backend/users/rooms.py', fix: ['Check membership in `backend/users/rooms.py`'] }), secret, low];
const detailsOf = (fs) => fs.flatMap((f) => [f.file, f.title, ...f.fix, f.acceptance, f.verify, f.rootCause, f.category, f.exploitPath, f.snippet].filter((x) => x && String(x).length >= 3)); // mk's snippet 'x' is a placeholder

test('(a) public ticket: counts and the advisory id; no file, line, title, fix step, acceptance, verify or leaked credential', () => {
  const fs = run();
  const t = weeklyTicket(fs, { date: '2026-10-30', runId: 'r1', advisories: [{ id: ID, url: 'https://github.com/x/y/security/advisories/' + ID }] });
  assert.equal(t.priority, 'P0');
  assert.match(t.title, /^\[security\] Weekly scan 2026-10-30: 4 new \(1 critical, 2 high, 1 low\)$/);
  assert.match(t.source, /^security-check fp:a,b,s1,l1 run:r1$/);
  assert.ok(t.body.includes(`Security advisory (private): ${ID}`));
  assert.deepEqual(advisoryIds(t.body), [ID]);
  assert.ok(t.body.includes('1 critical, 2 high, 1 low'));
  for (const x of detailsOf(fs)) assert.ok(!t.body.includes(x), x);
  assert.doesNotMatch(t.body, /[\w./-]+\.\w+:\d+/);
  for (const x of ['Leaked', 'credential', 'Revoke', 'idor', 'unscoped']) assert.ok(!t.body.includes(x), x);
  assert.equal(detectSteps(t.body).steps.length, 0);
});

test('(b) public ticket cannot be rendered without an advisory', () => {
  assert.throws(() => weeklyTicket(run(), { date: '2026-10-30', advisories: [] }), /no advisory/);
  assert.throws(() => weeklyTicket(run(), { date: '2026-10-30' }), /no advisory/);
});

test('(c) weekly advisory: the details, owner actions first for secrets, steps 1..N naming files; no exploit path or code', () => {
  const hist = { ...secret, fingerprint: 's2', commit: 'abcdef1234567', line: 7, file: 'backend/.env.old' };
  const fs = [mk('a', { snippet: 'Room.objects.get(pk=pk)' }), mk('b', { file: 'backend/users/rooms.py', fix: ['Check membership in `backend/users/rooms.py`'] }), secret, hist, low];
  const adv = weeklyAdvisories(fs, { date: '2026-10-30', runId: 'r1' });
  assert.equal(adv.length, 1);
  const [a] = adv;
  assert.equal(a.severity, 'critical');
  assert.match(a.summary, /^Weekly security scan 2026-10-30: 5 new \(2 critical, 2 high, 1 low\)$/);
  assert.deepEqual([...a.fingerprints].sort(), ['a', 'b', 'l1', 's1', 's2']);
  for (const h of ['### Affected files', '### Fix steps', '### Acceptance criteria', '### How to verify (test to add)']) assert.ok(a.description.includes(h), h);
  assert.match(a.description, /Owner actions first[\s\S]*Revoke \/ rotate every credential/);
  assert.match(a.description, /Deleting it from the code alone is not a fix/);
  assert.ok(a.description.indexOf('Leaked secrets') < a.description.indexOf('t-a'));
  const steps = detectSteps(a.description);
  assert.equal(steps.hasPlan, true);
  assert.deepEqual(steps.steps.map((s) => s.n), steps.steps.map((_, i) => i + 1));
  assert.match(a.description, /`backend\/.env.old` — /);
  assert.match(a.description, /`backend\/users\/views.py:10` — /);
  for (const x of ['path-a', 'path-s2', 'path-l1', 'Room.objects.get(pk=pk)', 'abcdef1', 'backend/.env.old:7']) assert.ok(!a.description.includes(x), x);
  assert.match(weeklyAdvisories([low], { date: 'd', test: true })[0].summary, /^\[test\] /);
});

test('(d) a run too large for one advisory splits under the API limit; fingerprints complete and disjoint', () => {
  const deps = Array.from({ length: 400 }, (_, i) => mk(`d${i}`, { tool: 'osv', category: 'dependency', severity: i % 7 ? 'medium' : 'high', rootCause: 'package-lock.json', file: 'package-lock.json', line: null, area: 'deps',
    title: `pkg-${i}@1.0.${i} has known vulnerabilities GHSA-xxxx-${i}`, fix: [`Upgrade pkg-${i} to 1.0.${i + 1} or later in \`package-lock.json\` and re-run npm ci to refresh the lockfile entry.`], acceptance: `npm ls pkg-${i} shows 1.0.${i + 1} or later`, verify: `osv-scanner on package-lock.json reports no advisory for pkg-${i}` }));
  const adv = weeklyAdvisories(deps, { date: '2026-10-30', maxChars: 60000 });
  assert.ok(adv.length >= 2, `${adv.length} advisories`);
  for (const [i, a] of adv.entries()) {
    assert.ok(a.description.length <= 65535, `${a.description.length}`);
    assert.match(a.summary, new RegExp(`part ${i + 1} of ${adv.length}$`));
  }
  assert.match(adv[1].description, /\(continued\)/);
  const all = adv.flatMap((a) => a.fingerprints);
  assert.equal(all.length, 400);
  assert.equal(new Set(all).size, 400);
  const n = detectSteps(adv.map((a) => a.description).join('\n')).steps.map((s) => s.n);
  assert.deepEqual(n, n.map((_, i) => i + 1));
});

test('(e) gate comment: count and the advisory line; without one says so; never a detail', () => {
  const fs = [mk('a', { snippet: 'Room.objects.get(pk=pk)' }), secret];
  const c = gateComment(fs, { advisory: { id: ID } });
  assert.match(c, /^Security gate blocked the push to main \(2 high\/critical finding\(s\): 1 critical, 1 high\)/);
  assert.deepEqual(advisoryIds(c), [ID]);
  const none = gateComment(fs);
  assert.match(none, /could not be stored privately/);
  assert.match(none, /Re-run the gate once the advisory token is set\.$/);
  assert.doesNotMatch(none, /state/);
  assert.deepEqual(advisoryIds(none), []);
  for (const t of [c, none]) {
    for (const x of detailsOf(fs)) assert.ok(!t.includes(x), x);
    assert.doesNotMatch(t, /[\w./-]+\.\w+:\d+/);
  }
});

test('(f) gate advisory: what the comment held before (what and where), never the exploit path or the code', () => {
  const a = gateAdvisory([mk('a', { snippet: 'Room.objects.get(pk=pk)' }), secret], { ticket: 't-20261211-x', date: '2026-12-11' });
  assert.equal(a.severity, 'critical');
  assert.match(a.summary, /^Security gate 2026-12-11: 2 blocking finding\(s\) for ticket t-20261211-x$/);
  assert.match(a.description, /in backend\/users\/views.py:10/);
  assert.match(a.description, /- Scope the query in `backend\/users\/views.py`/);
  assert.match(a.description, /revoked by the owner/);
  assert.ok(!a.description.includes('path-a') && !a.description.includes('Room.objects.get(pk=pk)') && !a.description.includes('path-s1'));
});

test('(g) owner item: only for leaked secrets, names the advisory, nothing about where', () => {
  assert.equal(ownerItem([mk('a'), low]), null);
  const i = ownerItem([secret, { ...secret, fingerprint: 's2' }, mk('a')], { ticket: 't-20261211-security', advisories: [{ id: ID }] });
  assert.equal(i.kind, 'question');
  assert.equal(i.division, 'security');
  assert.equal(i.ticket, null);
  assert.match(i.title, /^Revoke 2 leaked credentials/);
  assert.ok(i.why.includes(ID));
  assert.match(i.why, /ticket t-20261211-security/);
  assert.ok(!i.why.includes('.env'));
  const local = ownerItem([secret], { advisories: [] });
  assert.match(local.why, /could not be created: run `node scripts\/security\/run.mjs weekly --board dry --llm off` locally/);
  assert.ok(!local.why.includes('.env'));
});

test('(h) advisory token item: names the secret and the permission, no detail', () => {
  const i = advisoryTokenItem(run());
  assert.equal(i.kind, 'question');
  assert.equal(i.key, 'security-advisory-token');
  assert.match(i.why, /SECURITY_ADVISORY_TOKEN/);
  assert.match(i.why, /"Repository security advisories: Read and write"/);
  assert.match(i.why, /Actions secret SECURITY_ADVISORY_TOKEN only/);
  assert.match(i.why, /"Read-only" as SECURITY_ADVISORY_READ_TOKEN in the pipeline env/);
  assert.doesNotMatch(i.why, /cloud routine|\.env\.team/);
  const refused = advisoryTokenItem(run(), { refused: 'gh: Bad credentials (HTTP 401)' });
  assert.match(refused.title, /refused/);
  assert.match(refused.why, /was refused \(gh: Bad credentials \(HTTP 401\)\)/);
  for (const x of [i, refused]) assert.ok(x.why.length < 600, `${x.why.length} characters`);
  assert.match(i.why, /4 new issues \(1 critical, 2 high, 1 low\)/);
  for (const x of detailsOf(run()).filter((x) => x !== 'secret')) assert.ok(!`${i.title} ${i.why}`.includes(x), x); // "Actions secret" is the token's kind, not a category
});

test('(i) weekly record without an advisory: partial, says why, no detail', () => {
  const r = weeklyRecord({ fresh: run(), noAdvisory: true, secrets: 1 });
  assert.equal(r.status, 'partial');
  assert.match(r.summary, /did not file the ticket because the private advisory could not be created \(secret SECURITY_ADVISORY_TOKEN\)/);
  assert.deepEqual(r.items, []);
  assert.ok(!/views\.py|rooms\.py|\.env\b|t-a/.test(r.summary));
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
