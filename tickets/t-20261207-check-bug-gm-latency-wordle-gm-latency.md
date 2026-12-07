---
id: "t-20261207-check-bug-gm-latency-wordle-gm-latency"
title: "[check-bug] GM-LATENCY-wordle, GM-LATENCY-contexto: GM-LATENCY-wordle/contexto hang on the Rank up! modal (fr…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:44ed9d72df0b cb:GM-LATENCY-wordle; cb:GM-LATENCY-contexto; checker:ui run:20261108-0241"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-latency-wordle"
commit: "6c4334dd0f79b2465201cff5f064e7a981bb96d8"
model: ""
createdAt: "2026-12-07T08:35:41.862Z"
updatedAt: "2026-12-07T08:40:21.002Z"
doneAt: "2026-12-07T08:40:21.002Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:44ed9d72df0b cb:GM-LATENCY-wordle; cb:GM-LATENCY-contexto; checker:ui run:20261108-0241). Built by the pipeline and shipped to `dev` as commit `6c4334dd0f` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
