---
id: "t-20261228-check-bug-ac-profile-01-the-smoke-runs"
title: "[check-bug] AC-PROFILE-01: The smoke runs dev's UI specs against main's app, so a UI change not yet promoted …"
status: "To Do"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:4227684fe648 cb:AC-PROFILE-01; checker:ui run:20261228-1141"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-28T12:12:15.583Z"
updatedAt: "2026-12-28T12:12:15.583Z"
doneAt: ""
---
The UI check AC-PROFILE-01 is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261228-1141 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

On main, AC-PROFILE-01 stopped at its first step: the 20-character cut, an existing name passing every rule, and a valid rename reaching the title, nav chip, server and landing card were not verified. The reserved name was probed by hand and is flagged inline.

## Current

The workflow checks out the tooling from dev and builds the app from main (843345ef in run 20261228-1141). Dev's AC-PROFILE-01 expects the refused username under the field (#ps-username-error), added on dev in ce3eaacc. Main still opens the "Invalid Username" window, which is what main's own copy of the spec expects. The check fails on both viewports until dev is promoted.

## Expected

A check judges the app against the behaviour of the ref under test: main's app with main's expectations, or the check is reported as not comparable when its spec and the app differ by an unpromoted change.

## Files

- .github/workflows/smoke-daily.yml:76 — the tooling defaults to dev while the app under test is main
- scripts/ui-check/run.mjs:253 — picks the app checkout from --ref; the specs always come from the tooling checkout
- scripts/ui-check/specs/account/profile.spec.mjs:45 — expects the inline error that only dev has
- src/views/ProfileSettings.tsx:279 — dev renders #ps-username-error (commit ce3eaacc); on main the same file, line 55, calls showErrorAlert instead

## How to fix

- Do not revert the spec or change main's app for this: the spec matches dev, and the failure ends when ce3eaacc is promoted.
- In scripts/ui-check/run.mjs, when --ref is not the tooling checkout, compare the selected checks' spec, pagemap and helper files with those of the app checkout, and record the ones that differ in run-meta.json.
- For those checks, run the app checkout's own scripts/ui-check specs, pagemap and lib, or report a failure as "spec newer than the app" in digest.md so no app ticket is filed for it.
- The weekly run (.github/workflows/checks-weekly.yml) also takes its tooling from dev and tests main: cover it with the same change.

## Acceptance

- `node scripts/ui-check/run.mjs --only "AC-PROFILE-01" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:4227684fe648 = env|dev-specs-on-main-app.
