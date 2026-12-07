---
id: "t-20261207-check-bug-mp-prop-01-mp-timeout-01-mp"
title: "[check-bug] MP-PROP-01, MP-TIMEOUT-01: MP-PROP-01 / MP-TIMEOUT-01 hang on pair A: the Rank up! modal covers t…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:0b82eab62797 cb:MP-PROP-01; cb:MP-TIMEOUT-01; checker:ui run:20261115-0256"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-mp-prop-01-mp"
commit: "e170a6ac43ce9d71e86f67807e57f8783a304daf"
model: ""
createdAt: "2026-12-07T08:35:45.753Z"
updatedAt: "2026-12-07T08:40:24.239Z"
doneAt: "2026-12-07T08:40:24.239Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:0b82eab62797 cb:MP-PROP-01; cb:MP-TIMEOUT-01; checker:ui run:20261115-0256). Built by the pipeline and shipped to `dev` as commit `e170a6ac43` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
