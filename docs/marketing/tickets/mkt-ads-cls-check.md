---
id: mkt-ads-cls-check
title: A ui-check that proves ad slots cause no layout shift and keep their distance from game controls
rank: 10
gate: pipeline
kind: ads
effect: low
category: frontend
priority: P2
difficulty: standard
measure: none (ads readiness groundwork)
after: mkt-ads-placement-map@Done
---
## Goal
Before ads can ever be switched on, an automated check proves that the mounted slots cause no layout shift and sit at least 150 px from every game control on all 7 viewports. Layout shift hurts both the players and the Core Web Vitals the SEO work depends on; this check makes the switch-on safe to repeat.

## Context
- The slots: `src/components/AdSlot.tsx` and the placements of mkt-ads-placement-map (rule in `docs/GAME_DESIGN_CONSTRAINTS.md`).
- ui-check: `scripts/ui-check/` (catalogue `scripts/ui-check/CHECKS.md`, specs under `scripts/ui-check/specs/`, run with `node scripts/ui-check/run.mjs`), 7 viewports, dev mode builds the app locally.
- The flag is build-time (`NEXT_PUBLIC_ADS_ENABLED`); the check needs a build with it on and a dummy publisher id (`ca-pub-0000000000000000`), with the AdSense script request blocked by the test (no request leaves the machine).

## Scope
- A new check id (for example `G-ADS-01`) in `scripts/ui-check/CHECKS.md` and its spec: with the flag on and the dummy id, load the home page and every visible game, finish one game per family, and assert cumulative layout shift of zero from the slots (PerformanceObserver `layout-shift` entries whose sources include a slot) and a distance of at least 150 px between each slot's box and every interactive element of the game shell.
- The way the check builds or serves the flag-on variant, documented in `docs/ui-check/README.md`.

## Constraints
- Never load the real AdSense script; block `pagead2.googlesyndication.com` in the test context.
- The default ui-check runs (flag off) must stay as they are.

## Done when
- `node scripts/ui-check/run.mjs --only "G-ADS-01" --vp all --mode dev` passes.
- `node scripts/ui-check/run.mjs --only "G-LAYOUT-01" --vp all --mode dev` still passes.
