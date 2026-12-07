#!/usr/bin/env node
// The ticket tool of the marketing team (the weekly run files board tickets itself; this is for agents and the owner).
//   node scripts/marketing/file-tickets.mjs --validate-only [--run-dir <dir>]
//       every ticket under docs/marketing/tickets/ and docs/marketing/decisions.json checked: format, sections, the
//       Done-when check, ids, `after:` references, decision ids, and the privacy rule (no Search Console figure; with
//       --run-dir, none of that run's private multi-word queries). Prints `tickets: valid (<n>)` or one line per
//       problem (never the private query itself). Exit 0 valid, 1 invalid, 2 bad arguments.
//   node scripts/marketing/file-tickets.mjs --plan [--cards-file <json>] [--clicks <n>]
//       this week's filing plan: what would be filed, what waits and why. Tickets from --cards-file (a find-cards JSON
//       dump) or from the board (scripts/board.mjs find-cards, read-only). Creates nothing.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../check-core/lib/home.mjs';
import { cliClient } from '../seo/board-push.mjs';
import { loadKeywordMap } from '../seo/onpage.mjs';
import { readDecisions, validateDecisions } from './lib/decisions.mjs';
import { capsFor, listMarketingCards, planFiling } from './lib/filing.mjs';
import { privateTermsOf } from './lib/gsc.mjs';
import { weekStart } from './lib/state.mjs';
import { DECISION_RE, readTickets, validateAll } from './lib/tickets.mjs';

const TICKETS = path.join(ROOT, 'docs', 'marketing', 'tickets');
const DECISIONS = path.join(ROOT, 'docs', 'marketing', 'decisions.json');
const CONFIG = fileURLToPath(new URL('./config.json', import.meta.url));

/** The private query terms of a run dir (gsc/pageQuery.json), minus the public keyword map. */
export function runTerms(runDir) {
  const f = runDir ? path.join(runDir, 'gsc', 'pageQuery.json') : null;
  if (!f || !existsSync(f)) return [];
  const rows = JSON.parse(readFileSync(f, 'utf8'));
  return privateTermsOf([...new Set(rows.map((r) => String(r.keys?.[1] ?? '').toLowerCase().trim()).filter(Boolean))], loadKeywordMap());
}

/** Decision ids an agent proposed in this run (plan.json, ads-proposals.json, strategy-proposals.json). */
export function proposedIds(runDir) {
  if (!runDir) return [];
  const ids = [];
  for (const f of ['plan.json', 'ads-proposals.json', 'strategy-proposals.json']) {
    try { for (const p of JSON.parse(readFileSync(path.join(runDir, f), 'utf8')).proposals ?? []) if (DECISION_RE.test(String(p?.id ?? ''))) ids.push(p.id); } catch { /* absent or not JSON */ }
  }
  return ids;
}

/** Problems across tickets and decisions → [line]. `proposed`: decision ids this run proposes (count as known). */
export function validateRepo({ tickets, decisions, privateTerms = [], proposed = [] }) {
  const out = [...validateAll(tickets, { privateTerms }), ...validateDecisions(decisions).map((e) => `decisions.json: ${e}`)];
  const ids = new Set([...decisions.decisions.map((d) => d.id), ...proposed]);
  for (const t of tickets) for (const d of t.decisions ?? []) if (DECISION_RE.test(d) && !ids.has(d)) out.push(`${path.basename(t.file ?? t.id)}: decision ${d} is not in decisions.json (propose it with that id in this run's proposals file)`);
  return out;
}

export function cli(argv, { log = console.log, env = process.env } = {}) {
  const a = [...argv];
  const o = { mode: null, runDir: null, cardsFile: null, clicks: null };
  while (a.length) {
    const k = a.shift();
    if (k === '--validate-only') o.mode = 'validate';
    else if (k === '--plan') o.mode = 'plan';
    else if (k === '--run-dir') o.runDir = a.shift();
    else if (k === '--cards-file') o.cardsFile = a.shift();
    else if (k === '--clicks') o.clicks = Number(a.shift());
    else { log(`file-tickets: unknown argument ${k}`); return 2; }
  }
  if (!o.mode) { log('file-tickets: want --validate-only or --plan'); return 2; }
  const tickets = readTickets(TICKETS);
  const decisions = readDecisions(DECISIONS);
  const privateTerms = runTerms(o.runDir);
  if (o.mode === 'validate') {
    const errors = validateRepo({ tickets, decisions, privateTerms, proposed: proposedIds(o.runDir) });
    if (errors.length) { for (const e of errors) log(`invalid: ${e}`); return 1; }
    log(`tickets: valid (${tickets.length})${privateTerms.length ? ' · privacy checked against the run\'s queries' : ''}`);
    return 0;
  }
  const config = JSON.parse(readFileSync(CONFIG, 'utf8'));
  let cards = [];
  if (o.cardsFile) cards = JSON.parse(readFileSync(o.cardsFile, 'utf8'));
  else {
    try { cards = listMarketingCards(cliClient()); } catch (e) { log(`board not readable (${String(e.message).split('\n')[0]}): planning as if it had no marketing ticket`); }
  }
  const plan = planFiling({ tickets, decisions, cards, caps: capsFor(config.caps.tiers, o.clicks), weekStart: weekStart(Date.now()), privateTerms });
  for (const e of plan.entries) log(`${String(e.rank).padStart(2)} ${e.id.padEnd(28)} ${e.action.padEnd(9)} ${e.why}`);
  log(`filed this week ${plan.filedThisWeek} · open ${plan.open} · room left ${plan.capLeft}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = cli(process.argv.slice(2));
