#!/usr/bin/env node
// The marketing team's weekly run (docs/marketing/README.md). GitHub Actions runs it (.github/workflows/marketing-weekly.yml)
// whenever a scheduled trigger arrives, at most one ok run per week (Monday 00:00 Europe/Paris); the owner can run it
// locally (`npm run marketing:run -- --dry-run`). Order (runWeekly):
//   0. the week's lease on checks-state marketing/state.json (busy or already done this week → exit 0)
//   1. data, by scripts, zero model usage: Search Console (the SEO agent's client and credentials), the SEO agent's
//      ledger and owner list, the product database (product_stats.py, read-only), the board's marketing tickets
//      → <runDir>/digest.md (PRIVATE) and the raw private files under <runDir>/gsc/ and product.json
//   2. signals (lib/signals.mjs): which agent has something to judge. A quiet week wakes nobody
//   3. the agents that have a reason, in order: analyst (sonnet) → growth lead (opus) → ads planner (sonnet) →
//      strategist (fable, rare). Each through claude -p with no secret in its env; a failed agent never stops the run
//   4. filing (lib/filing.mjs): at most the week's cap of tickets become board tickets (docs/team/BOARD.md, Source
//      `marketing fp:[<id>] …`; the ticket file's text only, never the private evidence: the board is public),
//      deduplicated against the board, owner-gated tickets never filed before their decisions are approved; every
//      decision the agents proposed this run becomes one inbox item for the owner (kind decision)
//   5. docs/marketing/owner-decisions.md and docs/marketing/reports/<date>.md rewritten (public, number-free), every
//      changed file under docs/marketing/ screened for private data, then committed and pushed to dev (--commit on)
//   6. the lease released with the run's outcome and the number-free memory; one run record on the board (division
//      marketing, name marketing-weekly; --dry-run / --record off: none). A run the lease skips writes no record.
//   node scripts/marketing/run.mjs [--dry-run] [--gsc on|off] [--product auto|local|off] [--board live|dry|off] [--record on|off]
//        [--agents on|off] [--lead] [--analyst] [--ads] [--strategy] [--force] [--commit on|off] [--holder <id>]
//        [--state-branch checks-state] [--no-state] [--home <dir>] [--now <iso>]
//   node scripts/marketing/run.mjs status [--event schedule] [--github-output] [--state-branch checks-state] [--force]
// --dry-run: everything is read and judged, nothing leaves the machine: no lease, no ticket, no inbox item, no commit,
// no state write, no run record; the owner list and the report go to the run dir. CHECKS_STATE_TOKEN (Actions) pushes
// the store, team-state (through check-core/lib/team-state.mjs) and the docs; no child (agent) ever sees it.
// Exit 0 = the run did its job or was skipped; 1 = an infra failure; 2 = bad arguments.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, uicHome } from '../check-core/lib/home.mjs';
import { DEFAULT_BRANCH, storeGit } from '../check-core/lib/state-store.mjs';
import { cliClient } from '../seo/board-push.mjs';
import { loadKeywordMap } from '../seo/onpage.mjs';
import { loadConfig as loadSeoConfig } from '../seo/lib/config.mjs';
import { credentialsFromEnv, tokenSource } from '../seo/lib/google-auth.mjs';
import { gscClient } from '../seo/lib/gsc-client.mjs';
import { readStoreState, seoStore } from '../seo/lib/store.mjs';
import { agentEnv, claudeArgs, detectClaude, outcome, rolePrompt, runClaude } from './lib/agents.mjs';
import { applyAnswers, mergeProposed, readDecisions, validateDecisions, writeDecisions } from './lib/decisions.mjs';
import { decisionItem, privateDigest, publicLines, publicReport, runRecordOf, statusLine } from './lib/digest.mjs';
import { needsYou, notify, runRecord, useToken } from '../check-core/lib/team-state.mjs';
import { capsFor, fileCards, listMarketingCards, planFiling } from './lib/filing.mjs';
import { changedPaths, commitDocs, toolingGit } from './lib/git-commit.mjs';
import { breakdown, privateTermsOf, pullSearchConsole, queries, trend } from './lib/gsc.mjs';
import { ownerList } from './lib/owner-list.mjs';
import { readProduct } from './lib/product.mjs';
import { seoSummary } from './lib/seo-state.mjs';
import { bandOf, computeSignals, readinessInputs, visitsProxy } from './lib/signals.mjs';
import { gatePlan, planLines, readState, stateStore, weekStart } from './lib/state.mjs';
import { parseTicket, privacyErrors, readTickets, validateAll, validateTicket } from './lib/tickets.mjs';

export const CONFIG_PATH = fileURLToPath(new URL('./config.json', import.meta.url));
export const ROLES = ['analyst', 'lead', 'ads', 'strategist'];
const REL = { tickets: 'docs/marketing/tickets', decisions: 'docs/marketing/decisions.json', owner: 'docs/marketing/owner-decisions.md', reports: 'docs/marketing/reports', seoOwner: 'docs/seo/owner-actions.md' };
const REPORTS_KEPT = 12;
const REPO = process.env.GITHUB_REPOSITORY || 'stefanroman22/nba-trivia-minigames';
const firstLine = (e) => String(e?.message ?? e).split('\n')[0];
const pad = (n) => String(n).padStart(2, '0');
const writeJson = (f, v) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };

export const loadConfig = (file = CONFIG_PATH) => JSON.parse(readFileSync(file, 'utf8'));

export function parseArgs(argv) {
  const o = { cmd: 'run', dryRun: false, gsc: true, product: 'auto', board: 'live', record: true, agents: true, dispatch: {}, force: false, commit: false, holder: `local-${process.pid}`, stateBranch: process.env.CHECKS_STATE_BRANCH || DEFAULT_BRANCH, state: true, home: null, now: null, event: 'workflow_dispatch', githubOutput: false };
  const a = [...argv];
  if (a[0] === 'status') { o.cmd = 'status'; a.shift(); }
  const val = (k) => { const v = a.shift(); if (v === undefined || v.startsWith('--')) throw new Error(`${k} needs a value`); return v; };
  const oneOf = (k, v, list) => { if (!list.includes(v)) throw new Error(`${k}: want ${list.join('|')}, got ${v}`); return v; };
  while (a.length) {
    const k = a.shift();
    switch (k) {
      case '--dry-run': o.dryRun = true; break;
      case '--gsc': o.gsc = oneOf(k, val(k), ['on', 'off']) === 'on'; break;
      case '--product': o.product = oneOf(k, val(k), ['auto', 'local', 'off']); break;
      case '--board': o.board = oneOf(k, val(k), ['live', 'dry', 'off']); break;
      case '--record': o.record = oneOf(k, val(k), ['on', 'off']) === 'on'; break;
      case '--agents': o.agents = oneOf(k, val(k), ['on', 'off']) === 'on'; break;
      case '--lead': case '--analyst': case '--ads': case '--strategy': o.dispatch[k.slice(2)] = true; break;
      case '--force': o.force = true; break;
      case '--commit': o.commit = oneOf(k, val(k), ['on', 'off']) === 'on'; break;
      case '--holder': o.holder = val(k); break;
      case '--state-branch': o.stateBranch = val(k); break;
      case '--no-state': o.state = false; break;
      case '--home': o.home = val(k); break;
      case '--now': { const v = val(k); if (Number.isNaN(Date.parse(v))) throw new Error(`--now: not a date: ${v}`); o.now = Date.parse(v); break; }
      case '--event': o.event = val(k); break;
      case '--github-output': o.githubOutput = true; break;
      default: throw new Error(`unknown argument ${k}`);
    }
  }
  return o;
}

const runIdOf = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}-mkt`; };

/**
 * One weekly run. `o`: parseArgs() + home. `d` (injectable): { now, log, toLog, env, root, config, keywordMap, state,
 * gsc() → {ok,data|why}, seo() → summary|null, product(outFile) → {ok,data|why}, cards() → [] (throws when the board
 * cannot be read), boardClient, claude: null|{agent,effort}, runAgent({role,args,prompt,timeoutSec,env}) → {status,code},
 * docsGit: null | { changed(), revert(rel), commit({runId}) }, needsYou(item), answers?() → the owner's answered
 * decision items, record({ status, summary, record }) }.
 * → { code, skipped, runId, runDir, line }
 */
export async function runWeekly(o, d) {
  const { config, log } = d;
  const toLog = d.toLog ?? log;
  const now = d.now();
  const runId = runIdOf(now);
  const runDir = path.join(o.home, 'marketing', 'runs', runId);
  const dry = o.dryRun;
  const failures = [];
  const fail = (step, e) => { const m = `${step}: ${firstLine(e)}`; log(m); failures.push(m); };
  const P = (rel) => path.join(d.root, ...rel.split('/'));

  const got = await d.state.acquire({ force: o.force, scheduled: o.event === 'schedule', where: d.env.GITHUB_ACTIONS === 'true' ? 'cloud' : 'local' });
  if (got === 'busy' || got === 'done') {
    log(`marketing-run: skipped, ${got === 'busy' ? 'another run holds the lease' : 'this week already has an ok run'} (marketing/state.json; --force to run anyway)`);
    return { code: 0, skipped: true, runId, runDir, line: null };
  }
  mkdirSync(path.join(runDir, 'evidence'), { recursive: true });
  log(`marketing-run: run ${runId} · ${runDir}${dry ? ' · DRY RUN' : ''}`);

  let memOut; // undefined until read: a run that fails before that leaves the stored memory alone
  let line = null;
  const out = { filed: [], newDecisions: [], openDecisions: 0, agents: {} }; // for the run record
  try {
    const memory = d.state.read().memory;
    memOut = memory;

    // 1. Data.
    let decisions = readDecisions(P(REL.decisions));
    for (const e of validateDecisions(decisions)) fail('decisions.json', e);
    const decisionsRead = decisions;
    // What the owner answered in his inbox since the decisions were proposed (BOARD.md "decide"): his verdict is
    // written to the file here, so the tickets it gates are filed in this same run.
    if (d.answers) {
      const ans = applyAnswers(decisions, d.answers());
      if (ans.applied.length || ans.unclear.length) decisions = ans.doc;
      if (ans.applied.length) log(`decisions: the owner's answers applied (${ans.applied.map((x) => `${x.id} ${x.status}`).join(', ')})`);
      if (ans.unclear.length) log(`decisions: ${ans.unclear.join(', ')} answered without a clear yes or no; left open with his words`);
      out.answered = ans.applied;
    }
    let tickets = readTickets(P(REL.tickets));
    const known = new Set(tickets.map((t) => t.id)); // ticket ids before any agent ran, then after each admitted one
    const preRun = new Set(known);
    const sources = {};

    let gsc = null, privateTerms = [];
    if (!o.gsc) sources.gsc = { ok: false, note: 'off (--gsc off)', publicNote: 'switched off' };
    else {
      const r = await d.gsc();
      if (!r.ok) sources.gsc = { ok: false, note: r.why, publicNote: r.publicWhy ?? 'not available' };
      else {
        const raw = r.data;
        for (const [k, v] of Object.entries(raw)) if (v.rows) writeJson(path.join(runDir, 'gsc', `${k}.json`), v.rows);
        const errs = Object.entries(raw).filter(([, v]) => v.error).map(([k, v]) => `${k}: ${v.error}`);
        const q = queries(raw.pageQuery.rows, d.keywordMap);
        gsc = { trend: trend(raw.datePage.rows), flags: q.flags, rowCount: q.rowCount, country: breakdown(raw.country.rows), device: breakdown(raw.device.rows), queryDays: config.gsc.queryDays, queriesFile: raw.pageQuery.rows ? path.join(runDir, 'gsc', 'pageQuery.json') : null };
        privateTerms = privateTermsOf(q.terms, d.keywordMap);
        sources.gsc = { ok: !raw.datePage.error, note: errs.join('; ') || null, publicNote: errs.length ? 'partly read' : null };
      }
    }

    let seo = null;
    try { seo = await d.seo(); sources.seo = { ok: Boolean(seo), note: seo ? null : 'no ledger' }; } catch (e) { sources.seo = { ok: false, note: firstLine(e), publicNote: 'not readable' }; }

    let product = null;
    const pr = await d.product(path.join(runDir, 'product.json'));
    if (pr.ok) { product = pr.data; sources.product = { ok: true, note: `${product.source} via ${pr.via}` }; } else sources.product = { ok: false, note: pr.why, publicNote: /no database/.test(pr.why) ? 'no database secret' : 'not readable' };
    sources.events = { ok: Boolean(product?.events), note: product?.events ? null : 'no analytics_event table yet', publicNote: 'not live yet' };

    let cards = null;
    if (o.board === 'off') sources.board = { ok: false, note: 'off (--board off)', publicNote: 'switched off' };
    else {
      try { cards = await d.cards(); sources.board = { ok: true, note: null }; } catch (e) { sources.board = { ok: false, note: firstLine(e), publicNote: 'not readable' }; }
    }
    log(`sources: ${Object.entries(sources).map(([k, v]) => `${k} ${v.ok ? 'ok' : 'missing'}`).join(' · ')}`);

    // 2. Signals.
    const caps = capsFor(config.caps.tiers, gsc?.trend?.windows?.last7?.clicks ?? null);
    const ws = weekStart(now);
    const plan0 = planFiling({ tickets, decisions, cards: cards ?? [], caps, weekStart: ws, privateTerms });
    const band = bandOf(visitsProxy({ gsc, product }, config.ads), config.signals.trafficBands);
    const readiness = readinessInputs({ band, tickets, cards: cards ?? [], decisions });
    const sig = computeSignals({
      now, config, memory, gsc, product, tickets, decisions, cards: cards ?? [], plan: cards ? plan0 : null,
      sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.ok])), dispatch: o.dispatch, readiness, hashKey: d.hashKey,
    });
    const digestOf = (plan) => privateDigest({ runId, now, weekStart: ws, site: d.site, sources, signals: sig, gsc, seo, product, plan, caps, decisions, invalid: validateAll(tickets, { privateTerms }) });
    writeFileSync(path.join(runDir, 'digest.md'), digestOf(plan0));

    // 3. Agents.
    const agents = out.agents;
    const stamp = new Date(now).toISOString();
    const leadPlan = { order: null, summary: [] };
    for (const role of ROLES) {
      const reasons = sig[role];
      if (!reasons.length) continue;
      const a = config.agents[role];
      if (!o.agents) { agents[role] = 'off (--agents off)'; continue; }
      if (!d.claude) { agents[role] = 'claude not available'; continue; }
      const args = claudeArgs({ agent: a.agent, model: a.model, effort: a.effort, features: d.claude });
      const prompt = rolePrompt(role, { agent: a.agent, runDir, features: d.claude, runId, measureIds: sig.measureIds, verifyIds: sig.verifyIds, reasons });
      let r;
      try { r = await d.runAgent({ role, args, prompt, timeoutSec: a.timeoutSec, env: agentEnv(d.env) }); } catch (e) { r = { status: 'error', code: firstLine(e) }; }
      agents[role] = outcome(r, a.timeoutSec);
      const ok = agents[role] === 'ran';
      log(`agent ${role}: ${agents[role]}`);
      if (role === 'analyst' && ok) {
        memory.lastAnalyst = stamp;
        const v = readJsonSafe(path.join(runDir, 'verify.json'));
        memory.verified = [...new Set([...(memory.verified ?? []), ...(v?.verified ?? []).filter((x) => sig.verifyIds.includes(x))])];
        if (v?.problems?.length) sig.lead.push('the analyst found a tracking problem');
      }
      if (role === 'lead' && ok) {
        memory.lastLead = stamp;
        const p = readJsonSafe(path.join(runDir, 'plan.json'));
        if (!p) log('lead: no readable plan.json, rank order used');
        else {
          leadPlan.order = Array.isArray(p.order) ? p.order.map(String) : null;
          memory.measured = [...new Set([...(memory.measured ?? []), ...(Array.isArray(p.measured) ? p.measured.map(String).filter((x) => sig.measureIds.includes(x)) : [])])];
          const lines = publicLines(p.summary, privateTerms);
          leadPlan.summary = lines.ok;
          if (lines.dropped) log(`lead: ${lines.dropped} summary line(s) dropped (numbers or private queries)`);
          decisions = proposeDecisions(decisions, p.proposals, 'growth lead', stamp, privateTerms);
        }
      }
      if (role === 'ads' && ok) {
        memory.lastAds = stamp;
        decisions = proposeDecisions(decisions, readJsonSafe(path.join(runDir, 'ads-proposals.json'))?.proposals, 'ads planner', stamp, privateTerms);
      }
      if (ok && (role === 'lead' || role === 'ads')) {
        const left = Math.max(0, config.signals.newTicketsPerRun - [...known].filter((id) => !preRun.has(id)).length);
        tickets = admitNewTickets({ dir: P(REL.tickets), preIds: known, privateTerms, max: left, log });
        for (const t of tickets) known.add(t.id);
      }
      if (role === 'strategist' && ok) {
        memory.lastStrategy = stamp;
        decisions = proposeDecisions(decisions, readJsonSafe(path.join(runDir, 'strategy-proposals.json'))?.proposals, 'strategist', stamp, privateTerms);
      }
    }
    // A role that should have judged and did not: its wake-up keys stay as they were, so next week wakes it again.
    const next = sig.memory;
    if (sig.lead.length && agents.lead !== 'ran') for (const k of ['flagKeys', 'moveKeys', 'sources', 'decisions', 'backlogEmptySince']) next[k] = memory[k];
    if (sig.ads.length && agents.ads !== 'ran') next.readinessFp = memory.readinessFp;
    if (sig.strategist.length && agents.strategist !== 'ran') next.trafficBand = memory.trafficBand;
    for (const k of ['lastLead', 'lastAnalyst', 'lastAds', 'lastStrategy', 'measured', 'verified']) next[k] = memory[k];
    memOut = next;

    // 4. Filing.
    const plan = planFiling({ tickets, decisions, cards: cards ?? [], order: leadPlan.order, caps, weekStart: ws, privateTerms });
    writeFileSync(path.join(runDir, 'digest.md'), digestOf(plan));
    let filed = [];
    if (!cards) log(`filing: skipped (${sources.board.note}): without the board there is no dedupe`);
    else {
      filed = fileCards(plan, { tickets, client: d.boardClient, runId, workDir: path.join(runDir, 'cards'), evidenceDir: path.join(runDir, 'evidence'), dryRun: dry || o.board === 'dry', log: toLog });
      out.filed = filed;
      for (const f of filed.filter((x) => x.action === 'error')) fail('board', `${f.id}: ticket not created`);
      log(`filing: ${filed.filter((f) => f.action === 'card').length} card(s) created${filed.some((f) => f.action === 'dry') ? `, ${filed.filter((f) => f.action === 'dry').length} dry` : ''} · cap ${caps.cardsPerWeek}/week, ${caps.openMax} open`);
    }

    // 5. The owner list, the report, the commit.
    const date = new Date(now).toISOString().slice(0, 10);
    const missing = Object.entries(sources).filter(([k, v]) => !v.ok && !/off \(--/.test(v.note ?? '') && k !== 'events' && k !== 'seo').map(([k]) => k);
    if (o.agents && !d.claude && ROLES.some((r) => sig[r].length)) missing.push('agents');
    const ownerText = ownerList({ decisions, tickets, missing, runId, date });
    const reportText = publicReport({ runId, now, sources, signals: sig, agents, lead: leadPlan.summary, plan, filed, decisions });
    const ownerFile = dry ? path.join(runDir, 'owner-decisions.md') : P(REL.owner);
    if (!sameIgnoringHeader(ownerFile, ownerText)) writeFileSync(ownerFile, ownerText);
    if (dry) writeFileSync(path.join(runDir, 'report.md'), reportText);
    else {
      if (decisions !== decisionsRead) writeDecisions(P(REL.decisions), decisions);
      mkdirSync(P(REL.reports), { recursive: true });
      writeFileSync(path.join(P(REL.reports), `${date}.md`), reportText);
      pruneReports(P(REL.reports), REPORTS_KEPT);
      writeFileSync(path.join(runDir, 'report.md'), reportText);
    }
    if (!dry && o.commit && d.docsGit) {
      const screened = screenDocs({ root: d.root, changed: d.docsGit.changed(), privateTerms, revert: d.docsGit.revert, log });
      if (screened.reverted.length) fail('docs', `${screened.reverted.length} file(s) failed the privacy or ticket check and were not committed: ${screened.reverted.join(', ')}`);
      const c = d.docsGit.commit({ runId });
      if (c.status === 'pushed') log(`docs: committed and pushed to dev (${c.files.length} file(s))`);
      else if (c.status !== 'nothing') log(`docs: ${c.status}${c.why ? ` (${c.why})` : ''}, files left in the checkout`);
    }

    // Every decision proposed this run: one inbox item (the owner's answer is recorded in decisions.json by a session).
    const before = new Set(decisionsRead.decisions.map((x) => x.id));
    out.newDecisions = decisions.decisions.filter((x) => x.status === 'open' && !before.has(x.id));
    if (!dry && o.board === 'live') for (const x of out.newDecisions) await d.needsYou(decisionItem(x, { repo: REPO }));
    out.openDecisions = decisions.decisions.filter((x) => x.status === 'open').length;

    line = statusLine({ runId, sources, agents, filed, openDecisions: out.openDecisions });
    writeFileSync(path.join(runDir, 'status.md'), `${line}\n${failures.map((f) => `- ${f}\n`).join('')}`);
    log(line);
  } catch (e) {
    fail('run', e);
  } finally {
    try {
      await d.state.release({ status: failures.length || !line ? 'failed' : 'ok', summary: line ? line.replace(/^marketing \S+: /, '') : failures[0] ?? null, memory: memOut });
    } catch (e) { toLog(`state not written (the lease expires on its own): ${firstLine(e)}`); }
    if (!dry && o.record) {
      const r = runRecordOf({ ...out, failures, finished: Boolean(line) });
      try { await d.record({ status: r.status, summary: r.summary, record: { startedAt: new Date(now).toISOString(), counts: r.counts, items: r.items } }); } catch (e) { toLog(`run record not written: ${firstLine(e)}`); }
    }
  }
  return { code: failures.length ? 1 : 0, skipped: false, runId, runDir, line };
}

function readJsonSafe(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }

/** Proposed owner decisions (an agent's file) → the decisions doc with the new ones added as open. */
export function proposeDecisions(doc, proposals, by, nowIso = new Date().toISOString(), privateTerms = []) {
  if (!Array.isArray(proposals) || !proposals.length) return doc;
  const clean = proposals.slice(0, 3).filter((p) => p && typeof p.question === 'string' && !privacyErrors(`${p.question} ${p.why ?? ''} ${p.cost ?? ''}`, privateTerms).length)
    .map((p) => ({ id: p.id, question: String(p.question).slice(0, 300), why: String(p.why ?? '').slice(0, 500), cost: String(p.cost ?? 'none').slice(0, 200) }));
  const today = nowIso.slice(0, 10);
  const { doc: next, added } = mergeProposed(doc, clean, { today });
  if (!added.length) return doc;
  for (const id of added) { const x = next.decisions.find((y) => y.id === id); if (x) x.proposedBy = by; }
  return next;
}

/**
 * The tickets after the lead: new ticket files (ids not in `preIds`) beyond `max` per run, or invalid, are removed
 * (they are the lead's own files of this run, never committed). → the tickets now on disk
 */
export function admitNewTickets({ dir, preIds, privateTerms, max = 3, log = () => {} }) {
  const all = readTickets(dir);
  const fresh = all.filter((t) => !preIds.has(t.id));
  let admitted = 0;
  for (const t of fresh) {
    const errors = validateTicket(t, { privateTerms });
    if (errors.length || admitted >= max) {
      log(`lead: new ticket ${t.id} ${errors.length ? `invalid (${errors.length} error(s))` : `over the ${max}-per-run cap`}, removed`);
      rmSync(t.file, { force: true });
    } else admitted += 1;
  }
  return readTickets(dir);
}

/**
 * Before the commit: every changed text file under docs/marketing/ must pass the privacy check, and a ticket also the
 * ticket check; a failing file is reverted (`revert(rel)`). → { reverted: [rel] }
 */
export function screenDocs({ root, changed, privateTerms, revert, log = () => {} }) {
  const reverted = [];
  for (const rel of changed) {
    const f = path.join(root, ...rel.split('/'));
    if (!existsSync(f)) continue;
    const text = readFileSync(f, 'utf8');
    let errors = privacyErrors(text, privateTerms);
    if (!errors.length && rel.startsWith(`${REL.tickets}/`) && rel.endsWith('.md') && !/readme\.md$/i.test(rel)) errors = validateTicket(parseTicket(text, f), { privateTerms });
    if (errors.length) { revert(rel); reverted.push(rel); log(`docs: ${rel} not committed (${errors.length} problem(s))`); }
  }
  return { reverted };
}

/** Same content apart from the "Rewritten by the marketing run" line → no rewrite (no weekly churn). */
function sameIgnoringHeader(file, text) {
  if (!existsSync(file)) return false;
  const strip = (s) => s.replace(/^Rewritten by the marketing run.*$/m, '');
  return strip(readFileSync(file, 'utf8')) === strip(text);
}

function pruneReports(dir, keep) {
  const files = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) rmSync(path.join(dir, f), { force: true });
}

// ---- The real deps -------------------------------------------------------------------------------------------------

export function defaultDeps(o, { log, toLog, token }) {
  const config = loadConfig();
  const seoConfig = loadSeoConfig();
  const root = ROOT;
  const git = o.state ? storeGit({ branch: o.stateBranch, token }) : null;
  const claude = o.agents ? detectClaude() : null;
  const client = cliClient({ root });
  const tg = toolingGit({ root, token });
  const env = process.env;
  return {
    now: () => o.now ?? Date.now(), log, toLog, env, root, config, site: seoConfig.site,
    keywordMap: loadKeywordMap(),
    hashKey: env.GOOGLE_SEO_CLIENT_SECRET || env.DJANGO_SECRET_KEY || 'marketing-local',
    state: stateStore({ git, home: o.home, holder: o.holder, dryRun: o.dryRun, now: () => o.now ?? Date.now() }),
    gsc: async () => {
      let creds = null;
      try { creds = credentialsFromEnv(); } catch (e) { return { ok: false, why: firstLine(e) }; }
      if (!creds) return { ok: false, why: 'no Google credentials (GOOGLE_SEO_*)', publicWhy: 'no credentials' };
      const c = gscClient({ token: tokenSource(creds), property: seoConfig.property, budget: 10 });
      const data = await pullSearchConsole(c, config.gsc);
      return data.datePage.error && data.pageQuery.error ? { ok: false, why: data.datePage.error } : { ok: true, data };
    },
    seo: () => {
      const sg = o.state ? seoStore({ token, branch: o.stateBranch }) : null;
      const ledger = sg ? readStoreState(sg).ledger : null;
      const f = path.join(root, ...REL.seoOwner.split('/'));
      return seoSummary(ledger, existsSync(f) ? readFileSync(f, 'utf8') : '');
    },
    product: (outFile) => readProduct({ root, mode: o.product, env, now: o.now, outFile }),
    cards: () => listMarketingCards(client),
    boardClient: client,
    needsYou: (item) => needsYou(item, { log: toLog }),
    // --peek: the cursor is never advanced, so an answer is not lost when a run fails before its commit
    answers: () => {
      if (o.board !== 'live') return [];
      const r = notify(['decisions', '--division', 'marketing', '--peek'], { log: toLog });
      try { const list = JSON.parse(r.ok ? r.out || '[]' : '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
    },
    record: ({ status, summary, record }) => runRecord({ division: 'marketing', name: 'marketing-weekly', status, summary, record, log }),
    claude,
    runAgent: ({ args, prompt, timeoutSec, env: e }) => runClaude({ args, prompt, timeoutSec, env: e, cwd: root, log, toLog }),
    docsGit: {
      changed: () => changedPaths(tg),
      revert: (rel) => { if (tg(['checkout', '--quiet', 'HEAD', '--', rel]).status !== 0) rmSync(path.join(root, ...rel.split('/')), { force: true }); },
      commit: ({ runId }) => commitDocs({ git: tg, root, runId, toLog }),
    },
  };
}

/** `status`: the gate of the workflow (read-only; the branch is public, no token needed). */
export function statusCmd(o, { log = console.log, readDoc }) {
  let doc = null;
  try { doc = readDoc(); } catch (e) { log(`state not read: ${firstLine(e)}`); }
  const p = gatePlan({ event: o.event, now: o.now ?? Date.now(), doc, force: o.force });
  const lines = planLines(p);
  for (const l of lines) log(l);
  if (o.githubOutput && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  return 0;
}

const stampFile = (t) => `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
const clock = () => { const t = new Date(); return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`; };

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.log(`marketing-run: ${e.message}`); return 2; }
  if (o.cmd === 'status') {
    return statusCmd(o, { readDoc: () => { const g = storeGit({ branch: o.stateBranch }); return readState(g.files(g.fetch())); } });
  }
  if (o.home) process.env.UI_CHECK_HOME = o.home;
  o.home ??= uicHome();
  const logFile = path.join(o.home, 'marketing', 'logs', `run-${stampFile(new Date())}.log`);
  mkdirSync(path.dirname(logFile), { recursive: true });
  const toLog = (m) => appendFileSync(logFile, m.endsWith('\n') ? m : `${m}\n`);
  const log = (m) => { console.log(m); toLog(`${clock()} ${m}`); };
  const token = process.env.CHECKS_STATE_TOKEN || null;
  delete process.env.CHECKS_STATE_TOKEN; // the store, team-state and the docs push only: no agent ever sees it
  useToken(token);
  try {
    log(`marketing-run | repo ${ROOT} | home ${o.home} | store ${o.state ? o.stateBranch : 'off (--no-state)'} | holder ${o.holder} | gsc ${o.gsc ? 'on' : 'off'} · product ${o.product} · board ${o.board} · record ${o.record ? 'on' : 'off'} · agents ${o.agents ? 'on' : 'off'} · commit ${o.commit ? 'on' : 'off'}${o.dryRun ? ' · DRY RUN' : ''} | log ${logFile}`);
    const r = await runWeekly(o, defaultDeps(o, { log, toLog, token }));
    if (r.line && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${r.line}\n`);
    return r.code;
  } catch (e) {
    log(`marketing-run aborted: ${firstLine(e)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
