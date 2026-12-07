---
id: "t-20261207-check-bug-gm-who-are-ya-perfect-gm-who"
title: "[check-bug] GM-who-are-ya-perfect, GM-who-are-ya-wrong, GM-who-are-ya-partial: Who Are Ya answer-hidden fails…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:6f635af7305e cb:GM-who-are-ya-perfect; cb:GM-who-are-ya-wrong; cb:GM-who-are-ya-partial; checker:ui run:20261115-0256"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-who-are-ya"
commit: "2735c08993062f535eb7ccf2d33f6560c95e8a3a"
model: ""
createdAt: "2026-12-07T08:35:43.846Z"
updatedAt: "2026-12-07T08:40:22.637Z"
doneAt: "2026-12-07T08:40:22.637Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:6f635af7305e cb:GM-who-are-ya-perfect; cb:GM-who-are-ya-wrong; cb:GM-who-are-ya-partial; checker:ui run:20261115-0256). Built by the pipeline and shipped to `dev` as commit `2735c08993` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
