---
id: "t-20261207-check-bug-mp-res-01-resume-check"
title: "[check-bug] MP-RES-01: resume check expects the 'Reconnecting' chip text, a sub-second SwapText state the rec…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:7a9ed527b31c cb:MP-RES-01; checker:ui run:20261122-0322"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-mp-res-01-resume"
commit: "e444f8c88e785023f79692de74a3b29b074f1158"
model: ""
createdAt: "2026-12-07T08:35:53.924Z"
updatedAt: "2026-12-07T08:40:29.320Z"
doneAt: "2026-12-07T08:40:29.320Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:7a9ed527b31c cb:MP-RES-01; checker:ui run:20261122-0322). Built by the pipeline and shipped to `dev` as commit `e444f8c88e` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
