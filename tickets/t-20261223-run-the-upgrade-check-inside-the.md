---
id: "t-20261223-run-the-upgrade-check-inside-the"
title: "Run the upgrade check inside the release gate"
status: "Backlog"
priority: "P1"
category: "CI"
difficulty: ""
target: "dev"
source: "team run 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T19:54:49.810Z"
updatedAt: "2026-12-23T19:54:49.810Z"
doneAt: ""
---
## Goal
The upgrade check runs inside the release gate, so a release that signs players out or breaks a version mix is blocked.

## Context
Owner, 2026-12-23. The check was built in ticket t-20261223-upgrade-check-players-stay-signed-in (branch `review/upgrade-check-players-stay`, `scripts/upgrade-check/`, `.github/workflows/upgrade-check.yml`). The gate is in t-20261223-release-gate-no-release-goes-live (branch `review/release-gate-no-release-goes`, job list in `scripts/release-gate/`). Both wait for the owner; start this only when both are on `dev`.

## Scope
1. Add the upgrade check as a parallel gate job (Postgres 16 service, at most 10 minutes), with its test `scripts/upgrade-check/lib.test.mjs` in the tests a gate runs.
2. Add the step it does not cover yet: a relay restart during a match gives both players a clear outcome and a new match without reloading.

## Constraints
No paid service. Nothing connects to production. A relay bug the new step finds becomes its own ticket.

## Done when
A dry gate run on a `ci-test/...` branch shows the upgrade job blocking on a changed signing key and passing on `dev`. Link both runs.
