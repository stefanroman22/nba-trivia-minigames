---
id: "t-20261213-check-bug-gm-wordle-share-gm-contexto"
title: "[check-bug] GM-wordle-share, GM-contexto-share: share spec measures end buttons while the pointer hovers one;…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:82c228158bbb cb:GM-wordle-share; cb:GM-contexto-share; checker:ui run:20261213-1419"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-wordle-share-gm"
commit: "f13cf042ac81d4267829747ea33ae4cf81c929cd"
model: "sonnet · medium"
createdAt: "2026-12-13T15:41:21.643Z"
updatedAt: "2026-12-14T01:34:24.099Z"
doneAt: "2026-12-14T01:34:24.099Z"
---
The UI check GM-wordle-share, GM-contexto-share is out of date with how the app now works (on purpose). Run 20261213-1419 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

Real Share-label-swap layout regressions (button resizing, Close game moving horizontally) are masked by the constant 2px hover noise: all 7 viewports fail every run on both games.

## Current

share.spec.mjs reads getBoundingClientRect of Share result / Close game before and after share.click(), with the mouse left over a button (over Close game after the Rank up modal is dismissed, over Share after the click) and flags share-layout / share-moved for a 2.1px top change.

## Expected

Button (src/components/ui/Button.tsx:42) uses whileHover { y: -2 } by design (doc comment: 'Hover lifts it'), so the spec must measure with the pointer parked away from the buttons (page.mouse.move(0,0) before each geo() and wait ~300 ms for the spring) or compare offsetTop / layout boxes. The label swap itself does not move anything (width reserved by SwapText reserveWidth).

## Files

- scripts/ui-check/specs/games/share.spec.mjs:167 — share-layout compares top within 1px with a hovered button
- scripts/ui-check/specs/games/share.spec.mjs:189 — share-moved compares boxes at 0.5px with the hover lift in g0/g1/g2
- src/components/ui/Button.tsx:42 — whileHover y:-2 spring (the intentional lift)

## How to fix

- Call page.mouse.move(0,0) (or to the stage's empty corner) and wait 300 ms before g0, g1 and g2 in geo()
- Keep the horizontal comparisons (left/right) as they are: they prove the reserved width
- Re-run GM-wordle-share and GM-contexto-share on all 7 viewports

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-wordle-share,GM-contexto-share" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:82c228158bbb = spec|share-hover-lift.
