#!/usr/bin/env node
// The weekly SEO run, Mondays 06:00 Europe/Paris (spec docs/superpowers/specs/2026-10-25-seo-agent-design.md §5-§7).
// Cross-platform, as scripts/check-run.mjs: GitHub Actions runs it (.github/workflows/seo-weekly.yml, ubuntu) and so does
// the /seo skill locally. Order (runWeekly):
//   0. lock <home>/seo/run.lock (a live pid = another run: exit 0); the SEO lease seo/lease.json on the store (busy → exit 0)
//   1. pull the store: the ledger (saved as <runDir>/ledger-previous.json)
//   2. audit (audit.mjs runAudit) with the previous run's baseline (ledger baselineFrom) → digest.md, results.json, baseline.json
//   3. Search Console: inspections of the audited URLs, the sitemaps → gsc.json, gsc-summary.md (counts only). --gsc off
//      or no credentials skips it; no credentials also files the owner action "Set up Search Console access" in
//      findings.json. With --areas indexing,onpage also Search Analytics page × query (QUERY_DAYS, 90 days) →
//      gsc-analytics-pq.json and, scope generativeAi by page (AI Overviews / AI Mode), gsc-analytics-genai.json (both
//      private: never the summary, the log, the store or the artifact)
//  3b. only with --areas indexing,onpage (phase 2, opt-in): the on-page checks (onpage.mjs) in the run dir, with
//      gsc-analytics-pq.json when step 3 wrote it → onpage.json, onpage-summary.md, queries-summary.md (private); with
//      gsc-analytics-genai.json the summary says per page only "AI features: shown | not shown" (never a figure)
//   4. ledger merge (audit + inspections) → ledger-summary.md
//   5. the seo agent: claude -p --model <--agent-model> (prompt on stdin, the process tree killed after
//      --agent-timeout-sec) judges the run, then does the weekly research (skill seo-research: RS ideas, every run, never
//      gated), and writes findings.json, REPORT.md, docs/seo/owner-actions.md and docs/seo/research.md; those two files,
//      when they changed and this is not --dry-run, are committed and pushed to dev (research.md only when researchGuard
//      finds no Search Analytics figure or run query in it). A failed / skipped agent → placeholder REPORT.md and the
//      run record says the judgement did not run; the run goes on. The agent's env holds no secret (SECRET_ENV). When
//      owner-actions.md changed and the findings ask something the owner was not told about (or that can't be judged),
//      one inbox item tells him to look at it (docs/team/BOARD.md, needs-you)
//   6. board tickets (board-push.mjs, only with a findings.json; a ticket holding Search Console query data is refused:
//      the board is public) → decisions mirrored into the ledger
//   7. IndexNow for the URLs whose audit result changed → ledger.urls[url].indexnow
//   8. the history entry; push the store (not when --site is another host than config.json's site: a preview's URLs
//      never reach the store's ledger, the run goes on store-read-only as under --dry-run)
//   9. the technical line (lib/run-line.mjs seoLine: log and step summary) and one run record on the board (division seo,
//      name seo-weekly; --dry-run / --record off: none); release the lease. A run skipped by the lease writes no record.
//   node scripts/seo/run.mjs [--dry-run] [--site <url>] [--gsc on|off] [--board live|dry] [--record on|off] [--agents on|off]
//        [--agent-model fable] [--agent-timeout-sec 1800] [--holder <id>] [--state-branch checks-state] [--no-state] [--home <dir>]
//        [--areas indexing|indexing,onpage]
// --areas: default indexing (phase 1 alone, exactly as before phase 2 existed); onpage runs only on top of indexing.
// --dry-run: everything is measured and written to the run dir, nothing leaves the machine (no lease or ledger push, no
// ticket, no ping, no commit, no inbox item, no run record). --no-state: the home's ledger alone (no git). Run dir
// <home>/seo/runs/<runId>/, log <home>/seo/logs/run-<ts>.log. Nothing secret and no Search Analytics number reaches the
// console, the log or the run record. CHECKS_STATE_TOKEN (Actions) authenticates the store, team-state (tickets, inbox,
// run record: through check-core/lib/team-state.mjs) and the owner-actions push (as an http extraheader through git's
// env) and is removed from the env before any child starts.
// Exit 0 = the run did its job (findings are not failures) or was skipped; 1 = an infra failure; 2 = bad arguments.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { DEFAULT_BRANCH } from '../check-core/lib/state-store.mjs';
import { newRunId, runAudit } from './audit.mjs';
import { cli as indexnowCli } from './indexnow.mjs';
import { cliClient, leakedQuery, privateQueries, publicPaths, pushFindings } from './board-push.mjs';
import { allFailures as onpageFailures, cli as onpageCli } from './onpage.mjs';
import { QUERY_DAYS, isGenAiRows } from './lib/onpage-checks.mjs';
import { loadConfig } from './lib/config.mjs';
import { allFailures, writeDigest } from './lib/digest.mjs';
import { DEFAULT_UA, fetcher as makeFetcher } from './lib/fetcher.mjs';
import { GSC_CHECK, OP_NO_CARD, RS_CHECK, findingsPath, fingerprintOf, readFindings, validateFindings } from './lib/findings.mjs';
import { credentialsFromEnv, tokenSource } from './lib/google-auth.mjs';
import { gscClient } from './lib/gsc-client.mjs';
import { applyAudit, applyDecisions, applyInspections, baselineFrom, summary } from './lib/ledger.mjs';
import { seoLine, seoRecord } from './lib/run-line.mjs';
import { needsYou, runRecord, useToken } from '../check-core/lib/team-state.mjs';
import { lease, pullLedger, pushLedger, readLocalLedger, readStoreState, seoStore, writeLocalLedger } from './lib/store.mjs';

const WIN = process.platform === 'win32';
const CI = process.env.GITHUB_ACTIONS === 'true';
const MODEL_RE = /^[\w.[\]-]+$/; // it reaches a shell command line on Windows
const HISTORY_MAX = 52;
const OWNER_ACTIONS_REL = 'docs/seo/owner-actions.md';
/** The research notes the agent keeps (skill seo-research): committed like owner-actions.md, never with private data. */
export const RESEARCH_REL = 'docs/seo/research.md';
/** The repo files a weekly run may commit to dev, in commit order. */
const SEO_DOC_RELS = [OWNER_ACTIONS_REL, RESEARCH_REL];
const repoFile = (rel) => path.join(ROOT, ...rel.split('/'));
const REJECTED = 'owner actions: push rejected, file left in the run artifact';
export const SECRET_ENV = ['GOOGLE_SEO_CLIENT_ID', 'GOOGLE_SEO_CLIENT_SECRET', 'GOOGLE_SEO_REFRESH_TOKEN', 'TEAM_STATE_TOKEN', 'CHECKS_STATE_TOKEN', 'PSI_API_KEY'];
export const SETUP_ACTION = { action: 'Set up Search Console access', clickPath: 'docs/seo/README.md → Owner setup' };
/** The areas --areas takes, in run order: phase 1 (indexing) and phase 2 (onpage, opt-in, only on top of indexing). */
export const AREAS = ['indexing', 'onpage'];

/** "indexing,onpage" (any order, spaces, duplicates) → ['indexing', 'onpage']; throws on an unknown area or onpage alone. */
function parseAreas(v) {
  const list = [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))];
  const unknown = list.filter((x) => !AREAS.includes(x));
  if (!list.length || unknown.length) throw new Error(`--areas: ${unknown.length ? `unknown area ${unknown.join(', ')}` : 'empty'} (want indexing or indexing,onpage)`);
  if (!list.includes('indexing')) throw new Error('--areas onpage needs indexing: phase 2 runs on top of phase 1 (--areas indexing,onpage)');
  return AREAS.filter((x) => list.includes(x));
}

export function parseArgs(argv) {
  const o = {
    dryRun: false, site: null, gsc: true, board: 'live', record: true, agents: true, agentModel: 'fable', agentTimeoutSec: 1800,
    holder: null, stateBranch: process.env.CHECKS_STATE_BRANCH || DEFAULT_BRANCH, state: true, home: null, areas: ['indexing'],
  };
  const onOff = (a, v) => { if (v !== 'on' && v !== 'off') throw new Error(`${a} on|off`); return v === 'on'; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`); return v; };
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--no-state') o.state = false;
    else if (a === '--site') o.site = val();
    else if (a === '--gsc') o.gsc = onOff(a, val());
    else if (a === '--board') { o.board = val(); if (!['live', 'dry'].includes(o.board)) throw new Error('--board live|dry'); }
    else if (a === '--record') o.record = onOff(a, val());
    else if (a === '--agents') o.agents = onOff(a, val());
    else if (a === '--agent-model') o.agentModel = val();
    else if (a === '--agent-timeout-sec') o.agentTimeoutSec = Number(val());
    else if (a === '--holder') o.holder = val();
    else if (a === '--state-branch') o.stateBranch = val();
    else if (a === '--home') o.home = path.resolve(val());
    else if (a === '--areas') o.areas = parseAreas(val());
    else throw new Error(`unknown argument ${a}`);
  }
  if (o.site !== null) {
    let u;
    try { u = new URL(o.site); } catch { throw new Error(`--site ${o.site} is not a URL`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`--site ${o.site} is not an http(s) URL`);
    o.site = o.site.replace(/\/+$/, '');
  }
  if (!MODEL_RE.test(o.agentModel)) throw new Error('--agent-model: a model name (letters, digits, . - _ [ ])');
  if (!Number.isFinite(o.agentTimeoutSec) || o.agentTimeoutSec < 60) throw new Error('--agent-timeout-sec must be ≥ 60');
  if (!/^[\w.\/-]+$/.test(o.stateBranch) || ['main', 'dev'].includes(o.stateBranch)) throw new Error('--state-branch: a branch name, never main or dev');
  o.holder ||= CI ? `cloud-${process.env.GITHUB_RUN_ID || 'run'}-${process.env.GITHUB_RUN_ATTEMPT || '1'}` : `${WIN ? 'windows' : 'local'}-${os.hostname()}-${process.pid}`;
  return o;
}

/** The agent's prompt; `onpage` (--areas indexing,onpage) adds the seo-onpage skill; seo-research (the weekly research) always comes last. */
export const agentPrompt = (runDir, site, { onpage = false } = {}) => (onpage
  ? `Load the seo skill, then the seo-indexing skill, then the seo-onpage skill, then the seo-research skill. Run dir: ${runDir}. Site: ${site}. Write ${runDir}/findings.json, ${OWNER_ACTIONS_REL} and ${RESEARCH_REL} per the skills. Return ≤ 10 lines.`
  : `Load the seo skill, then the seo-indexing skill, then the seo-research skill. Run dir: ${runDir}. Site: ${site}. Write ${runDir}/findings.json, ${OWNER_ACTIONS_REL} and ${RESEARCH_REL} per the skills. Return ≤ 10 lines.`);

/** RS findings the run proposes: research ideas decided `card` (a ticket) or `owner` (an owner action). */
export const ideasProposed = (findings) => (findings ?? []).filter((f) => f.check === RS_CHECK && ['card', 'owner'].includes(f.decision)).length;

/** A Search Analytics figure ("12 impressions", "1 click", "1,204 clicks", "CTR 2.1 %", "position: 8"): never in the public research notes. */
const FIGURE_RE = /\b[0-9][0-9,.]*\s*(impressions?|clicks?)\b|\b(ctr|position)\b\W{0,3}[0-9]/i;
/**
 * Why `file` (docs/seo/research.md) must not be committed, or null: it holds a Search Analytics figure or one of the
 * run's private Search Console queries (board-push.mjs privateQueries/leakedQuery, the board's own guard). The reason
 * never repeats the matched text. A missing file → null.
 */
export function researchGuard(file, runDir) {
  if (!file || !existsSync(file)) return null;
  const t = readFileSync(file, 'utf8');
  if (FIGURE_RE.test(t)) return 'it holds a Search Analytics figure';
  if (leakedQuery(t, privateQueries(runDir), { publicPaths: publicPaths(runDir) })) return 'it holds a Search Console query of this run';
  return null;
}

/**
 * What a run asks of the owner, as keys comparable between runs, from its valid findings.json (null: missing or invalid):
 * `request <url>` per page of a "Request indexing" finding, else the finding's fingerprint and action.
 */
export function ownerAsks(doc) {
  if (!doc || validateFindings(doc).length) return null;
  const keys = doc.findings.filter((f) => f.decision === 'owner').flatMap((f) => {
    const action = f.owner.action.replace(/\s+/g, ' ').trim().toLowerCase();
    return isRequest(action) ? f.urls.map((u) => `request ${u}`) : [`${f.fingerprint} ${action}`];
  });
  return [...new Set(keys)];
}
const isRequest = (key) => /^request (indexing\b|https?:)/.test(key);

/**
 * Must the owner be told of this to-do list? `asks`: ownerAsks(); `told`: what earlier runs told him (null: unknown);
 * `text`: owner-actions.md (null: missing). Only a certain "nothing new" is a no: it is a yes when the findings or the
 * file can't be read, when an ask was never told, and when the file holds more items than the findings explain (one
 * item for all the pages; "Optional (once)" is no to-do).
 */
export function mustTell(asks, told, text) {
  if (!asks || text === null || text === undefined) return true;
  if (asks.some((a) => !told?.includes(a))) return true;
  const body = text.replace(/^## Optional\b.*?(?=^## |(?![^]))/gms, '');
  const items = body.split('\n').filter((l) => /^\s*[-*+]\s+\[ \]/.test(l) || l.includes('**OA-')).length;
  return items > asks.filter((a) => !isRequest(a)).length + (asks.some(isRequest) ? 1 : 0);
}

/** What the last run that knew it had told the owner (`ownerTold` of the ledger's history), or null. */
export const lastTold = (ledger) => (ledger?.history ?? []).findLast((h) => Array.isArray(h.ownerTold))?.ownerTold ?? null;

/** needsYou()'s result → was the inbox item written? notify.mjs exits 0 on a failed write too: only its `{ id }` line proves one. */
export const itemWritten = (r) => Boolean(r?.ok && /"id":\s*"/.test(r.out ?? ''));

/** ownerActionsChanged()'s answer → the changed repo paths (true: owner-actions.md alone, as before research.md). */
const changedRels = (v) => (v === true ? [OWNER_ACTIONS_REL] : Array.isArray(v) ? SEO_DOC_RELS.filter((r) => v.includes(r)) : []);

/** The agent's env: `env` without any secret (SECRET_ENV and every GOOGLE_SEO_*), plus claude -p's background-task ceiling. */
export function agentEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    const K = k.toUpperCase();
    if (!SECRET_ENV.includes(K) && !K.startsWith('GOOGLE_SEO_')) out[k] = v;
  }
  out.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS = '1800000'; // claude -p's 600 s background-task ceiling (as check-run.mjs)
  return out;
}

/** findings doc (or null) + the "Set up Search Console access" owner finding on the home page, once. → the doc */
export function withSetupAction(doc, { runId, site }) {
  const d = doc ?? { runId, findings: [] };
  if (d.findings.some((f) => f.decision === 'owner' && f.owner?.action === SETUP_ACTION.action)) return d;
  const n = 1 + Math.max(0, ...d.findings.map((f) => Number(/-(\d{3})$/.exec(String(f.id ?? ''))?.[1] ?? 0)));
  const f = {
    id: `SEO-${d.runId}-${String(n).padStart(3, '0')}`, check: GSC_CHECK, severity: 'major', urls: [`${site}/`],
    current: 'the weekly run has no Search Console access (no Google credentials): coverage and indexing are not measured',
    expected: 'the run reads URL Inspection and Search Analytics of the property every week',
    decision: 'owner', owner: { ...SETUP_ACTION },
  };
  f.fingerprint = fingerprintOf(f);
  d.findings.push(f);
  return d;
}

/** The ledger's current indexable URLs (audited, not expected-noindex, inspected) → { indexed: verdict PASS, notIndexed }. */
export function coverageCounts(ledger) {
  let indexed = 0, notIndexed = 0;
  for (const e of Object.values(ledger.urls)) {
    if (!e.audit || e.expectNoindex || !e.gsc?.verdict) continue;
    if (e.gsc.verdict === 'PASS') indexed += 1; else notIndexed += 1;
  }
  return { indexed, notIndexed };
}

const countBy = (items) => [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort(([a], [b]) => String(a).localeCompare(String(b)))
  .map(([k, n]) => `${k} ${n}`).join(' · ') || 'none';

/**
 * gsc-summary.md: counts by verdict and coverageState, the errors, the data age; never a Search Analytics value.
 * `pageQuery`: null (not pulled: no line), or { error } of the page × query pull. `genAi`: the same for the
 * generativeAi pull; its line says pulled or failed, never a row count or a figure.
 */
export function gscSummary(inspections, { sitemaps = [], pageQuery = null, genAi = null } = {}) {
  const all = Object.values(inspections);
  const ok = all.filter((i) => !i.error);
  const newest = ok.map((i) => i.inspectedAt).filter(Boolean).sort().at(-1) ?? null;
  return [
    '# Search Console summary',
    `- inspected: ${all.length} url(s) · ${ok.length} ok · errors: ${countBy(all.filter((i) => i.error).map((i) => i.error))}`,
    `- verdict: ${countBy(ok.map((i) => i.verdict ?? 'none'))}`,
    `- coverage: ${countBy(ok.map((i) => i.coverageState ?? 'none'))}`,
    `- data as of: ${newest ?? 'never'}`,
    `- sitemaps: ${sitemaps.length} listed · errors ${sitemaps.reduce((n, s) => n + s.errors, 0)} · warnings ${sitemaps.reduce((n, s) => n + s.warnings, 0)} · pending ${sitemaps.filter((s) => s.isPending).length}`,
    ...(pageQuery ? [`- page × query: ${pageQuery.error ? `failed (${pageQuery.error})` : `${QUERY_DAYS} days in gsc-analytics-pq.json (private: never uploaded)`}`] : []),
    ...(genAi ? [`- generative AI: ${genAi.error ? `failed (${genAi.error})` : 'pulled (private: never uploaded)'}`] : []),
    '',
  ].join('\n');
}

const firstLine = (e) => String(e?.message ?? e).split('\n')[0];
const writeJson = (file, v) => writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`);
const demote = (md) => md.replace(/^(#+) /gm, '#$1 ');

function placeholderReport({ runId, site, why, runDir }) {
  const part = (title, file) => (existsSync(path.join(runDir, file)) ? [`## ${title} (${file})`, '', demote(readFileSync(path.join(runDir, file), 'utf8').trim()), ''] : []);
  return [
    `# SEO run ${runId}`, '', `Site: ${site}`, '', '## Summary', '',
    `judgement needed: ${why}. The measurements are below and in the run dir; decide with the seo skill (/seo).`, '',
    ...part('Audit', 'digest.md'), ...part('Ledger', 'ledger-summary.md'), ...part('Search Console', 'gsc-summary.md'),
    ...part('On-page', 'onpage-summary.md'), // never queries-summary.md: it is private
  ].join('\n');
}

/**
 * One weekly run (the order in the header). `o`: parseArgs() plus `home`. `deps` (all injectable): { now, log, toLog?,
 * env, config, credentials, ledgerStore: { acquire, pull, push, release }, audit, gsc, onpage, runAgent, ownerActionsFile,
 * researchFile?, ownerActionsChanged (→ the changed repo docs, or true for owner-actions.md alone), resetResearch?,
 * commitOwnerActions({ runId, rels }), boardPush, ownerItem (→ { ok }: was the inbox item written),
 * indexnow, record }.
 * → { code, skipped, state, line } (code: 1 when any step could not do its job, else 0).
 */
export async function runWeekly(o, deps) {
  const d = deps;
  const { config, log } = d;
  const toLog = d.toLog ?? log;
  const site = (o.site ?? config.site).replace(/\/+$/, '');
  const dry = o.dryRun;
  const onpage = Boolean(o.areas?.includes('onpage'));
  const started = d.now();
  const runsRoot = path.join(o.home, 'seo', 'runs');
  const runId = newRunId({ now: new Date(started), root: runsRoot });
  const runDir = path.join(runsRoot, runId);
  const ledgerFile = path.join(runDir, 'ledger.json');
  const previousFile = path.join(runDir, 'ledger-previous.json');
  const reportFile = path.join(runDir, 'REPORT.md');
  const s = {
    runId, site, urls: 0, indexed: 0, notIndexed: 0, auditFails: 0, cards: { new: 0, seen: 0 }, ownerActions: 0, ideas: 0,
    durationMs: 0, judgementNeeded: false, failures: [], filed: [],
  };
  const fail = (step, e) => { const m = `${step}: ${firstLine(e)}`; log(m); s.failures.push(m); };
  const soft = async (step, fn) => { try { return await fn(); } catch (e) { fail(step, e); return null; } };

  // 0. The lease: one SEO run at a time across the PC and the cloud.
  let leaseHeld = false;
  let ledger = null;
  let told = null; // the owner's asks he was told about (ownerAsks keys), kept in this run's history entry
  let at = 'state store';
  let line = null;
  // The finally is the one guarantee that a held lease goes, whatever throws; the inner catch lets 8-9 run after 0-7 failed.
  try {
    try {
      if ((await d.ledgerStore.acquire()) === 'busy') {
        log('seo-run: skipped, another run holds the SEO lease (seo/lease.json)');
        return { code: 0, skipped: true, state: s, line: null };
      }
      leaseHeld = true;
      mkdirSync(runDir, { recursive: true });
      log(`seo-run: run ${runId} · site ${site} · ${runDir}${dry ? ' · DRY RUN' : ''}`);

      // 1. Pull the store.
      at = 'store pull';
      const previous = await d.ledgerStore.pull();
      writeJson(previousFile, previous);
      ledger = previous;
      told = lastTold(previous);

      // 2. Audit against the previous run's baseline.
      at = 'audit';
      const base = baselineFrom(previous);
      const result = await d.audit({ site, runId, runDir, baseline: Object.keys(base).length ? base : null });
      s.urls = result.counts.urls;
      s.auditFails = new Set(allFailures(result).map((f) => f.id)).size;
      log(`audit: ${s.urls} urls · ${s.auditFails} failing checks${result.regressions ? ` · ${result.regressions.length} regression(s)` : ' · no baseline'}`);

      // 3. Search Console.
      at = 'gsc';
      let creds = null;
      try { creds = d.credentials(); } catch (e) { log(`gsc: ${firstLine(e)}`); }
      let inspections = null;
      if (!creds) log('gsc: skipped (no Google credentials): owner action "Set up Search Console access" filed');
      else if (!o.gsc) log('gsc: skipped (--gsc off)');
      else if (new URL(site).host !== new URL(config.site).host) log(`gsc: skipped (${site} is not the property's site ${config.site})`);
      else {
        const r = await soft('gsc', () => d.gsc({ creds, urls: Object.keys(result.urls).sort(), runDir, ...(onpage && { pageQuery: true }) }));
        if (r?.error) fail('gsc', r.error);
        inspections = r?.inspections ?? null;
        if (inspections) log(`gsc: ${Object.keys(inspections).length} url(s) inspected`);
        if (r?.genAi) log(`gsc: generative AI: ${r.genAi.error ? `failed (${r.genAi.error})` : 'pulled'}`); // a log line only: the pull never fails the run
      }

      // 3b. On-page (--areas indexing,onpage only), with the page × query export when step 3 pulled it.
      if (onpage) {
        at = 'onpage';
        const pq = path.join(runDir, 'gsc-analytics-pq.json');
        const genAi = path.join(runDir, 'gsc-analytics-genai.json');
        const op = await soft('onpage', () => d.onpage({ site, runId, runDir, analyticsFile: existsSync(pq) ? pq : null, ...(existsSync(genAi) && { genAiFile: genAi }) }));
        if (op) {
          // Only the OP ids that can become a card: OP-07 (URL) and OP-11 (measurement) never do.
          s.onpageFails = new Set(onpageFailures(op).map((f) => f.id).filter((id) => !OP_NO_CARD[id])).size;
          log(`onpage: ${op.counts.urls} urls · ${s.onpageFails} failing checks`);
        }
      }

      // 4. Ledger merge.
      at = 'ledger';
      ledger = applyAudit(previous, result, { expectNoindex: config.expectedNoindex ?? [], now: started });
      if (inspections) ledger = applyInspections(ledger, inspections);
      writeFileSync(path.join(runDir, 'ledger-summary.md'), summary(ledger, { now: started }));

      // 5. The agent, then its owner-actions file.
      at = 'agent';
      let why = await agentStep();
      if (!why && !existsSync(findingsPath(runDir))) why = 'the agent wrote no findings.json';
      if (!why && !existsSync(reportFile)) why = 'the agent wrote no REPORT.md';
      if (why) { s.judgementNeeded = true; log(`judgement needed: ${why}`); }
      else if (!/^## Research\b/m.test(readFileSync(reportFile, 'utf8'))) log('research: REPORT.md has no "## Research" section');
      if (!existsSync(reportFile)) writeFileSync(reportFile, placeholderReport({ runId, site, why, runDir }));
      const list = await ownerActionsStep();

      // The findings: the setup action when there are no credentials; their decisions into the ledger.
      let doc = null, readable = true;
      try { doc = readFindings(runDir); } catch { readable = false; fail('findings', 'findings.json is not JSON'); }
      if (!creds && readable) { doc = withSetupAction(doc, { runId, site }); writeJson(findingsPath(runDir), doc); }
      if (doc && !validateFindings(doc).length) {
        // An RS idea is no verdict on its URLs: the per-URL ledger decisions come from the audit and Search Console only.
        ledger = applyDecisions(ledger, doc.findings.filter((f) => f.check !== RS_CHECK), runId);
        s.ownerActions = doc.findings.filter((f) => f.decision === 'owner').length;
        // counted from findings.json whatever the agent's exit, as ownerActions: the same findings become the tickets
        s.ideas = ideasProposed(doc.findings);
      }

      if (list) await tellOwner(ownerAsks(doc), list.pushed);

      // 6. Board tickets.
      at = 'board';
      if (existsSync(findingsPath(runDir))) {
        const r = await soft('board', () => d.boardPush({ runId, runDir, dryRun: dry || o.board === 'dry' }));
        if (r?.errors?.length) fail('board', `findings.json invalid (${r.errors.length} error(s))`);
        const results = r?.results ?? [];
        const filed = results.filter((x) => x.action === 'card' || x.action === 'regression');
        s.cards.new = filed.length;
        s.filed = filed.map((x) => ({ title: x.title || x.id, result: 'filed', ref: x.cardId }));
        s.cards.seen = results.filter((x) => x.action === 'skip' && !String(x.why ?? '').startsWith('decision')).length;
        const errors = results.filter((x) => x.action === 'error').length;
        if (errors) fail('board', `${errors} ticket error(s)`);
      } else log('board: skipped (no findings.json)');

      // 7. IndexNow.
      at = 'indexnow';
      writeJson(ledgerFile, ledger);
      const ping = await soft('indexnow', () => d.indexnow({ runId, runDir, ledgerFile, previousFile, dryRun: dry }));
      if (ping?.code) fail('indexnow', `exit ${ping.code}`);
      const rec = ping?.record;
      if (rec && rec.status !== null && rec.status !== undefined && !rec.dryRun) {
        for (const u of rec.urls ?? []) if (ledger.urls[u]) ledger.urls[u].indexnow = { lastPingAt: rec.at, status: rec.status };
        ledger.dataAsOf.indexnow = rec.at;
      }
    } catch (e) {
      fail(at, e);
    }

    // 8. The history entry, then the store.
    at = 'history';
    if (ledger) {
      ledger = structuredClone(ledger);
      Object.assign(s, coverageCounts(ledger));
      const entry = { runId, at: new Date(started).toISOString(), status: s.failures.length ? 'failed' : 'ok', indexed: s.indexed, notIndexed: s.notIndexed, failedChecks: s.auditFails, cards: s.cards.new, ...(told && { ownerTold: told }) };
      ledger.history = [...(ledger.history ?? []), entry].slice(-HISTORY_MAX);
      if (existsSync(runDir)) writeJson(ledgerFile, ledger);
      // Another host than the configured site (a preview, a local build): its URLs never reach the store's ledger.
      const [host, configured] = [new URL(site).host, new URL(config.site).host];
      if (!dry && host !== configured) log(`ledger: not recorded (site ${host} is not the configured ${configured})`);
      else if (!dry) {
        const r = await soft('store push', () => d.ledgerStore.push(ledger, `seo: run ${runId}`));
        if (r) toLog(`store: ${r.pushed ? `pushed ${String(r.sha ?? '').slice(0, 7)}` : 'up to date'}`);
      }
    }

    // 9. The technical line and the run record (the lease goes in the finally).
    at = 'record';
    s.durationMs = d.now() - started;
    line = seoLine(s);
    log(line);
    const rec = seoRecord(s);
    if (dry || !o.record) log(`dry: run record ${rec.status}: ${rec.summary}`);
    else await d.record({ ...rec, record: { startedAt: new Date(started).toISOString(), counts: rec.counts, items: s.filed } });
  } catch (e) {
    fail(at, e);
  } finally {
    if (leaseHeld) {
      try { await d.ledgerStore.release(); } catch (e) { toLog(`lease not released (it expires on its own): ${firstLine(e)}`); }
    }
  }
  return { code: s.failures.length ? 1 : 0, skipped: false, state: s, line };

  /**
   * The agent → null when it ran and exited 0, else why it did not judge. Never throws.
   * The weekly research runs on every run: any "nothing to judge" gate must leave this call alone (ticket: SEO weekly
   * gate); a clean run (no audit failure, no Search Console verdict to judge) still calls the agent, for seo-research.
   */
  async function agentStep() {
    if (!o.agents) return 'the agent did not run (--agents off)';
    try {
      const r = await d.runAgent({ prompt: agentPrompt(runDir, site, { onpage }), model: o.agentModel, timeoutSec: o.agentTimeoutSec, env: agentEnv(d.env), runDir });
      if (r?.status === 'done' && r.code === 0) return null;
      if (r?.status === 'timeout') return `agent timed out after ${o.agentTimeoutSec} s`;
      if (r?.status === 'missing') return 'claude is not available';
      return `agent exit ${r?.code}`;
    } catch (e) {
      return `agent failed (${firstLine(e)})`;
    }
  }

  /**
   * docs/seo/owner-actions.md and docs/seo/research.md → the run dir; the changed ones committed and pushed to dev in one
   * commit (never on --dry-run). research.md is left out, and reset to HEAD's, when researchGuard finds private data in it.
   */
  async function ownerActionsStep() {
    if (existsSync(d.ownerActionsFile)) copyFileSync(d.ownerActionsFile, path.join(runDir, 'owner-actions.md'));
    if (d.researchFile && existsSync(d.researchFile)) copyFileSync(d.researchFile, path.join(runDir, 'research.md'));
    if (dry) return null;
    let changed = [];
    try { changed = changedRels(await d.ownerActionsChanged()); } catch (e) { log(`owner actions: ${firstLine(e)}`); }
    if (changed.includes(RESEARCH_REL)) {
      let why = null;
      try { why = researchGuard(d.researchFile, runDir); } catch (e) { why = `the check failed (${firstLine(e)})`; }
      if (why) {
        changed = changed.filter((r) => r !== RESEARCH_REL);
        try { await d.resetResearch?.(); } catch (e) { toLog(`  research notes: reset failed: ${firstLine(e)}`); }
        log(`research notes: not committed (${why})`);
      }
    }
    if (!changed.length) return null;
    const owner = changed.includes(OWNER_ACTIONS_REL);
    const what = owner ? (changed.length > 1 ? 'owner actions and research notes' : 'owner actions') : 'research notes';
    const rejected = owner ? REJECTED.replace('owner actions', what) : `${what}: push rejected, not committed (copy in the run dir)`;
    let pushed = false;
    try {
      const r = await d.commitOwnerActions({ runId, rels: changed });
      pushed = r?.status === 'pushed';
      if (pushed) log(`${what}: committed and pushed to dev`);
      else if (r?.status === 'skipped') log(`${what}: ${r.why}, ${owner ? 'file left in the run artifact' : 'copy in the run dir'}`);
      else log(rejected);
    } catch (e) {
      log(rejected);
      toLog(`  ${firstLine(e)}`);
    }
    return owner ? { pushed } : null; // research notes alone are no to-do
  }

  /**
   * The one thing the owner must look at: what is new in his to-do list (on dev, or in this run's artifact), as one inbox
   * item. What he was told is recorded only once the item is written, so a failed write or --board dry asks again.
   */
  async function tellOwner(asks, pushed) {
    if (!mustTell(asks, told, existsSync(d.ownerActionsFile) ? readFileSync(d.ownerActionsFile, 'utf8') : null)) {
      told = asks;
      log('owner actions: nothing new on the list, no inbox item');
      return;
    }
    if (o.board !== 'live') return;
    let why = 'see the log';
    try {
      if ((await d.ownerItem({ runId, pushed }))?.ok) { told = asks ?? told; return; }
    } catch (e) { why = firstLine(e); }
    log(`owner actions: inbox item not written (${why}), the next run asks again`);
  }
}

// ---- The real deps -------------------------------------------------------------------------------------------------

/** The ledger store: the checks' store (the lease + pull/push), read-only under --dry-run, the home alone under --no-state. */
export function ledgerStoreFor(o, { git, home }) {
  if (!git) return { acquire: () => 'free', pull: () => readLocalLedger(home), push: (ledger) => writeLocalLedger(home, ledger), release: () => {} };
  if (o.dryRun) {
    return {
      acquire: () => { const l = readStoreState(git).lease; return l && Date.parse(l.until) > Date.now() && l.holder !== o.holder ? 'busy' : 'free'; },
      pull: () => readStoreState(git).ledger,
      push: () => {},
      release: () => {},
    };
  }
  return {
    acquire: () => lease(git, { holder: o.holder, action: 'acquire' }).status,
    pull: () => pullLedger(git, home),
    push: (ledger, message) => pushLedger(git, home, ledger, message),
    release: () => lease(git, { holder: o.holder, action: 'release' }),
  };
}

async function auditStep({ site, runId, runDir, baseline, config }) {
  const fetcher = makeFetcher({ ua: DEFAULT_UA, concurrency: 4, timeoutMs: 15000, redirect: 'manual' });
  const result = await runAudit({ site, config, fetcher, baseline, runId });
  writeDigest(result, runDir);
  return result;
}

/**
 * Search Console → gsc.json (inspections by URL), gsc-summary.md; with `pageQuery` (--areas indexing,onpage) also
 * gsc-analytics-pq.json, Search Analytics page × query over QUERY_DAYS for the on-page step (private), then
 * gsc-analytics-genai.json: the same window with scope generativeAi by page only (no position, no query there;
 * private too: the on-page summary only says shown / not shown). Each pull fails on its own; only the page × query failure is `error`, the generativeAi one is `genAi.error`. → { inspections, error, genAi? }
 */
export async function searchConsoleStep({ creds, urls, runDir, config, client, pageQuery = false }) {
  const c = client ?? gscClient({ token: tokenSource(creds), property: config.property, budget: config.inspectBudget });
  const sitemaps = await c.sitemaps();
  const inspections = {};
  for (const u of urls) inspections[u] = await c.inspect(u); // one at a time: well under the 600/min quota
  let pqError = null;
  let genAiError = null;
  if (pageQuery) {
    try { writeJson(path.join(runDir, 'gsc-analytics-pq.json'), await c.analytics({ days: QUERY_DAYS, dimensions: ['page', 'query'] })); } catch (e) { pqError = firstLine(e); }
    try {
      const rows = await c.analytics({ days: QUERY_DAYS, dimensions: ['page'], scope: 'generativeAi' });
      // A response of another shape is no file (and a fixed message that quotes nothing of it).
      if (isGenAiRows(rows)) writeJson(path.join(runDir, 'gsc-analytics-genai.json'), rows);
      else genAiError = 'unexpected response shape';
    } catch (e) { genAiError = firstLine(e); }
  }
  writeJson(path.join(runDir, 'gsc.json'), inspections);
  writeFileSync(path.join(runDir, 'gsc-summary.md'), gscSummary(inspections, { sitemaps, pageQuery: pageQuery ? { error: pqError } : null, genAi: pageQuery ? { error: genAiError } : null }));
  // The generativeAi pull is a nice-to-have: its failure is `genAi.error` (logged, never the run's failure), not `error`.
  return { inspections, error: pqError ? `page × query analytics: ${pqError}` : null, ...(pageQuery && { genAi: { error: genAiError } }) };
}

/**
 * The on-page step: onpage.mjs's CLI in-process (as the IndexNow step), into the weekly run dir (its name is
 * the run id), with `--analytics <analyticsFile>` (and `--genai <genAiFile>`) when the gsc step wrote one and `--psi` when env PSI_API_KEY is set.
 * Its lines go to the log file only (counts, ids, paths: never a query or a value); exit 2 (infra) throws, and so does
 * an onpage.json whose run id is not the weekly `runId` (onpage.mjs takes it from the run dir's name).
 * `fetcher` and `fetch` are injectable (tests). → the run dir's onpage.json (an OnpageResult without `queries`)
 */
export async function onpageStep({ site, runId, runDir, analyticsFile = null, genAiFile = null, env = process.env, toLog, fetcher = null, fetch: fetchImpl = globalThis.fetch }) {
  const argv = ['--site', site, '--run-dir', runDir, ...(analyticsFile ? ['--analytics', analyticsFile] : []), ...(genAiFile ? ['--genai', genAiFile] : []), ...(env.PSI_API_KEY?.trim() ? ['--psi'] : [])];
  let why = null;
  const code = await onpageCli(argv, { log: toLog, err: (m) => { why = m; toLog(m); }, env, fetcher, fetch: fetchImpl });
  if (code === 2) throw new Error(String(why ?? 'onpage.mjs exit 2').replace(/^seo-onpage: (infra: )?/, ''));
  const result = JSON.parse(readFileSync(path.join(runDir, 'onpage.json'), 'utf8'));
  if (runId && result.runId !== runId) throw new Error(`onpage.json has run id ${result.runId}, want the weekly run's ${runId}`);
  return result;
}

/** claude -p as check-run.mjs runs it: prompt on stdin, the process tree killed after timeoutSec. → { status, code? } */
function runClaude({ prompt, model, timeoutSec, env, claude, log, toLog }) {
  return new Promise((resolveP) => {
    if (!claude) { resolveP({ status: 'missing' }); return; }
    log(`> claude --model ${model} -p (seo judgement), watchdog ${timeoutSec} s`);
    const args = ['--dangerously-skip-permissions', '--model', model, '-p'];
    const child = WIN
      ? spawn(`claude ${args.join(' ')}`, { cwd: ROOT, env, shell: true, windowsHide: true })
      : spawn('claude', args, { cwd: ROOT, env, detached: true });
    child.stdout.on('data', (b) => toLog(String(b)));
    child.stderr.on('data', (b) => toLog(String(b)));
    child.stdin.end(prompt);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        else process.kill(-child.pid, 'SIGKILL');
      } catch { /* already gone */ }
    }, timeoutSec * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) { log(`  agent timed out (process tree killed after ${timeoutSec} s)`); resolveP({ status: 'timeout' }); }
      else { log(`  claude exit ${code}`); resolveP({ status: 'done', code }); }
    });
    child.on('error', (e) => { clearTimeout(timer); log(`  claude failed to start: ${e.message}`); resolveP({ status: 'missing' }); });
  });
}

/** git in the tooling checkout; the token (CI) as an http extraheader through git's env, as state-store.mjs storeGit. */
function toolingGit(token) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (token) {
    Object.assign(env, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    });
  }
  if (CI) Object.assign(env, { GIT_AUTHOR_NAME: 'nba-checks', GIT_AUTHOR_EMAIL: 'nba-checks@users.noreply.github.com', GIT_COMMITTER_NAME: 'nba-checks', GIT_COMMITTER_EMAIL: 'nba-checks@users.noreply.github.com' });
  return (args) => spawnSync('git', args, { cwd: ROOT, env, encoding: 'utf8', windowsHide: true });
}

/**
 * Commits the run's repo docs (`rels`: default docs/seo/owner-actions.md and docs/seo/research.md; a bare `file`, as
 * before research.md, means owner-actions.md alone at that path) in one commit and pushes HEAD to dev (plain push,
 * never force). Message `seo: owner actions <runId>`, `seo: research <runId>` or `seo: owner actions and research
 * <runId>`. When dev moved during the run (the team pipeline ships to it unattended), HEAD is fast-forwarded to
 * origin/dev first: each file's new content is kept in memory, the file reset to HEAD's, `git merge --ff-only
 * FETCH_HEAD`, the contents written back (no stash in this repo's worktrees). Only from a checkout whose HEAD is then
 * origin/dev (the workflow's fresh dev checkout): pushing another branch's HEAD to dev would ship its commits. `git`,
 * `file` and `paths` ({ rel: absolute path }) are injectable (tests).
 */
export function commitOwnerActions({ runId, token, toLog, git = toolingGit(token), file = null, rels = file ? [OWNER_ACTIONS_REL] : SEO_DOC_RELS, paths = {} }) {
  const abs = (rel) => paths[rel] ?? (rel === OWNER_ACTIONS_REL && file ? file : repoFile(rel));
  const fetched = git(['fetch', '--quiet', 'origin', 'dev']);
  if (fetched.status !== 0) return { status: 'skipped', why: 'git fetch origin dev failed' };
  const rev = (ref) => String(git(['rev-parse', ref]).stdout || '').trim();
  const head = rev('HEAD');
  if (!head) return { status: 'skipped', why: 'the tooling checkout is not at origin/dev, not committed' };
  if (head !== rev('FETCH_HEAD')) {
    const kept = rels.map((rel) => [rel, existsSync(abs(rel)) ? readFileSync(abs(rel)) : null]);
    for (const [rel] of kept) {
      rmSync(abs(rel), { force: true });
      git(['checkout', '--quiet', 'HEAD', '--', rel]); // one path per call: fails harmlessly when HEAD has no such file
    }
    const ff = git(['merge', '--ff-only', '--quiet', 'FETCH_HEAD']);
    for (const [rel, content] of kept) { if (content === null) rmSync(abs(rel), { force: true }); else writeFileSync(abs(rel), content); }
    if (ff.status !== 0) {
      toLog(`${ff.stdout || ''}${ff.stderr || ''}`.trim());
      return { status: 'skipped', why: 'the fast-forward to origin/dev failed, not committed' };
    }
  }
  if (git(['merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD']).status !== 0) {
    return { status: 'skipped', why: 'the tooling checkout is not at origin/dev, not committed' };
  }
  const owner = rels.includes(OWNER_ACTIONS_REL);
  const research = rels.includes(RESEARCH_REL);
  const message = `seo: ${owner && research ? 'owner actions and research' : research ? 'research' : 'owner actions'} ${runId}`;
  for (const args of [['add', '--', ...rels], ['commit', '--quiet', '-m', message, '--', ...rels]]) {
    const r = git(args);
    if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr || r.stdout).trim().split('\n').pop()}`);
  }
  const p = git(['push', '--porcelain', 'origin', 'HEAD:dev']);
  toLog(`${p.stdout || ''}${p.stderr || ''}`.trim());
  return { status: p.status === 0 ? 'pushed' : 'rejected' };
}

/**
 * findings.json → board-push's pushFindings (validated first, as the CLI), with the run's private Search Console
 * queries so a ticket that holds one is refused (the board is public). → { results } | { errors }
 */
function boardStep({ runDir, dryRun, log }) {
  let doc;
  try { doc = readFindings(runDir); } catch { return { errors: ['findings.json is not JSON'] }; }
  const errors = validateFindings(doc);
  if (errors.length) { for (const e of errors) log(`board-push: invalid findings.json: ${e}`); return { errors }; }
  return { results: pushFindings(doc, cliClient(), { dryRun, log, privateQueries: privateQueries(runDir), publicPaths: publicPaths(runDir) }) };
}

const REPO = process.env.GITHUB_REPOSITORY || 'stefanroman22/nba-trivia-minigames';
/** The inbox item for a changed docs/seo/owner-actions.md (no Search Console data: the file itself never holds any). */
export const ownerActionsItem = ({ runId, pushed }) => ({
  kind: 'question', division: 'seo', ticket: null,
  title: 'SEO: your to-do list changed',
  why: `The weekly SEO run ${runId} changed docs/seo/owner-actions.md: steps only you can take (accounts, settings, submissions). ${pushed ? 'Read it on dev' : 'Its push to dev failed, so read it in the run\'s artifact'} and answer here once done or declined.`,
  look: pushed ? `https://github.com/${REPO}/blob/dev/${OWNER_ACTIONS_REL}` : null,
});

async function indexnowStep({ runId, runDir, ledgerFile, previousFile, dryRun, home, log }) {
  const code = await indexnowCli(['--run', runId, '--run-dir', runDir, '--ledger', ledgerFile, '--previous', previousFile, '--home', home, ...(dryRun ? ['--dry-run'] : [])], { log, err: log });
  const file = path.join(runDir, 'indexnow.json');
  return { code, record: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null };
}

export function defaultDeps(o, { home, log, toLog, token }) {
  const config = loadConfig();
  const claude = o.agents && spawnSync('claude', ['--version'], { shell: WIN, stdio: 'ignore', windowsHide: true }).status === 0;
  const git = o.state ? seoStore({ token, branch: o.stateBranch }) : null;
  return {
    now: Date.now, log, toLog, env: process.env, config,
    credentials: () => credentialsFromEnv(),
    ledgerStore: ledgerStoreFor(o, { git, home }),
    audit: (a) => auditStep({ ...a, config }),
    gsc: (a) => searchConsoleStep({ ...a, config }),
    onpage: (a) => onpageStep({ ...a, env: process.env, toLog }),
    runAgent: (a) => runClaude({ ...a, claude, log, toLog }),
    ownerActionsFile: repoFile(OWNER_ACTIONS_REL),
    researchFile: repoFile(RESEARCH_REL),
    // → the changed repo docs (owner-actions.md, research.md), from `git status --porcelain`
    ownerActionsChanged: () => SEO_DOC_RELS.filter((rel) => String(spawnSync('git', ['status', '--porcelain', '--', rel], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).stdout || '').trim() !== ''),
    // research.md back to HEAD's (or gone, when HEAD has none) after researchGuard refused it
    resetResearch: () => {
      if (spawnSync('git', ['checkout', '--quiet', 'HEAD', '--', RESEARCH_REL], { cwd: ROOT, windowsHide: true }).status !== 0) rmSync(repoFile(RESEARCH_REL), { force: true });
    },
    commitOwnerActions: ({ runId, rels }) => commitOwnerActions({ runId, token, toLog, rels }),
    boardPush: (a) => boardStep({ ...a, log }),
    ownerItem: (a) => ({ ok: itemWritten(needsYou(ownerActionsItem(a), { log: toLog })) }),
    indexnow: (a) => indexnowStep({ ...a, home, log }),
    record: ({ status, summary, record }) => runRecord({ division: 'seo', name: 'seo-weekly', status, summary, record, log }),
  };
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
const clock = () => { const t = new Date(); return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`; };
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; } };

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.log(`seo-run: ${e.message}`); return 2; }
  if (o.home) process.env.UI_CHECK_HOME = o.home; // every module's uicHome() agrees with --home
  o.home ??= uicHome();
  const seoHome = path.join(o.home, 'seo');
  const logFile = path.join(seoHome, 'logs', `run-${stamp(new Date())}.log`);
  const lock = path.join(seoHome, 'run.lock');
  mkdirSync(path.dirname(logFile), { recursive: true });
  const toLog = (m) => appendFileSync(logFile, m.endsWith('\n') ? m : `${m}\n`);
  const log = (m) => { console.log(m); toLog(`${clock()} ${m}`); };
  if (existsSync(lock)) {
    const old = readFileSync(lock, 'utf8').trim();
    if (old && alive(old)) { console.log(`seo-run already running (pid ${old}); exiting.`); return 0; }
    rmSync(lock, { force: true });
  }
  writeFileSync(lock, String(process.pid));
  const token = process.env.CHECKS_STATE_TOKEN || null;
  delete process.env.CHECKS_STATE_TOKEN; // the store's, the owner-actions push and board.mjs / notify.mjs only: no other child sees it
  useToken(token);
  try {
    log(`seo-run | repo ${ROOT} | home ${o.home} | store ${o.state ? o.stateBranch : 'off (--no-state)'} | holder ${o.holder} | gsc ${o.gsc ? 'on' : 'off'} · board ${o.board} · record ${o.record ? 'on' : 'off'} · agents ${o.agents ? o.agentModel : 'off'}${o.areas.includes('onpage') ? ` · areas ${o.areas.join(',')}` : ''} | log ${logFile}`);
    const r = await runWeekly(o, defaultDeps(o, { home: o.home, log, toLog, token }));
    if (r.line && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${r.line}\n`);
    return r.code;
  } catch (e) {
    log(`seo-run aborted: ${firstLine(e)}`);
    return 1;
  } finally {
    rmSync(lock, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
