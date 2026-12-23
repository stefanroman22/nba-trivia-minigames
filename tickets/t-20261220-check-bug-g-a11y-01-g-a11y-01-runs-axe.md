---
id: "t-20261220-check-bug-g-a11y-01-g-a11y-01-runs-axe"
title: "[check-bug] G-A11Y-01: G-A11Y-01 runs axe on / while the leaderboard rows are still fading in (false color-co…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:8e803a05df21 cb:G-A11Y-01; checker:ui run:20261220-0601"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-g-a11y-01-g-a11y-01"
commit: "1960f51052efd2599ef84466f62e59acda093d05"
model: "sonnet · medium"
createdAt: "2026-12-20T07:21:23.464Z"
updatedAt: "2026-12-23T12:35:09.554Z"
doneAt: "2026-12-23T12:35:09.554Z"
---
The UI check G-A11Y-01 is out of date with how the app now works (on purpose). Run 20261220-0601 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

Real color-contrast regressions in the guest leaderboard card on / were not distinguishable from animation blends; the same check failed in 20261213-1419 and this run, and local probes with a 2.5s settle (phone-390) and without pass.

## Current

The check waits only for '#games-grid .gtile' and then calls audit.a11y(). The leaderboard rows (.lb-row, staggerItem) and the SwapText notes are still mid-fade, so axe reads blended colours (e.g. #bfbfc0 on #934210, 3.77) and reports color-contrast. Different nodes fail on different viewports each run (this run: phone-390, tablet-1280, desktop-1920).

## Expected

Wait until the leaderboard has rendered and its animations finished (for example waitFor '.lb-row' then page.waitForTimeout(1500), or wait for document.getAnimations().length === 0) before audit.a11y() on /.

## Files

- scripts/ui-check/specs/guest/a11y.spec.mjs:7 — audit.goto('/', { waitFor: '#games-grid .gtile' }) then audit.a11y() with no settle wait
- src/components/Leaderboard.tsx:97 — rows animate in with staggerItem variants

## How to fix

- After audit.goto('/') in G-A11Y-01 wait for '.lb-row' (or the leaderboard empty state) and for running animations to finish before audit.a11y().
- Apply the same settle in the second visit to '/' before opening the login modal.

## Acceptance

- `node scripts/ui-check/run.mjs --only "G-A11Y-01" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:8e803a05df21 = spec|g-a11y-01-leaderboard-mid-animation.
