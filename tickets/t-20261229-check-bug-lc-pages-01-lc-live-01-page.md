---
id: "t-20261229-check-bug-lc-pages-01-lc-live-01-page"
title: "[check-bug] LC-PAGES-01, LC-LIVE-01: Page checks expect /all-games and /leaderboard even when the app under t…"
status: "To Do"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:03fd43e123ab cb:LC-PAGES-01; cb:LC-LIVE-01; checker:logic run:20261229-1108-logic"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-29T11:39:13.154Z"
updatedAt: "2026-12-29T11:39:13.154Z"
doneAt: ""
---
The Logic check LC-PAGES-01, LC-LIVE-01 is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261229-1108-logic dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

LC-PAGES-01 stays red on main until the pages are promoted, so another page regression on main lands under an already failing check; the live suite (LC-LIVE-01) was not run here but uses the same route list.

## Current

publicRoutes() hard-codes /all-games and /leaderboard, so a harness run from dev against the main checkout (843345ef, or production) expects HTTP 200 on two routes that exist only on dev (added in b053e105) and LC-PAGES-01 fails with two 404s.

## Expected

Each of the two routes is expected only when the app under test (appRepo()) has src/app/<name>/page.tsx, as the game routes are already read from that checkout.

## Files

- scripts/logic-check/lib/app.mjs:43 — publicRoutes() lists '/all-games' and '/leaderboard' as literals instead of reading the app checkout
- scripts/logic-check/specs/pages/pages.spec.mjs:33 — LC-PAGES-01 expects 200 for every publicRoutes() entry
- src/app/all-games/page.tsx — exists on dev only; not in main at 843345ef
- src/app/leaderboard/page.tsx — exists on dev only; not in main at 843345ef

## How to fix

- In publicRoutes(), include '/all-games' and '/leaderboard' only when src/app/all-games/page.tsx and src/app/leaderboard/page.tsx exist under appRepo().
- Re-run LC-PAGES-01 with --ref main (both routes skipped) and with --ref . on dev (both expected 200).

## Acceptance

- `node scripts/logic-check/run.mjs --only LC-PAGES-01,LC-LIVE-01 --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/logic-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/logic-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:03fd43e123ab = env|harness-app-route-skew.
