// node --test scripts/seo/board-push.test.mjs — the findings contract (validateFindings, Task 3's regression findings
// included), the card a finding becomes (renderCard), and board-push's dedupe decisions against an injected fake Notion
// client (as scripts/check-core/board-push.test.mjs). Never calls the real Notion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fpKey } from '../check-core/lib/card-body.mjs';
import { seenText } from '../check-core/board-push.mjs';
import { fingerprintOf, validateFindings, readFindings } from './lib/findings.mjs';
import { renderCard } from './lib/card-body.mjs';
import { pushFindings, cliClient, cli, leakedQuery, privateQueries, publicPaths } from './board-push.mjs';
import { writeRegressionFindings } from './lib/digest.mjs';

const RUN = '20261027-0600-seo';
const SITE = 'https://swishquest.com';
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'seo-board-push-'));

/** A valid `card` finding; `over` replaces fields (the fingerprint follows check and urls, OP-nn|onpage for an OP check, unless given). */
function finding(over = {}) {
  const f = {
    id: `SEO-${RUN}-001`,
    check: 'IX-04',
    severity: 'major',
    urls: [`${SITE}/wordle`, `${SITE}/connections`],
    current: `${SITE}/connections: canonical is ${SITE}/; ${SITE}/wordle: no <link rel="canonical">`,
    expected: 'exactly one <link rel="canonical">, absolute, equal to the sitemap URL; ?ref=x variants keep it',
    files: ['src/app/[game]/page.tsx'],
    howToFix: 'Set alternates.canonical in generateMetadata to the absolute game URL (docs/seo/indexing-guide.md step 4).',
    acceptance: {
      audit: `node scripts/seo/audit.mjs --only IX-04 --site ${SITE}`,
      qa: [{ route: '/wordle', selector: 'link[rel=canonical]', expect: `href=${SITE}/wordle` }],
    },
    decision: 'card',
    ...over,
  };
  if (!('fingerprint' in over)) f.fingerprint = /^OP-/.test(f.check) ? `${f.check}|onpage` : `${f.check}|${[...f.urls].sort().join(',')}`;
  return f;
}
const docOf = (...findings) => ({ runId: RUN, findings });

test('validateFindings rejects a finding without urls, with an unknown check id, or with decision card but no files', () => {
  assert.deepEqual(validateFindings(docOf(finding())), []);
  const noUrls = validateFindings(docOf(finding({ urls: [], fingerprint: 'IX-04|' })));
  assert.ok(noUrls.some((e) => /urls/.test(e)), noUrls.join('\n'));
  const unknown = validateFindings(docOf(finding({ check: 'IX-13' })));
  assert.ok(unknown.some((e) => /check/.test(e) && /IX-13/.test(e)), unknown.join('\n'));
  const noFiles = validateFindings(docOf(finding({ files: [] })));
  assert.ok(noFiles.some((e) => /files/.test(e)), noFiles.join('\n'));
  // Not a card: files may be empty; an owner decision needs its action and click path, a wait its re-check date.
  assert.deepEqual(validateFindings(docOf(finding({ decision: 'none', files: [] }))), []);
  assert.ok(validateFindings(docOf(finding({ decision: 'owner' }))).some((e) => /owner/.test(e)));
  assert.deepEqual(validateFindings(docOf(finding({ decision: 'owner', owner: { action: 'Request indexing', clickPath: 'Search Console → URL Inspection → Request indexing' } }))), []);
  assert.ok(validateFindings(docOf(finding({ decision: 'wait' }))).some((e) => /recheckAfter/.test(e)));
  // Every error names the finding; a bad document names itself.
  assert.ok(noFiles.every((e) => e.includes(`SEO-${RUN}-001`)), noFiles.join('\n'));
  assert.ok(validateFindings({ findings: 'x' }).length >= 2);
  assert.ok(validateFindings(docOf(finding({ fingerprint: 'IX-04|x' }))).some((e) => /fingerprint/.test(e)));
});

test("Task 3's regression findings.json validates (R1)", () => {
  const dir = tmp();
  const evidence = '<meta name="robots" content="noindex">';
  const result = {
    runId: RUN, site: SITE, only: null, gaps: [], counts: { urls: 2, pass: 1, fail: 1 },
    urls: { [`${SITE}/`]: { failures: [] }, [`${SITE}/wordle`]: { failures: [{ id: 'IX-03', url: `${SITE}/wordle`, evidence }] } },
    siteFailures: [{ id: 'IX-11', url: `${SITE}/`, evidence: `${SITE}/wordle is linked from no sitemap URL` }],
    regressions: [{ id: 'IX-03', url: `${SITE}/wordle`, evidence }, { id: 'IX-11', url: `${SITE}/`, evidence: 'orphan' }],
  };
  writeRegressionFindings(result, dir);
  const doc = readFindings(dir);
  assert.equal(doc.findings.length, 2);
  assert.ok(doc.findings.some((f) => f.files.some((x) => /\(/.test(x))), 'CHECKS.md prose in files is accepted');
  assert.deepEqual(validateFindings(doc), []);
  assert.equal(readFindings(path.join(dir, 'missing')), null);
});

test('renderCard: title, P0 for IX-02 on a sitemap url, P2 for IX-12, source prefix seo-check, no attachment field', () => {
  const f = finding();
  const card = renderCard(f, { runId: RUN, site: SITE });
  assert.equal(card.title, '[seo] IX-04 canonical on 2 page(s)');
  assert.deepEqual([card.category, card.priority, card.difficulty, card.target], ['frontend', 'P0', 'standard', 'dev']);
  assert.equal(card.source, `seo-check fp:${fpKey(f.fingerprint)} run:${RUN}`);
  assert.match(fpKey(f.fingerprint), /^[0-9a-f]{12}$/);
  for (const k of ['attach', 'attachment', 'attachments']) assert.equal(k in card, false, k);

  const ix02 = renderCard(finding({ check: 'IX-02', urls: [`${SITE}/wordle`] }), { runId: RUN, site: SITE });
  assert.equal(ix02.priority, 'P0');
  assert.equal(ix02.title, '[seo] IX-02 status on 1 page(s)');
  assert.equal(renderCard(finding({ check: 'IX-12', severity: 'minor' }), { runId: RUN, site: SITE }).priority, 'P2');
  assert.equal(renderCard(finding({ check: 'IX-06' }), { runId: RUN, site: SITE }).priority, 'P1');
  // IX-03 on an expected-noindex page only (not a sitemap URL) is not "the page cannot be indexed"; a regression always is.
  const admin = finding({ check: 'IX-03', urls: [`${SITE}/admin`] });
  assert.equal(renderCard(admin, { runId: RUN, site: SITE }).priority, 'P1');
  assert.equal(renderCard({ ...finding({ check: 'IX-12' }), regression: true }, { runId: RUN, site: SITE }).priority, 'P0');
  assert.equal(renderCard(finding({ files: ['.github/workflows/seo-audit.yml'] }), { runId: RUN, site: SITE }).category, 'CI/CD');

  // The body: every section, the QA assertions and the finding as fenced JSON, the finding last.
  const body = card.body.replace(/\r/g, '');
  for (const h of ['## Current', '## Expected', '## Files', '## How to fix', '## Acceptance', '## QA assertions', '## Finding']) assert.ok(body.includes(`\n${h}\n`), h);
  assert.ok(body.includes(`- ${f.acceptance.audit}`));
  const fences = [...body.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(fences, [f.acceptance.qa, f]);
  assert.ok(body.trimEnd().endsWith('```'));
  assert.ok(body.split('\n').every((l) => l.length <= 1900));
});

// ---- dedupe with a fake client

function fakeClient({ cards = [], shipped = () => true } = {}) {
  const calls = { create: [], comment: [], find: [] };
  const comments = {};
  return {
    calls,
    findCards: (keys) => { calls.find.push(keys); return cards.filter((c) => keys.some((k) => c.source.includes(k))); },
    listComments: (id) => (comments[id] || []).map((text) => ({ text })),
    comment: (id, text) => { calls.comment.push([id, text]); (comments[id] ||= []).push(text); },
    createCard: (m, bodyFile, ...rest) => {
      calls.create.push({ m, body: readFileSync(bodyFile, 'utf8'), rest });
      const id = `new-${calls.create.length}`;
      cards.push({ id, title: m.title, source: m.source, status: 'To Do', commit: '', url: `https://board.test/${id}` });
      return id;
    },
    isShipped: shipped,
  };
}
const push = (client, doc = docOf(finding()), opts = {}) => {
  const out = [];
  const results = pushFindings(doc, client, { site: SITE, log: (l) => out.push(l), workDir: tmp(), ...opts });
  return { results, out };
};
const K = fpKey(finding().fingerprint);

test('pushFindings: open card → comment once per run, no card', () => {
  const client = fakeClient({ cards: [{ id: 'open-1', title: 't', source: `seo-check fp:${K} run:20261020-0600-seo`, status: 'To Do', commit: '' }] });
  const { results, out } = push(client);
  push(client);
  assert.equal(client.calls.create.length, 0);
  assert.deepEqual(client.calls.comment, [['open-1', seenText(RUN)]]);
  assert.deepEqual(results, [{ action: 'skip', id: `SEO-${RUN}-001`, cardId: 'open-1', why: 'open' }]);
  assert.ok(out.some((l) => l === `skip ${K} already open card open-1`), out.join('\n'));
  // The run that created the card does not comment on it.
  const own = fakeClient({ cards: [{ id: 'own-1', title: 't', source: `seo-check fp:${K} run:${RUN}`, status: 'In Progress', commit: '' }] });
  push(own);
  assert.deepEqual(own.calls.comment, []);
});

test('pushFindings: Done card with Commit not on main → skip, no comment', () => {
  const client = fakeClient({ cards: [{ id: 'old-1', title: 'old', source: `seo-check fp:${K} run:r0`, status: 'Done', commit: 'abc1234' }], shipped: () => false });
  const { results } = push(client);
  assert.deepEqual(results, [{ action: 'skip', id: `SEO-${RUN}-001`, cardId: 'old-1', why: 'pending' }]);
  assert.equal(client.calls.create.length + client.calls.comment.length, 0);
  const byHand = fakeClient({ cards: [{ id: 'old-2', title: 'old', source: `seo-check fp:${K} run:r0`, status: 'Done', commit: '' }] });
  assert.equal(push(byHand).results[0].why, 'byHand');
  assert.equal(byHand.calls.create.length + byHand.calls.comment.length, 0);
});

test('pushFindings: Done card with Commit on main → regression card', () => {
  const client = fakeClient({ cards: [{ id: 'old-1', title: 'old', source: `seo-check fp:${K} run:r0`, status: 'Done', commit: 'abc1234', url: 'https://board.test/old-1' }] });
  const { results, out } = push(client);
  assert.equal(client.calls.create.length, 1);
  const { m, body } = client.calls.create[0];
  assert.equal(m.title, '[seo] Regression: IX-04 canonical on 2 page(s)');
  assert.ok(body.includes('https://board.test/old-1'));
  assert.deepEqual(results, [{ action: 'regression', id: `SEO-${RUN}-001`, cardId: 'new-1', title: m.title, why: 'regression of old-1' }]);
  assert.ok(out.includes('regression old-1 → new-1'), out.join('\n'));
  assert.equal(client.calls.comment.length, 0);
  // A regression is P0 whatever its check (IX-06 alone would be P1).
  const ix06 = finding({ check: 'IX-06' });
  const k06 = fpKey(ix06.fingerprint);
  const back = fakeClient({ cards: [{ id: 'old-6', title: 'old', source: `seo-check fp:${k06} run:r0`, status: 'Done', commit: 'abc1234', url: 'https://board.test/old-6' }] });
  assert.equal(renderCard(ix06, { runId: RUN, site: SITE }).priority, 'P1');
  assert.equal(push(back, docOf(ix06)).results[0].action, 'regression');
  assert.equal(back.calls.create[0].m.priority, 'P0');
});

test('pushFindings: decision owner/wait/none → no card', () => {
  const client = fakeClient();
  const doc = docOf(
    finding({ id: `SEO-${RUN}-001`, decision: 'owner', owner: { action: 'Request indexing', clickPath: 'Search Console → URL Inspection → Request indexing' } }),
    finding({ id: `SEO-${RUN}-002`, check: 'IX-05', decision: 'wait', recheckAfter: '2026-11-10T00:00:00.000Z' }),
    finding({ id: `SEO-${RUN}-003`, check: 'IX-06', decision: 'none' }),
  );
  const { results } = push(client, doc);
  assert.equal(client.calls.create.length + client.calls.find.length + client.calls.comment.length, 0);
  assert.deepEqual(results.map((r) => [r.action, r.cardId, r.why]), [['skip', null, 'decision owner'], ['skip', null, 'decision wait'], ['skip', null, 'decision none']]);
  // A new card finding gets exactly one card; --regressions-only keeps only `regression: true` findings.
  const fresh = fakeClient();
  const two = docOf(finding(), { ...finding({ id: `SEO-${RUN}-002`, check: 'IX-03', urls: [`${SITE}/wordle`] }), regression: true });
  assert.deepEqual(push(fresh, two, { regressionsOnly: true }).results.map((r) => [r.action, r.id]), [['card', `SEO-${RUN}-002`]]);
  assert.equal(fresh.calls.create.length, 1);
  // --dry-run reads Notion but writes nothing.
  const dry = fakeClient();
  const { out } = push(dry, docOf(finding()), { dryRun: true });
  assert.equal(dry.calls.create.length, 0);
  assert.equal(out.filter((l) => l.startsWith('card DRY ')).length, 1);
});

test('--dry-run never prints the card body (query data, public log); --print-body does, for a local preview', () => {
  const SENTINEL = 'sentinel nba query 7c1f';
  const doc = docOf(finding({ check: 'OP-02', urls: [`${SITE}/wordle`], current: `Search Console 28 days, /wordle: top query "${SENTINEL}"`,
    howToFix: `Rewrite the title for "${SENTINEL}".`, acceptance: { audit: `node scripts/seo/onpage.mjs --site ${SITE}`, qa: [] } }));
  const run = (extra) => {
    const dir = tmp();
    writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(doc));
    const out = [];
    const client = fakeClient();
    const code = cli(['--run-dir', dir, '--dry-run', ...extra], { log: (m) => out.push(m), err: (m) => out.push(m), client: () => client });
    assert.equal(code, 0, out.join('\n'));
    assert.equal(client.calls.create.length, 0);
    return out.join('\n');
  };
  const plain = run([]);
  assert.match(plain, /^card DRY \[seo\] OP-02 title on 1 page\(s\)$/m);
  assert.ok(!plain.includes(SENTINEL), plain);
  assert.ok(!plain.includes('  | '), 'no body line');
  const preview = run(['--print-body']);
  assert.ok(preview.includes(SENTINEL), preview);
});

test('createCard is called with --target dev always', () => {
  // pushFindings: Target dev and no attachment argument, even with a priority override.
  const client = fakeClient();
  push(client, docOf(finding()), { priorityOverride: 'P0' });
  const { m, rest } = client.calls.create[0];
  assert.deepEqual([m.target, m.priority], ['dev', 'P0']);
  assert.deepEqual(rest, []);
  // cliClient: whatever the card says, the board.mjs argv has --target dev and never an attachment.
  const argv = [];
  const spawn = (cmd, args) => { argv.push(args); return { status: 0, stdout: '{"id":"t-20261207-seo-x"}\n', stderr: '' }; };
  const cli = cliClient({ root: tmp(), spawn, token: null });
  const id = cli.createCard({ ...m, target: 'main', status: 'Backlog' }, 'body.md', ['findings.json']);
  assert.equal(id, 't-20261207-seo-x');
  assert.equal(argv.length, 1, 'create-card only: no attach call');
  const a = argv[0];
  assert.equal(path.basename(a[0]), 'board.mjs');
  assert.equal(a.includes('--status'), false);
  assert.equal(a[a.indexOf('--target') + 1], 'dev');
  assert.equal(a.filter((x) => x === '--target').length, 1);
  assert.equal(a.includes('--attach'), false);
  assert.deepEqual(a.slice(1, 3), ['create-card', m.title]);
  assert.equal(a[a.indexOf('--source') + 1], m.source);
});

// ---- phase 2: the OP checks

const opFinding = (check, over = {}) => finding({
  check, urls: [`${SITE}/wordle`], current: '10 unique words, no how-to-play section', expected: '>= 150 unique words and a How to play H2',
  files: ['src/views/Trivia/MiniGame.tsx'], acceptance: { audit: `node scripts/seo/onpage.mjs --site ${SITE}`, qa: [] }, ...over,
});

test('validateFindings: OP-01..OP-11 are checks; OP-07 and OP-11 never with decision card; OP-12 is unknown', () => {
  for (const id of ['OP-01', 'OP-02', 'OP-03', 'OP-04', 'OP-05', 'OP-06', 'OP-08', 'OP-09', 'OP-10']) {
    assert.deepEqual(validateFindings(docOf(opFinding(id))), [], id);
  }
  for (const id of ['OP-07', 'OP-11']) {
    const errors = validateFindings(docOf(opFinding(id)));
    assert.ok(errors.some((e) => e.includes(id) && /decision card/.test(e)), `${id}: ${errors.join('\n')}`);
    assert.deepEqual(validateFindings(docOf(opFinding(id, { decision: 'none', files: [] }))), [], `${id} none`);
  }
  const unknown = validateFindings(docOf(opFinding('OP-12')));
  assert.ok(unknown.some((e) => /unknown check "OP-12"/.test(e) && /OP-01\.\.OP-11/.test(e) && /IX-01\.\.IX-12/.test(e)), unknown.join('\n'));
  // The GSC rule is unchanged.
  assert.ok(validateFindings(docOf(finding({ check: 'GSC' }))).some((e) => e.endsWith('decision card needs an IX check (GSC findings carry no code change)')));
});

test('OP fingerprints are OP-nn|onpage (one card per OP check): a URL-list fingerprint is rejected; IX and GSC keep their URLs', () => {
  const two = opFinding('OP-05', { urls: [`${SITE}/wordle`, `${SITE}/contexto`] });
  assert.equal(two.fingerprint, 'OP-05|onpage');
  assert.equal(fingerprintOf(two), 'OP-05|onpage');
  assert.deepEqual(validateFindings(docOf(two)), []);
  const listed = validateFindings(docOf({ ...two, fingerprint: `OP-05|${[...two.urls].sort().join(',')}` }));
  assert.ok(listed.some((e) => e.endsWith('fingerprint must be "OP-05|onpage"')), listed.join('\n'));
  // IX and GSC unchanged: check|<sorted urls>.
  assert.equal(fingerprintOf(finding()), `IX-04|${SITE}/connections,${SITE}/wordle`);
  assert.equal(fingerprintOf({ check: 'GSC', urls: [`${SITE}/`] }), `GSC|${SITE}/`);
  assert.ok(validateFindings(docOf(finding({ fingerprint: 'IX-04|onpage' }))).some((e) => /fingerprint/.test(e)));
  // Two runs with different failing pages for OP-05 → the same Source key, so the open card dedupes.
  const runA = renderCard(opFinding('OP-05', { urls: [`${SITE}/wordle`] }), { runId: RUN, site: SITE });
  const runB = renderCard(opFinding('OP-05', { urls: [`${SITE}/contexto`, `${SITE}/guess-mvps`, `${SITE}/wordle`] }), { runId: '20261103-0600-seo', site: SITE });
  assert.equal(runA.keys[0], runB.keys[0]);
  assert.equal(runA.keys[0], fpKey('OP-05|onpage'));
  assert.notEqual(fpKey('OP-05|onpage'), fpKey('OP-02|onpage'));
  // The URLs are still in the body.
  assert.ok(runB.body.includes(`- ${SITE}/guess-mvps`));
});

test('renderCard: OP-01/02/05 are P1, the other OP ids P2, category frontend, the area in the title; no P0 for an OP regression', () => {
  for (const id of ['OP-01', 'OP-02', 'OP-05']) assert.equal(renderCard(opFinding(id), { runId: RUN, site: SITE }).priority, 'P1', id);
  for (const id of ['OP-03', 'OP-04', 'OP-06', 'OP-08', 'OP-09', 'OP-10']) assert.equal(renderCard(opFinding(id), { runId: RUN, site: SITE }).priority, 'P2', id);
  const card = renderCard(opFinding('OP-05'), { runId: RUN, site: SITE });
  assert.equal(card.title, '[seo] OP-05 content on 1 page(s)');
  assert.equal(card.category, 'frontend');
  assert.equal(renderCard(opFinding('OP-08', { files: ['.github/workflows/x.yml'] }), { runId: RUN, site: SITE }).category, 'frontend');
  // A regression (a Done card back, or regression: true) stays the OP priority; for an IX id it is still P0.
  const back = [{ id: 'old-1', url: 'https://board.test/old-1', commit: 'abc1234' }];
  assert.equal(renderCard(opFinding('OP-05'), { runId: RUN, site: SITE, regressionOf: back }).priority, 'P1');
  assert.equal(renderCard(opFinding('OP-09'), { runId: RUN, site: SITE, regressionOf: back }).priority, 'P2');
  assert.equal(renderCard({ ...opFinding('OP-04'), regression: true }, { runId: RUN, site: SITE }).priority, 'P2');
  assert.equal(renderCard(finding({ check: 'IX-06' }), { runId: RUN, site: SITE, regressionOf: back }).priority, 'P0');
});

test('pushFindings: an OP card back after a Done card on main → a regression card at the OP priority, not P0', () => {
  const f = opFinding('OP-02');
  const k = fpKey(f.fingerprint);
  const client = fakeClient({ cards: [{ id: 'old-2', title: 'old', source: `seo-check fp:${k} run:r0`, status: 'Done', commit: 'abc1234', url: 'https://board.test/old-2' }] });
  const { results } = push(client, docOf(f));
  assert.equal(results[0].action, 'regression');
  assert.equal(client.calls.create[0].m.title, '[seo] Regression: OP-02 title on 1 page(s)');
  assert.equal(client.calls.create[0].m.priority, 'P1');
});

test('--validate-only: a valid findings.json → exit 0, "findings: valid (n)", no Notion client; an invalid one → exit 2', () => {
  const run = (doc, extra = []) => {
    const dir = tmp();
    writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(doc));
    const out = [];
    let made = 0;
    const code = cli(['--run-dir', dir, '--validate-only', ...extra], { log: (m) => out.push(m), err: (m) => out.push(m), client: () => { made += 1; throw new Error('no Notion'); } });
    return { code, out, made };
  };
  const ok = run(docOf(finding(), finding({ id: `SEO-${RUN}-002`, check: 'GSC', decision: 'wait', recheckAfter: '2026-11-10', files: undefined, howToFix: undefined, acceptance: undefined })));
  assert.equal(ok.code, 0, ok.out.join('\n'));
  assert.deepEqual(ok.out, ['findings: valid (2)']);
  assert.equal(ok.made, 0);
  const bad = run(docOf(finding({ files: [] }), finding({ id: `SEO-${RUN}-002`, check: 'GSC' })));
  assert.equal(bad.code, 2);
  assert.equal(bad.made, 0);
  assert.ok(bad.out.length >= 2 && bad.out.every((l) => l.startsWith('board-push: invalid findings.json: ')), bad.out.join('\n'));
});

// ---- the board is public: no Search Console query in a ticket

test('privateQueries: the run\'s page × query strings minus the keyword map\'s; leakedQuery matches whole phrases only', () => {
  const dir = tmp();
  assert.deepEqual(privateQueries(dir), [], 'no export, nothing to guard');
  writeFileSync(path.join(dir, 'gsc-analytics-pq.json'), JSON.stringify([
    { keys: [`${SITE}/wordle`, 'nba wordle'], clicks: 3 }, { keys: [`${SITE}/wordle`, 'Wordle NBA Hint Today'], clicks: 1 },
    { keys: [`${SITE}/`, 'nba'], clicks: 9 }, { keys: [`${SITE}/`, 'lebron rookie stats'], clicks: 2 },
  ]));
  const q = privateQueries(dir, { keywordMap: { '/wordle': { primary: 'nba wordle', related: ['nba wordle today'] } } });
  assert.deepEqual(q, ['wordle nba hint today', 'lebron rookie stats']);
  assert.equal(leakedQuery('Users search "Lebron Rookie Stats" here', q), 'lebron rookie stats');
  assert.equal(leakedQuery('lebron rookie statsheet', q), null);
  assert.equal(leakedQuery('The title should name nba wordle', q), null);
});

test('pushFindings: a ticket holding a private query is an error, never filed; the others still go', () => {
  const client = fakeClient();
  const leak = finding({ current: 'ranks for "lebron rookie stats" at position 4' });
  const clean = finding({ id: `SEO-${RUN}-002`, urls: [`${SITE}/wordle`], fingerprint: fingerprintOf('IX-05', `${SITE}/wordle`) });
  const { results } = push(client, docOf(leak, clean), { privateQueries: ['lebron rookie stats'] });
  assert.equal(results[0].action, 'error');
  assert.match(results[0].why, /Search Console query data/);
  assert.equal(results[1].action, 'card');
  assert.equal(client.calls.create.length, 1);
  assert.ok(!client.calls.create[0].body.includes('lebron'));
  assert.equal(results[1].title, client.calls.create[0].m.title);
});

// ---- the weekly research: RS ideas (skill seo-research)

/** A valid RS `card` idea: topic, one dated source, card fields as an IX card. */
const rsFinding = (over = {}) => {
  const f = {
    id: `SEO-${RUN}-010`, check: 'RS', severity: 'minor', topic: 'faq-on-game-pages', urls: [`${SITE}/wordle`],
    current: 'the game pages answer no question a searcher or an AI answer could quote',
    expected: 'each game page answers the three questions people ask about the game, in visible text',
    sources: [{ url: 'https://developers.google.com/search/docs/appearance/ai-features', date: '2026-12-01' }],
    files: ['src/views/Trivia/MiniGame.tsx'], howToFix: 'Add a short FAQ section under How to play.',
    acceptance: { audit: `node scripts/seo/onpage.mjs --site ${SITE}`, qa: [] }, decision: 'card', ...over,
  };
  if (!('fingerprint' in over)) f.fingerprint = `RS|${f.topic}`;
  return f;
};

test('validateFindings: an RS idea with sources (or site evidence) is valid; with neither it is not filed', () => {
  assert.deepEqual(validateFindings(docOf(rsFinding())), []);
  assert.deepEqual(validateFindings(docOf(rsFinding({ sources: undefined, evidence: 'onpage-summary.md: OP-05 fails on 6 game pages' }))), []);
  // An RS idea is filed as card or owner only: wait and none are refused (the rest goes to "Considered, not now").
  for (const decision of ['none', 'wait']) {
    const errors = validateFindings(docOf(rsFinding({ decision, recheckAfter: '2026-12-21', files: undefined, howToFix: undefined, acceptance: undefined })));
    assert.ok(errors.some((e) => e.includes(`decision ${decision} is never allowed for RS`)), `${decision}: ${errors.join('\n')}`);
  }
  // An IX finding keeps none and wait.
  assert.deepEqual(validateFindings(docOf(finding({ decision: 'none', files: [] }))), []);
  const neither = validateFindings(docOf(rsFinding({ sources: undefined })));
  assert.ok(neither.some((e) => /needs sources \[\{ url, date \}\] or evidence \(no source, not filed\)/.test(e)), neither.join('\n'));
  assert.ok(validateFindings(docOf(rsFinding({ sources: [], evidence: '  ' }))).some((e) => /no source, not filed/.test(e)));
  // A card idea keeps the card rules.
  assert.ok(validateFindings(docOf(rsFinding({ files: [] }))).some((e) => /decision card needs files/.test(e)));
  // A paid tool is an owner action, which needs its action and click path.
  assert.deepEqual(validateFindings(docOf(rsFinding({ decision: 'owner', owner: { action: 'Decide on a paid rank tracker', clickPath: 'docs/seo/owner-actions.md' } }))), []);
});

test('validateFindings: a bad RS source URL or date, or a bad topic, is invalid', () => {
  const badUrl = validateFindings(docOf(rsFinding({ sources: [{ url: 'developers.google.com/search', date: '2026-12-01' }] })));
  assert.ok(badUrl.some((e) => /sources\[0\]\.url must be an absolute http\(s\) URL/.test(e)), badUrl.join('\n'));
  const badDate = validateFindings(docOf(rsFinding({ sources: [{ url: 'https://developers.google.com/search', date: 'Dec 2026' }] })));
  assert.ok(badDate.some((e) => /sources\[0\]\.date must be an ISO date/.test(e)), badDate.join('\n'));
  // Evidence does not excuse a broken source.
  assert.ok(validateFindings(docOf(rsFinding({ evidence: 'x', sources: [{ url: 'ftp://x.test/a', date: '2026-12-01' }] }))).some((e) => /sources\[0\]\.url/.test(e)));
  for (const topic of [undefined, '', 'FAQ pages', 'faq_pages', '-faq', 'x'.repeat(61)]) {
    const errors = validateFindings(docOf(rsFinding({ topic, fingerprint: `RS|${topic}` })));
    assert.ok(errors.some((e) => /topic must be a kebab-case slug/.test(e)), `${topic}: ${errors.join('\n')}`);
  }
  // RS is a known check now; the message names it.
  const unknown = validateFindings(docOf(finding({ check: 'RS-01' })));
  assert.ok(unknown.some((e) => /unknown check "RS-01"/.test(e) && /GSC or RS/.test(e)), unknown.join('\n'));
});

test('RS fingerprints are RS|<topic>: a URL fingerprint is rejected; two ideas on the same URL with different topics are two tickets', () => {
  const a = rsFinding();
  assert.equal(fingerprintOf(a), 'RS|faq-on-game-pages');
  const listed = validateFindings(docOf({ ...a, fingerprint: `RS|${SITE}/wordle` }));
  assert.ok(listed.some((e) => e.endsWith('fingerprint must be "RS|faq-on-game-pages"')), listed.join('\n'));
  const b = rsFinding({ id: `SEO-${RUN}-011`, topic: 'llms-txt' });
  assert.deepEqual(validateFindings(docOf(a, b)), []);
  const client = fakeClient();
  const { results } = push(client, docOf(a, b));
  assert.deepEqual(results.map((r) => r.action), ['card', 'card']);
  assert.equal(client.calls.create.length, 2);
  assert.notEqual(client.calls.create[0].m.source, client.calls.create[1].m.source);
  // The same topic on other pages in a later run → the same Source key, so the open card dedupes.
  const later = renderCard(rsFinding({ urls: [`${SITE}/contexto`, `${SITE}/wordle`] }), { runId: '20261103-0600-seo', site: SITE });
  assert.equal(later.keys[0], fpKey('RS|faq-on-game-pages'));
  assert.equal(push(client, docOf(rsFinding({ urls: [`${SITE}/contexto`] }))).results[0].why, 'open');
});

test('renderCard: an RS idea reads "SEO/GEO research idea", is P2 (never P0) and shows its sources in the body', () => {
  const f = rsFinding();
  const card = renderCard(f, { runId: RUN, site: SITE });
  assert.equal(card.title, '[seo] RS SEO/GEO research idea: faq-on-game-pages on 1 page(s)');
  assert.deepEqual([card.category, card.priority, card.target], ['frontend', 'P2', 'dev']);
  assert.equal(renderCard(f, { runId: RUN, site: SITE, regressionOf: [{ id: 'old-1', url: 'https://board.test/old-1', commit: 'abc1234' }] }).priority, 'P2');
  const body = card.body.replace(/\r/g, '');
  assert.match(body, /^SEO run 20261027-0600-seo \(site https:\/\/swishquest\.com\) proposes an SEO\/GEO research idea: faq-on-game-pages for 1 page\(s\)/);
  assert.ok(body.includes('\n## Sources\n- https://developers.google.com/search/docs/appearance/ai-features (2026-12-01)\n'), body);
  const withEvidence = renderCard(rsFinding({ sources: undefined, evidence: 'onpage-summary.md: OP-05 fails on 6 game pages' }), { runId: RUN, site: SITE }).body;
  assert.ok(withEvidence.includes('\n## Sources\n- Site evidence: onpage-summary.md: OP-05 fails on 6 game pages\n'), withEvidence);
  // The finding is still the last fenced JSON block.
  const fences = [...body.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(fences.at(-1), f);
});

test('--validate-only accepts a hand-written RS idea fixture in a run dir', () => {
  const dir = tmp();
  writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(docOf(finding(), rsFinding()), null, 2));
  const out = [];
  const code = cli(['--run-dir', dir, '--validate-only'], { log: (m) => out.push(m), err: (m) => out.push(m), client: () => { throw new Error('no board'); } });
  assert.equal(code, 0, out.join('\n'));
  assert.deepEqual(out, ['findings: valid (2)']);
});

test('pushFindings: an RS idea whose ticket is Done on main is skipped (why done), never a "Regression: RS" ticket', () => {
  const f = rsFinding();
  const k = fpKey(f.fingerprint);
  const client = fakeClient({ cards: [{ id: 'old-rs', title: 'old', source: `seo-check fp:${k} run:r0`, status: 'Done', commit: 'abc1234', url: 'https://board.test/old-rs' }] });
  const { results, out } = push(client, docOf(f));
  assert.deepEqual(results, [{ action: 'skip', id: f.id, cardId: 'old-rs', why: 'done' }]);
  assert.equal(client.calls.create.length, 0);
  assert.ok(out.includes(`skip ${k} research idea already done card old-rs`), out.join('\n'));
  assert.ok(!out.some((l) => l.startsWith('regression ')), out.join('\n'));
  // An IX finding in the same state is still a regression.
  const ix = finding();
  const kx = fpKey(ix.fingerprint);
  const back = fakeClient({ cards: [{ id: 'old-ix', title: 'old', source: `seo-check fp:${kx} run:r0`, status: 'Done', commit: 'abc1234', url: 'https://board.test/old-ix' }] });
  assert.equal(push(back, docOf(ix)).results[0].action, 'regression');
});

test('leakedQuery reads slugs: a hyphenated RS topic spelling a private query is refused; the site\'s own pages and file paths are not', () => {
  const q = ['lebron rookie stats', 'who would win', 'nba quiz'];
  const known = { publicPaths: ['/who-would-win', '/wordle'] };
  assert.equal(leakedQuery('topic lebron-rookie-stats', q, known), 'lebron rookie stats');
  assert.equal(leakedQuery('RS|lebron_rookie_stats', q, known), 'lebron rookie stats');
  assert.equal(leakedQuery(`${SITE}/who-would-win`, q, known), null, 'a page the site has is public');
  assert.equal(leakedQuery(`on \`/who-would-win\` and "/who-would-win/", "${SITE}/who-would-win?ref=x"`, q, known), null, 'its path too');
  assert.equal(leakedQuery(`${SITE}/who-would-win`, q), 'who would win', 'without the public paths it is read as a slug');
  assert.equal(leakedQuery('lebron-rookie-statsheet', q, known), null, 'still whole phrases only');
  // Relative file paths are code, not slugs: src/views/nba_quiz/Page.tsx is no leak of "nba quiz".
  assert.equal(leakedQuery('files: src/views/nba_quiz/Page.tsx, src/app/[game]/nba-quiz.tsx', q, known), null);
  // Through the push: the RS ticket whose topic spells the query is an error, never filed.
  const client = fakeClient();
  const leak = rsFinding({ topic: 'lebron-rookie-stats' });
  const { results } = push(client, docOf(leak), { privateQueries: ['lebron rookie stats'] });
  assert.equal(results[0].action, 'error');
  assert.match(results[0].why, /Search Console query data/);
  assert.equal(client.calls.create.length, 0);
});

test('leakedQuery: a proposed new page, a search-URL source and an encoded query spelling a private query are refused', () => {
  const q = ['lebron rookie stats', 'nba quiz'];
  const known = { publicPaths: ['/wordle', '/career-path'] };
  // a page the site does not have yet: its path is the query's slug
  assert.equal(leakedQuery('add a page at /nba-quiz', q, known), 'nba quiz');
  assert.equal(leakedQuery(`expected: ${SITE}/nba-quiz answers it`, q, known), 'nba quiz');
  // a search-URL source: + and %XX
  assert.equal(leakedQuery('source https://www.google.com/search?q=lebron+rookie+stats (2026-12-10)', q, known), 'lebron rookie stats');
  assert.equal(leakedQuery('https://www.bing.com/search?q=lebron%20rookie%20stats', q, known), 'lebron rookie stats');
  assert.equal(leakedQuery('lebron%2Drookie%2Dstats', q, known), 'lebron rookie stats');
  assert.equal(leakedQuery('broken %E0%A4 escape, nothing else', q, known), null);
  // existing pages stay public
  assert.equal(leakedQuery(`${SITE}/career-path and /wordle`, ['career path'], known), null);
  // Through the push: an RS ticket proposing /nba-quiz is an error, never filed.
  const client = fakeClient();
  const f = rsFinding({ topic: 'quiz-landing-page', expected: 'a new page at /nba-quiz lists the quiz games' });
  const { results } = push(client, docOf(f), { privateQueries: q, publicPaths: known.publicPaths });
  assert.equal(results[0].action, 'error');
  assert.equal(client.calls.create.length, 0);
});

test('publicPaths: the keyword map\'s pages, the run\'s audited URLs and its Search Console pages, never /', () => {
  const dir = tmp();
  assert.deepEqual(publicPaths(dir, { keywordMap: { '/': {}, '/wordle': {} } }), ['/wordle']);
  writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ urls: { [`${SITE}/`]: {}, [`${SITE}/Who-Would-Win/`]: {} } }));
  writeFileSync(path.join(dir, 'gsc-analytics-pq.json'), JSON.stringify([{ keys: [`${SITE}/contexto`, 'q'] }]));
  assert.deepEqual(publicPaths(dir, { keywordMap: { '/wordle': {} } }).sort(), ['/contexto', '/who-would-win', '/wordle']);
});
