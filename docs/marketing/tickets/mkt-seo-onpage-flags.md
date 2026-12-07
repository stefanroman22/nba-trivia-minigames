---
id: mkt-seo-onpage-flags
title: Search Console query flags sized for a small site, plus cannibalisation and query-without-page
rank: 2
gate: pipeline
kind: seo
effect: medium
category: pipeline
priority: P2
difficulty: standard
measure: the number of pages with a striking or low-CTR flag in the weekly marketing digest over the following eight weeks
---
## Goal
The weekly Search Console view flags the pages that can actually gain clicks on a site with about a dozen indexed pages. Today's thresholds were set for a larger site, so on this one they flag almost nothing and the query data that should drive page improvements goes unused.

## Context
- The flags live in `scripts/seo/lib/onpage-checks.mjs` (`queryFlags`, constants `LOW_CTR` and `STRIKING`), used by the SEO agent's phase 2 (`scripts/seo/onpage.mjs`, check OP-11 in `scripts/seo/CHECKS.md`) and by the marketing digest (`scripts/marketing/lib/gsc.mjs`).
- The SEO run pulls page × query for 28 days (`searchConsoleStep` in `scripts/seo/run.mjs`, `c.analytics({ days: 28, ... })`).
- The routine to support is section 3.3 of `docs/marketing/research/2026-12-07-analytics-growth-ads.md`: a 90-day window; striking distance at positions 8-20 with at least ten impressions; low CTR at a top-10 average position with at least thirty impressions and a CTR below half the median CTR of pages in the same position band; query-without-page; cannibalisation.
- Privacy rule of the SEO agent (`docs/seo/README.md`): query strings and their numbers never reach the repo, logs, artifacts or the board (it is public); only `queries-summary.md` (private, in the run dir).

## Scope
- Make the Search Analytics window of the phase-2 pull 90 days (one constant, used by `searchConsoleStep`).
- Retune `STRIKING` and `LOW_CTR` as above (the low-CTR rule becomes relative to the position band's median across the site's pages; keep it a pure function).
- Add two flags to `queryFlags`' result: `cannibal` (one query with impressions on two or more paths where no path holds more than 80 per cent of them; the flag goes on every path involved) and a site-level list `orphans` (queries with at least ten impressions whose content words match no `keyword-map.json` primary or related phrase).
- Update OP-11's text in `scripts/seo/CHECKS.md` and the seo-onpage skill's description of the flags so the SEO agent reads them right.
- Tests in `scripts/seo/onpage.test.mjs` (fixtures) for each flag, including the boundaries.

## Constraints
- Do not create a second Search Console script: the research is explicit that the flags belong next to OP-11.
- Keep the privacy rule: the new flags' query strings go only where today's top queries go.
- `queryFlags`' existing return shape stays compatible (fields are added, none removed or renamed): the marketing digest reads it.
- No change to the weekly schedule here (that is mkt-seo-weekly-phase2, an owner decision).

## Done when
- `node --test scripts/seo/onpage.test.mjs` passes with new cases for striking, low CTR by band, cannibal and orphans.
- `node --test "scripts/marketing/**/*.test.mjs"` still passes.
- `node scripts/seo/onpage.mjs --help` (or its header comment) and `scripts/seo/CHECKS.md` OP-11 describe the 90-day window and the four flags.
