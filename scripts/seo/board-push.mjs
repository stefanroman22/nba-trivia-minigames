#!/usr/bin/env node
// An SEO run's findings.json (lib/findings.mjs) → one ordinary board ticket (docs/team/BOARD.md, scripts/board.mjs) per
// `decision: 'card'` finding, deduped by the ticket's Source (`seo-check fp:<fpKey> run:<runId>`).
// Spec: docs/superpowers/specs/2026-10-25-seo-agent-design.md §5, §8.
//   node scripts/seo/board-push.mjs --run <runId> [--run-dir <dir>] [--dry-run [--print-body]] [--priority P0|P1|P2] [--regressions-only]
//   node scripts/seo/board-push.mjs --run <runId> [--run-dir <dir>] --validate-only
// Validates findings.json first: errors → exit 2, one line per error. --validate-only stops there: `findings: valid (<n>)`
// and exit 0, never a board call (the seo agent's validator). --regressions-only keeps the `regression: true`
// findings (the post-deploy workflow). The same decision table as scripts/check-core/board-push.mjs (its decide()):
//   - any non-Done card → no card; one "seen again in run <id>" comment per card per run (none in QA, none when the
//     card's own Source says run:<id>).
//   - a Done card with an empty Commit was closed by hand → skip; a Done card whose Commit is not on origin/main → skip.
//   - all hits Done and their Commit on origin/main → one Regression card linking them.
// Tickets: Target always dev, never an attachment (QA treats an attached findings.json as a check card); the finding is
// in the body. The board is public: a ticket whose text holds a Search Console query of the run (gsc-analytics-pq.json,
// apart from the keyword map's own keywords) is refused as an error, never filed. Prints one line per finding:
//   card <id|DRY> <title>
//   skip <key> <why>                (already open card <id> · done without commit (closed by hand) card <id> · decision owner …)
//   regression <old card> → <new card>
//   error <key> <message>           (that finding only; the others still run → exit 1)
// --dry-run reads the board but writes nothing, and never prints a ticket body (the weekly log is public): --print-body
// adds it, for a local manual preview only (run.mjs never passes it).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { decide, seenText, sourceHasRun, ticketRef } from '../check-core/board-push.mjs';
import { boardClient } from '../check-core/lib/team-state.mjs';
import { KEYWORD_MAP_PATH } from './onpage.mjs';
import { RS_CHECK, readFindings, validateFindings } from './lib/findings.mjs';
import { renderCard } from './lib/card-body.mjs';
import { loadConfig } from './lib/config.mjs';
import { RUNS_ROOT } from './audit.mjs';

const PRIORITIES = ['P0', 'P1', 'P2'];
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const seenRe = (runId) => new RegExp(`${esc(seenText(runId))}(?![\\w-])`);

/**
 * The board through scripts/board.mjs (check-core/lib/team-state.mjs boardClient, one process per call), shipped-ness
 * through git. createCard always passes --target dev and never an attachment. `spawn` is injectable for tests.
 */
export function cliClient({ root = ROOT, spawn = spawnSync, ...opts } = {}) {
  const b = boardClient({ root, spawn, ...opts });
  let fetched = false;
  return {
    findCards: b.findCards,
    listComments: b.listComments,
    comment: b.comment,
    createCard: (m, bodyFile) => b.createCard({ ...m, target: 'dev', status: undefined }, bodyFile),
    isShipped: (sha) => {
      if (!fetched) { spawn('git', ['fetch', '--quiet', 'origin', 'main'], { cwd: root }); fetched = true; }
      return spawn('git', ['merge-base', '--is-ancestor', sha, 'origin/main'], { cwd: root }).status === 0;
    },
  };
}

/**
 * The run's Search Console queries (`<runDir>/gsc-analytics-pq.json`, rows { keys: [page, query] }) that no ticket may
 * hold: lowercased, at least 4 characters, minus every query that a keyword of scripts/seo/keyword-map.json contains
 * (those are the owner's public target keywords). No file → []. `keywordMap` is injectable for tests.
 */
export function privateQueries(runDir, { keywordMap = null } = {}) {
  const file = path.join(runDir, 'gsc-analytics-pq.json');
  if (!existsSync(file)) return [];
  let rows;
  try { rows = JSON.parse(readFileSync(file, 'utf8')); } catch { return []; }
  let map = keywordMap;
  if (!map) { try { map = JSON.parse(readFileSync(KEYWORD_MAP_PATH, 'utf8')); } catch { map = {}; } }
  const keywords = Object.values(map).flatMap((k) => [k?.primary, ...(k?.related || [])]).filter(Boolean).map((k) => String(k).toLowerCase());
  const out = new Set();
  for (const r of Array.isArray(rows) ? rows : []) {
    const q = String(r?.keys?.[1] ?? '').trim().toLowerCase();
    if (q.length >= 4 && !keywords.some((k) => k.includes(q))) out.add(q);
  }
  return [...out];
}

/**
 * The paths of the pages the site already has, lowercased, never `/`: the keys of scripts/seo/keyword-map.json, the
 * audited URLs of the run (`<runDir>/results.json`) and the pages of its Search Console export. A page slug of the site
 * is public (the sitemap lists it), so it is no leak even when it spells a query. `keywordMap` is injectable for tests.
 */
export function publicPaths(runDir, { keywordMap = null } = {}) {
  const out = new Set();
  const add = (u) => {
    let p = String(u ?? '');
    try { p = new URL(p, 'https://x.invalid').pathname; } catch { return; }
    p = p.replace(/\/+$/, '').toLowerCase();
    if (p) out.add(p);
  };
  const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
  let map = keywordMap;
  if (!map) map = json(KEYWORD_MAP_PATH) ?? {};
  Object.keys(map).forEach(add);
  Object.keys(json(path.join(runDir, 'results.json'))?.urls ?? {}).forEach(add);
  const rows = json(path.join(runDir, 'gsc-analytics-pq.json'));
  for (const r of Array.isArray(rows) ? rows : []) add(r?.keys?.[0]);
  return [...out];
}

/** `+` as a space and every %XX run decoded (a search-URL source such as `?q=a+b%20c`); an invalid run stays as it is. */
const urlDecoded = (t) => t.replace(/\+/g, ' ').replace(/(?:%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } });
/** A relative file path (`src/views/nba_quiz/Page.tsx`: a `/` and an extension): never read as a slug. */
const FILE_PATH_RE = /(?:[\w.@[\]()-]+\/)+[\w.@[\]()-]+\.[a-z0-9]{1,5}(?![\p{L}\p{N}])/gu;

/**
 * The first private query `text` holds as a whole phrase (case-insensitive), or null. Three readings: the text as it
 * is; URL-decoded (`+` and %XX: a search-URL source); and, of the decoded text, a slug reading with every run of
 * `-` / `_` as a space (an RS topic `lebron-rookie-stats`, its fingerprint, a proposed new page `/nba-quiz`). The slug
 * reading leaves out `publicPaths` (pages the site already has: public in the sitemap) and relative file paths, and
 * reads everything else, URLs included.
 */
export function leakedQuery(text, queries, { publicPaths: known = [] } = {}) {
  const raw = String(text).toLowerCase();
  const decoded = urlDecoded(raw);
  let slug = decoded;
  for (const p of [...known].sort((a, b) => b.length - a.length)) {
    if (p && p !== '/') slug = slug.replace(new RegExp(`${esc(p)}(?![\\p{L}\\p{N}_-])`, 'gu'), ' ');
  }
  slug = slug.replace(FILE_PATH_RE, ' ').replace(/[-_]+/g, ' ');
  const texts = [raw, decoded, slug];
  return queries.find((q) => texts.some((t) => t.includes(q) && new RegExp(`(^|[^\\p{L}\\p{N}])${esc(q)}($|[^\\p{L}\\p{N}])`, 'u').test(t))) ?? null;
}

/**
 * Pushes a validated findings document. → [{ action: 'card'|'skip'|'regression'|'error', id, cardId|null, why }]
 * (`why`: 'new', 'regression of <old ids>', 'open'|'byHand'|'pending', 'done' (an RS idea whose ticket is Done on main:
 * never a regression), 'decision <owner|wait|none>', or the error; a filed
 * ticket also has its `title`). `privateQueries`: privateQueries(runDir): a ticket whose text holds one is an error;
 * `publicPaths`: publicPaths(runDir), the site's own page paths, exempt from leakedQuery's slug reading.
 */
export function pushFindings(doc, client, { dryRun = false, printBody = false, priorityOverride = null, regressionsOnly = false, site = loadConfig().site, privateQueries: secretQueries = [], publicPaths: knownPaths = [],
  log = console.log, workDir = path.join(uicHome(), 'seo', 'board-push', String(doc.runId)) } = {}) {
  const runId = doc.runId;
  const findings = (doc.findings || []).filter((f) => !regressionsOnly || f.regression === true);
  const results = [];
  const commented = new Set();
  log(`board-push seo-check run ${runId}: ${findings.length} finding(s) · ${findings.filter((f) => f.decision === 'card').length} card decision(s)${regressionsOnly ? ' · regressions only' : ''}${priorityOverride ? ` · priority ${priorityOverride}` : ''}${dryRun ? ' · DRY RUN' : ''}`);

  findings.forEach((f, i) => {
    let key = f.fingerprint;
    try {
      const probe = renderCard(f, { runId, site });
      key = probe.keys[0];
      if (f.decision !== 'card') {
        log(`skip ${key} decision ${f.decision} (${f.id})`);
        results.push({ action: 'skip', id: f.id, cardId: null, why: `decision ${f.decision}` });
        return;
      }
      const d = decide(probe.keys, client);
      // A research idea whose ticket is Done and shipped is done: proposing it again is no regression to file.
      if (d.action === 'regression' && f.check === RS_CHECK) {
        for (const c of d.done) log(`skip ${key} research idea already done card ${c.id}`);
        results.push({ action: 'skip', id: f.id, cardId: d.done[0].id, why: 'done' });
        return;
      }
      if (d.action === 'skip') {
        const cards = d.open.length ? d.open : d.done;
        for (const c of cards) {
          if (d.why === 'open' && c.status !== 'QA' && !commented.has(c.id)) {
            commented.add(c.id);
            const text = seenText(runId);
            if (sourceHasRun(c.source, runId)) log(`  (card ${c.id} was created from run ${runId}: no comment)`);
            else if (client.listComments(c.id).some((x) => seenRe(runId).test(String(x.text || '')))) log(`  (card ${c.id} already has "${text}")`);
            else if (dryRun) log(`  (dry: would comment on ${c.id}: ${text})`);
            else { client.comment(c.id, text); log(`  commented on ${c.id}: ${text}`); }
          }
          const why = d.why === 'open' ? 'already open' : d.why === 'byHand' ? 'done without commit (closed by hand)' : `done, fix ${String(c.commit).slice(0, 7)} not on origin/main yet,`;
          log(`skip ${key} ${why} card ${c.id}`);
        }
        results.push({ action: 'skip', id: f.id, cardId: cards[0].id, why: d.why });
        return;
      }
      const regressionOf = d.done.map((h) => ({ id: h.id, url: ticketRef(h), commit: h.commit }));
      const m = renderCard(f, { runId, site, regressionOf, priority: priorityOverride });
      if (leakedQuery(`${m.title}\n${m.body}`, secretQueries, { publicPaths: knownPaths })) throw new Error('the ticket text holds Search Console query data (the board is public): not filed; rewrite current/howToFix without it');
      let id = 'DRY';
      if (dryRun) {
        log(`card DRY ${m.title}`);
        log(`  Category ${m.category} · Priority ${m.priority} · Difficulty ${m.difficulty} · Status To Do · Target ${m.target}`);
        log(`  Source ${m.source}`);
        log('  Attachment none (the finding is in the body)');
        if (printBody) log(m.body.trimEnd().split('\n').map((l) => `  | ${l}`).join('\n'));
      } else {
        const dir = path.join(workDir, String(i + 1));
        mkdirSync(dir, { recursive: true });
        const bodyFile = path.join(dir, 'body.md');
        writeFileSync(bodyFile, m.body);
        id = client.createCard(m, bodyFile);
        log(`card ${id} ${m.title}`);
      }
      for (const h of regressionOf) log(`regression ${h.id} → ${id}`);
      results.push(d.action === 'regression'
        ? { action: 'regression', id: f.id, cardId: id, title: m.title, why: `regression of ${regressionOf.map((h) => h.id).join(',')}` }
        : { action: 'card', id: f.id, cardId: id, title: m.title, why: 'new' });
    } catch (e) {
      log(`error ${key} ${String(e.message || e).split('\n')[0]}`);
      results.push({ action: 'error', id: f.id, cardId: null, why: String(e.message || e) });
    }
  });

  const n = (a) => results.filter((r) => r.action === a).length;
  log(`board-push done: ${n('card')} new · ${n('regression')} regression · ${n('skip')} skipped · ${n('error')} error(s)${dryRun ? ' (dry run: nothing written)' : ''}`);
  return results;
}

function parseArgs(argv) {
  const o = { run: null, runDir: null, dryRun: false, printBody: false, priority: null, regressionsOnly: false, validateOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run') o.run = argv[++i];
    else if (a === '--run-dir') o.runDir = argv[++i];
    else if (a === '--priority') o.priority = argv[++i];
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--print-body') o.printBody = true;
    else if (a === '--regressions-only') o.regressionsOnly = true;
    else if (a === '--validate-only') o.validateOnly = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

/** The CLI → exit code. `client`: a factory for the board client, called only when findings are pushed. */
export function cli(argv, { log = console.log, err = console.error, client = cliClient } = {}) {
  let o;
  try { o = parseArgs(argv); } catch (e) { err(`board-push: ${e.message}`); return 2; }
  if (!o.run && !o.runDir) { err('board-push: --run <runId> (or --run-dir <dir>) required'); return 2; }
  if (o.priority && !PRIORITIES.includes(o.priority)) { err(`board-push: --priority ${PRIORITIES.join('|')}`); return 2; }
  const runDir = path.resolve(o.runDir || path.join(RUNS_ROOT, o.run));
  let doc;
  try { doc = readFindings(runDir); } catch (e) { err(`board-push: invalid findings.json: ${e.message}`); return 2; }
  if (!doc) { err(`board-push: no findings.json in ${runDir}`); return 1; }
  const errors = validateFindings(doc);
  if (errors.length) { for (const e of errors) err(`board-push: invalid findings.json: ${e}`); return 2; }
  if (o.validateOnly) { log(`findings: valid (${doc.findings.length})`); return 0; }
  const results = pushFindings(doc, client(), { dryRun: o.dryRun, printBody: o.printBody, priorityOverride: o.priority, regressionsOnly: o.regressionsOnly, log, privateQueries: privateQueries(runDir), publicPaths: publicPaths(runDir) });
  return results.some((r) => r.action === 'error') ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = cli(process.argv.slice(2));
}
