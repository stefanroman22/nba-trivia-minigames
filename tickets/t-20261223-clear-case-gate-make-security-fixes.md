---
id: "t-20261223-clear-case-gate-make-security-fixes"
title: "Clear-case gate: make security fixes clear once the advisories are on dev"
status: "Backlog"
priority: "P2"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T13:44:49.005Z"
updatedAt: "2026-12-23T13:45:23.185Z"
doneAt: ""
---
## Goal
The clear-case gate works for security fixes too, and holds less that needs no owner.

## Context
The gate of `t-20261222-owner-agent-clears-the-clear-cases` is held for the owner on `review/owner-agent-clears-the-clear`. Build this only once that ticket and `t-20261208-security-findings-details-in-private` are both on `dev`; until then release it back to To Do with that note.

## Scope
In:
- `readAdvisory` (`scripts/security/lib/advisory.mjs`) returns `created_at`, which the gate's 30-day limit needs. Without it no security fix clears.
- The security scan stops opening a "revoke" item for a value that is a test fixture (step 10 of the design).
- Lockfile proof: an optional peer (`peerDependenciesMeta[name].optional`) that is not installed no longer holds the change, so a `next` bump can clear; an edge's version range is checked against the resolved version.
- `scripts/team/verify.mjs` runs the sibling tests of a changed `scripts/team/*.mjs` (today `owner-gate`, `promote-gate` and `intake` tests are left out).
Out: any new class, and wider clearing than the bullets above.

## Constraints
- Every item touches the gate or its helpers: held for the owner.
- When a proof cannot be made sound, hold.

## Done when
- A unit test clears a class 1 change against an advisory fixture with `created_at`, and holds the same change when the advisory is older than 30 days.
- `node --test scripts/team/*.test.mjs scripts/team/lib/*.test.mjs` passes, and `verify.json` for a change to `owner-gate.mjs` lists its test.
