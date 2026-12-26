---
id: "t-20261223-online-play-the-reconnected-notice"
title: "Online play: the reconnected notice covers Exit game, so MP-RES-01 is red on dev"
status: "Done"
priority: "P1"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "pipeline: t-20261223-online-play-tests-the-edge-cases-lost"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-play-the-reconnected"
commit: "f3b45ff06417cb0901015d52567942cdd209f2cb"
model: "opus · medium"
createdAt: "2026-12-23T17:06:22.336Z"
updatedAt: "2026-12-26T10:11:41.209Z"
doneAt: "2026-12-26T10:11:41.209Z"
---
## Goal
`MP-RES-01` passes again, or the covered "Exit game" button is fixed.

## Context
Found 2026-12-23 while adding the online-play edge-case checks. `MP-RES-01` (reload during a match) fails on dev with the
unmodified checker: it reports the in-play notice covering "Exit game". The CSS covers that line on purpose, so this is
likely the check being out of date; that needs confirming on a screenshot.

## Scope
`scripts/ui-check` for MP-RES-01, or the in-play notice styles if the button really cannot be pressed.

## Constraints
- Do not loosen a detector for other checks.

## Done when
- `node scripts/ui-check/run.mjs --only "MP-RES-01"` passes on pair A, 10 runs in a row.

## Note
Seen once in 4 runs (run 20261223-1653): the opponent chip still read "Reconnecting" 5 seconds after the opponent was back. Confirm it repeats before fixing.
