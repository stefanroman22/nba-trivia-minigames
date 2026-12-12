// One SEO finding → an ordinary board ticket (spec §8, docs/team/BOARD.md): the fields for scripts/board.mjs create-card
// and a markdown body (##/### headings, "- " bullets, paragraphs). The board is public: no Search Console query data
// (board-push.mjs refuses a ticket that holds one). Not a check card: Source
// `seo-check …` (never `ui-check`/`logic-check`), Target always dev, no attachment; the finding itself is the last
// fenced JSON block of the body. Pure apart from the default catalogue (CHECKS.md) and config (expectedNoindex) reads.
// An RS finding (a research idea) reads "SEO/GEO research idea: <topic>" and lists its sources (`- <url> (<date>)`)
// or the site evidence it rests on under `## Sources`.
import { fpKey } from '../../check-core/lib/card-body.mjs';
import { readCatalogue } from './digest.mjs';
import { loadConfig } from './config.mjs';
import { GSC_CHECK, RS_CHECK } from './findings.mjs';
import { OP_AREAS, OP_IDS } from './onpage-checks.mjs';

/** IX checks whose failure on a sitemap URL means the page cannot be indexed (P0, spec §8). */
const BLOCKING = ['IX-01', 'IX-02', 'IX-03', 'IX-04'];
/** OP checks worth P1 (keyword map, title, content); the other OP ids are P2. */
const OP_P1 = ['OP-01', 'OP-02', 'OP-05'];
const isOp = (f) => OP_IDS.includes(f.check);
const isRs = (f) => f.check === RS_CHECK;
/** What an RS finding is called in its title and body. */
export const RS_WHAT = 'SEO/GEO research idea';
const one = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
const pathOf = (u) => { try { return new URL(u).pathname.replace(/\/+$/, '') || '/'; } catch { return String(u); } };

/**
 * P0 for a post-deploy regression and for IX-01..04 on a sitemap URL (any URL off the expected-noindex list), P2 for
 * IX-12, else P1. OP checks: P1 for OP-01/02/05, P2 for the others, regression or not (on-page work failing again
 * after a fix is ordinary work, not a production regression). RS (a research idea, nothing is broken): P2.
 */
export function priorityFor(f, { expectedNoindex = loadConfig().expectedNoindex } = {}) {
  if (isRs(f)) return 'P2';
  if (isOp(f)) return OP_P1.includes(f.check) ? 'P1' : 'P2';
  if (f.regression === true) return 'P0';
  const noindex = new Set(expectedNoindex.map(pathOf));
  if (BLOCKING.includes(f.check) && (f.urls || []).some((u) => !noindex.has(pathOf(u)))) return 'P0';
  if (f.check === 'IX-12') return 'P2';
  return 'P1';
}

/** CI/CD when every file of the finding is a workflow (.github/), else frontend (always frontend for an OP check). */
export const categoryFor = (f) => (!isOp(f) && (f.files || []).length && f.files.every((x) => String(x).startsWith('.github/')) ? 'CI/CD' : 'frontend');

/**
 * { title, category, priority, difficulty, source, target, keys, body } for one finding. `regressionOf`: [{ id, url,
 * commit }] of the Done cards it came back after (a regression: P0 for an IX check; an OP check keeps its priority);
 * `priority` overrides the computed one (board-push --priority).
 */
export function renderCard(f, { runId, site, regressionOf = [], priority = null, catalogue = readCatalogue(), expectedNoindex } = {}) {
  const what = isRs(f) ? `${RS_WHAT}: ${f.topic}` : f.check === GSC_CHECK ? 'Search Console' : isOp(f) ? OP_AREAS[f.check] : (catalogue.get(f.check)?.what ?? '');
  const n = (f.urls || []).length;
  const key = fpKey(f.fingerprint);
  const card = {
    title: `[seo] ${regressionOf.length ? 'Regression: ' : ''}${`${f.check} ${what}`.trim()} on ${n} page(s)`,
    category: categoryFor(f),
    priority: priority || (regressionOf.length && !isOp(f) && !isRs(f) ? 'P0' : priorityFor(f, expectedNoindex ? { expectedNoindex } : {})),
    difficulty: 'standard',
    source: `seo-check fp:${key} run:${runId}`,
    target: 'dev',
    keys: [key],
  };
  const L = [];
  if (isRs(f)) L.push(`SEO run ${runId} (site ${site}) proposes an ${what} for ${n} page(s), checked against the sources below. Finding ${f.id}, severity ${f.severity}. Target: dev.`);
  else L.push(`SEO check run ${runId} (site ${site}) found ${f.check} ${what} failing on ${n} page(s)${f.regression ? ' after a production deploy (it passed in the baseline)' : ''}. Finding ${f.id}, severity ${f.severity}. Target: dev.`);
  if (regressionOf.length) L.push(`Regression: this came back after ${regressionOf.map((r) => `${r.url} (Done, commit ${String(r.commit || '?').slice(0, 7)} on origin/main)`).join(', ')}.`);
  L.push('## Current');
  L.push(one(f.current));
  for (const u of f.urls || []) L.push(`- ${u}`);
  L.push('## Expected');
  L.push(one(f.expected));
  if (isRs(f)) {
    L.push('## Sources');
    for (const src of f.sources || []) L.push(`- ${one(src.url)} (${one(src.date)})`);
    if (typeof f.evidence === 'string' && f.evidence.trim()) L.push(`- Site evidence: ${one(f.evidence)}`);
  }
  L.push('## Files');
  for (const x of f.files || []) L.push(`- ${one(x)}`);
  L.push('## How to fix');
  L.push(one(f.howToFix));
  L.push('## Acceptance');
  L.push(`- ${one(f.acceptance?.audit)} passes (before shipping, run it with --site set to a dev preview or localhost)`);
  (f.acceptance?.qa || []).forEach((q, i) => L.push(`- QA assertion #${i + 1}: on ${q.route}, ${q.selector} → ${one(q.expect)}`));
  L.push(`- Fingerprint (Source key): ${key} = ${f.fingerprint}`);
  L.push('## QA assertions');
  L.push('```json', JSON.stringify(f.acceptance?.qa || [], null, 2), '```');
  L.push('## Finding');
  L.push('```json', JSON.stringify(f, null, 2), '```');
  card.body = L.join('\n') + '\n';
  return card;
}
