// Marketing tickets: one markdown file per ticket under docs/marketing/tickets/, a small front matter block and a body
// in the prompt-standard format (docs/team/PROMPT_STANDARD.md: Goal, Context, Scope, Constraints, Done when). Pure apart
// from readTickets(). The ticket files are public (the repo is public): validateTicket() refuses query strings from the
// run's private Search Console data and "<number> impressions/clicks"-style figures, which belong only in a private
// evidence file (<runDir>/evidence/<id>.md) that reaches the Notion card body and nothing else.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CATEGORIES } from '../../lib/team-config.mjs';

export const SECTIONS = ['Goal', 'Context', 'Scope', 'Constraints', 'Done when'];
export const GATES = ['pipeline', 'owner'];
export const KINDS = ['growth', 'seo', 'tracking', 'legal', 'ads'];
export const EFFECTS = ['high', 'medium', 'low'];
export const PRIORITIES = ['P1', 'P2']; // P0 is for production breakage, never a marketing idea
export const DIFFICULTIES = ['trivial', 'standard', 'hard'];
/** Card statuses in board order; `after: <id>@<status>` waits until that card has reached the status. */
export const STATUS_ORDER = ['To Do', 'In progress', 'QA', 'Done'];
export const ID_RE = /^mkt-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DECISION_RE = /^D\d+$/;
const MAX_BODY = 12_000;
const METRIC_FIGURE = /\b\d[\d,.]*\s*%?\s*(?:impressions?|clicks?|searches)\b|\b(?:ctr|click-through rate|average position|position)\s*(?:of|is|was|=|:)?\s*\d/i;

/** "---\nkey: value\n---\nbody" → { meta, body }; a file without front matter → meta {} and the whole text as body. */
export function parseFrontMatter(text) {
  const t = String(text).replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t);
  if (!m) return { meta: {}, body: t };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-zA-Z][\w-]*):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: m[2] };
}

const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** The `## ` sections of a body, in order → [{ name, text }] (text without its heading). */
export function sections(body) {
  const out = [];
  let cur = null;
  for (const line of String(body).split('\n')) {
    const h = /^## (.+?)\s*$/.exec(line);
    if (h) { cur = { name: h[1], lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return out.map((s) => ({ name: s.name, text: s.lines.join('\n').trim() }));
}

/** One ticket file's text → a ticket object (not yet validated). */
export function parseTicket(text, file = null) {
  const { meta, body } = parseFrontMatter(text);
  const after = list(meta.after).map((a) => {
    const [id, status = 'QA'] = a.split('@');
    return { id: id.trim(), status: status.trim() };
  });
  return {
    file,
    id: meta.id ?? null,
    title: meta.title ?? null,
    rank: meta.rank === undefined ? null : Number(meta.rank),
    gate: meta.gate ?? null,
    decisions: list(meta.decision),
    kind: meta.kind ?? null,
    effect: meta.effect ?? null,
    category: meta.category ?? null,
    priority: meta.priority ?? null,
    difficulty: meta.difficulty ?? null,
    measure: meta.measure ?? null,
    after,
    body: body.trim() + '\n',
  };
}

/**
 * Errors of one ticket (an empty list = valid). `privateTerms`: query strings of this run's private Search Console data
 * (lower case); a ticket that contains one is refused, because ticket files are committed to a public repo.
 */
export function validateTicket(t, { privateTerms = [] } = {}) {
  const e = [];
  const where = t.file ? path.basename(t.file) : t.id ?? 'ticket';
  const err = (m) => e.push(`${where}: ${m}`);
  if (!ID_RE.test(String(t.id ?? ''))) err('id must look like mkt-some-words');
  if (!t.title || t.title.length > 100) err('title required, at most 100 characters');
  if (!Number.isInteger(t.rank) || t.rank < 1) err('rank must be a whole number ≥ 1');
  if (!GATES.includes(t.gate)) err(`gate must be ${GATES.join(' or ')}`);
  if (t.gate === 'owner' && !t.decisions.length) err('gate owner needs decision: D<n>[, D<n>]');
  if (t.decisions.some((d) => !DECISION_RE.test(d))) err('decision ids look like D5');
  if (!KINDS.includes(t.kind)) err(`kind must be one of ${KINDS.join(', ')}`);
  if (!EFFECTS.includes(t.effect)) err(`effect must be one of ${EFFECTS.join(', ')}`);
  if (!CATEGORIES.includes(t.category)) err(`category must be one of ${CATEGORIES.join(', ')}`);
  if (!PRIORITIES.includes(t.priority)) err(`priority must be ${PRIORITIES.join(' or ')}`);
  if (!DIFFICULTIES.includes(t.difficulty)) err(`difficulty must be one of ${DIFFICULTIES.join(', ')}`);
  for (const a of t.after) {
    if (!ID_RE.test(a.id)) err(`after: ${a.id} is not a ticket id`);
    if (!STATUS_ORDER.includes(a.status)) err(`after: ${a.id}@${a.status}: the status must be one of ${STATUS_ORDER.join(', ')}`);
    if (a.id === t.id) err('after: a ticket cannot wait for itself');
  }

  const secs = sections(t.body);
  const names = secs.map((s) => s.name);
  if (names.join('|') !== SECTIONS.join('|')) err(`sections must be exactly ## ${SECTIONS.join(', ## ')} in that order (found: ${names.join(', ') || 'none'})`);
  for (const s of secs) if (!s.text) err(`## ${s.name} is empty`);
  const done = secs.find((s) => s.name === 'Done when')?.text ?? '';
  const checks = done.split('\n').filter((l) => /^\s*-\s+/.test(l) && /`[^`]+`/.test(l));
  if (!checks.length) err('## Done when needs at least one "- " line with a runnable check in backticks (a command, a ui-check id or route + selector + expect)');
  if (/^```/m.test(t.body)) err('no code fences: the Notion card body renders them as plain text; use inline backticks');
  if (/^# /m.test(t.body)) err('no "# " heading in the body: the title is the card name');
  if (t.body.length > MAX_BODY) err(`body is ${t.body.length} characters, at most ${MAX_BODY}`);

  for (const m of privacyErrors(`${t.title ?? ''}\n${t.body}`, privateTerms)) err(m);
  return e;
}

/** Why a text may not go into a public file (empty: it may): a Search Console figure or one of `privateTerms`. */
export function privacyErrors(text, privateTerms = []) {
  const out = [];
  if (METRIC_FIGURE.test(text)) out.push('a Search Console figure (a number of impressions/clicks, a CTR or position value) is in a public file: move it to the private evidence file');
  const lower = String(text).toLowerCase();
  const leaked = privateTerms.filter((q) => q && q.length >= 4 && lower.includes(q));
  if (leaked.length) out.push(`${leaked.length} private Search Console quer${leaked.length === 1 ? 'y is' : 'ies are'} in a public file: move ${leaked.length === 1 ? 'it' : 'them'} to the private evidence file`);
  return out;
}

/** Every *.md ticket in `dir` (README.md excluded), sorted by rank then id. */
export function readTickets(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .map((f) => parseTicket(readFileSync(path.join(dir, f), 'utf8'), path.join(dir, f)))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || String(a.id).localeCompare(String(b.id)));
}

/** Errors across a set of tickets: each ticket's own, duplicate ids and ranks, `after` naming no known ticket. */
export function validateAll(tickets, opts = {}) {
  const e = tickets.flatMap((t) => validateTicket(t, opts));
  const ids = new Map();
  for (const t of tickets) {
    if (ids.has(t.id)) e.push(`${path.basename(t.file ?? '')}: id ${t.id} is also used by ${path.basename(ids.get(t.id) ?? '')}`);
    ids.set(t.id, t.file);
  }
  const known = new Set(tickets.map((t) => t.id));
  for (const t of tickets) for (const a of t.after) if (!known.has(a.id)) e.push(`${path.basename(t.file ?? t.id)}: after: ${a.id} is not a ticket here`);
  return e;
}

/** The Notion Source of a marketing card (the dedupe key: `fp:[<id>]` never matches another id as a substring). */
export const sourceOf = (id, runId) => `marketing fp:[${id}] run:${runId}`;
/** The ticket id in a card's Source, or null when it is not a marketing card. */
export const idFromSource = (source) => /^marketing\b.*?fp:\[(mkt-[a-z0-9-]+)\]/.exec(String(source ?? ''))?.[1] ?? null;
/** The substring every marketing card's Source contains (one find-cards query lists them all). */
export const SOURCE_KEY = 'marketing fp:[';

/**
 * The card body: the ticket body, with two additions at the end of ## Context: where the ticket came from and, when the
 * run has one, the private evidence (Search Console queries and numbers; it reaches Notion only).
 */
export function cardBody(t, { runId, evidence = null }) {
  const lines = t.body.trimEnd().split('\n');
  const at = lines.findIndex((l) => /^## Scope\s*$/.test(l));
  const add = [
    `- Filed by the marketing team (run ${runId}) from \`docs/marketing/tickets/${path.basename(t.file ?? `${t.id}.md`)}\`. Expected effect: ${t.effect}${t.measure ? `; measured by ${t.measure}` : ''}.`,
    ...(evidence ? ['', '### Evidence (private: Search Console and product data, kept out of the repo)', '', evidence.trim()] : []),
    '',
  ];
  if (at < 0) return `${[...lines, '', ...add].join('\n')}\n`;
  return `${[...lines.slice(0, at), ...add, ...lines.slice(at)].join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
}

export const cardTitle = (t) => `[marketing] ${t.title}`;
