---
id: "t-20261223-wire-the-small-release-check-selection"
title: "Wire the small-release check selection into the release gate"
status: "Backlog"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "team-run 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T16:43:38.425Z"
updatedAt: "2026-12-23T16:43:38.425Z"
doneAt: ""
---
## Goal
A release runs only the checks the selection script picks, once the release gate is on dev.

## Context
`scripts/release-select/` (ticket t-20261223-small-releases-run-only-the-affected, on dev) picks the checks but nothing calls it. The gate it feeds is held on `review/release-gate-no-release-goes`: do not start until that is on dev. Usage notes: `docs/testers/RELEASE_SELECTION.md`.

## Scope
1. The gate narrows its job list with the selection (`const JOBS = GATE_JOBS` in `scripts/release-gate/run.mjs`), the same for plan, run and verdict. The after-release checks and the hotfix path use it too.
2. Record the result and date of the last full run; without it every release runs everything.
3. Put `LC-PAGES-01` in a gate job ("every page opens"), and the Wordle checks that are in no job.
4. The one-line summary goes into the job summary and the promote report.

## Constraints
- When unsure, run more. A workflow change is held for the owner.

## Done when
- A dry run on a one-game change lists only the selected jobs; a change to a shared file lists all of them.
- A test fails if a selected check is in no gate job.
