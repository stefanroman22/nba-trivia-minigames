---
id: mkt-seo-weekly-phase2
title: Weekly SEO run includes phase 2 (on-page and the query view)
rank: 4
gate: owner
decision: D4
kind: seo
effect: medium
category: CI/CD
priority: P2
difficulty: trivial
measure: OP findings filed by the SEO agent in the four weeks after the switch
after: mkt-seo-onpage-flags@Done
---
## Goal
The SEO agent's weekly run also does its on-page checks and reads the Search Console query view, so page-level improvements are proposed every week instead of only when someone starts phase 2 by hand.

## Context
- `.github/workflows/seo-weekly.yml`: the schedule passes no `--areas`, so `scripts/seo/run.mjs` runs phase 1 (indexing) only; `workflow_dispatch` already offers `indexing,onpage`.
- Phase 2 is documented in `docs/seo/README.md` and the seo-onpage skill; it reads PageSpeed only when the optional `PSI_API_KEY` secret exists.
- Owner decision D4 (`docs/marketing/decisions.json`) approves the switch and the retuned flags of mkt-seo-onpage-flags, which must ship first.

## Scope
- Make the scheduled run pass `--areas indexing,onpage` (the default of the `areas` input and the value used for `schedule` events), keeping the dispatch choice.
- Update the workflow's header comment and `docs/seo/README.md` where they say the schedule runs phase 1 only.

## Constraints
- Nothing else in the workflow changes (crons, gate, secrets, artifact list: `gsc-analytics-pq.json` and `queries-summary.md` stay out of the artifact).
- Workflows only run from `main`; do not trigger the workflow from the pipeline.

## Done when
- `grep -n "indexing,onpage" .github/workflows/seo-weekly.yml` shows the value used for scheduled runs.
- `node --test scripts/seo/run.test.mjs` passes.
- The artifact `path:` list in `.github/workflows/seo-weekly.yml` still names neither `gsc-analytics-pq.json` nor `queries-summary.md` (`grep -c "queries-summary" .github/workflows/seo-weekly.yml` prints 0).
