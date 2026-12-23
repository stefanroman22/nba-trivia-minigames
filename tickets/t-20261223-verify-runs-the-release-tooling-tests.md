---
id: "t-20261223-verify-runs-the-release-tooling-tests"
title: "Verify runs the release tooling tests and a check opens /credits"
status: "Backlog"
priority: "P2"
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
createdAt: "2026-12-23T16:43:40.669Z"
updatedAt: "2026-12-23T16:43:40.669Z"
doneAt: ""
---
## Goal
The pipeline's verify step runs the tests of the release tooling, and every public page has a check that opens it.

## Context
Found in review on 2026-12-23. `scripts/team/verify.mjs` collects script tests only from `scripts/lib`, `scripts/team/lib` and `scripts/check-core`, so `scripts/release-select/`, `scripts/team/*.test.mjs` and the relay tests never run in a gate. `/credits` is left out of `publicRoutes()` in `scripts/logic-check/lib/app.mjs`, so no check opens it, not even on a full run.

## Scope
1. verify runs the tests beside the files a card touched, including the relay's `npm test` for a `multiplayer_server/` change.
2. `/credits` is opened by the page check.

## Constraints
- Do not weaken or remove a check. The held release gate branch also edits `verify.mjs`: build on it once it is on dev.

## Done when
- `node --test` covers the selection of test files for a release-select diff and a relay diff.
- The page check lists `/credits` and passes on it.
