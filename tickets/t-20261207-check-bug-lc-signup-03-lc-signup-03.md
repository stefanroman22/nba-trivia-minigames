---
id: "t-20261207-check-bug-lc-signup-03-lc-signup-03"
title: "[check-bug] LC-SIGNUP-03: LC-SIGNUP-03 'numeric only' row: its fixed password is also 'too similar to the use…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:47fc12d5559c cb:LC-SIGNUP-03; checker:logic run:20261122-0320-logic"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-lc-signup-03-lc"
commit: "a2d9e2a873e215f3bf118d59f69d233ef25a7571"
model: ""
createdAt: "2026-12-07T08:35:47.800Z"
updatedAt: "2026-12-07T08:40:25.892Z"
doneAt: "2026-12-07T08:40:25.892Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:47fc12d5559c cb:LC-SIGNUP-03; checker:logic run:20261122-0320-logic). Built by the pipeline and shipped to `dev` as commit `a2d9e2a873` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
