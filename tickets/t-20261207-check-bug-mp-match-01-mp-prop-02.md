---
id: "t-20261207-check-bug-mp-match-01-mp-prop-02"
title: "[check-bug] MP-MATCH-01, MP-PROP-02: clipped detector flags 'Exit game' / chip text while AutoHeight glides t…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:04891ec7a879 cb:MP-MATCH-01; cb:MP-PROP-02; checker:ui run:20261122-0322"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-mp-match-01-mp-prop"
commit: "a8f6af4991e078a82b7fd40d3a98c796f52c7fe6"
model: ""
createdAt: "2026-12-07T08:35:51.696Z"
updatedAt: "2026-12-07T08:40:27.779Z"
doneAt: "2026-12-07T08:40:27.779Z"
---
## Goal
The checker stops reporting a failure that its own environment causes, so a real regression in this area is reported again.

## Context
Filed by the weekly checks (check-bug fp:04891ec7a879 cb:MP-MATCH-01; cb:MP-PROP-02; checker:ui run:20261122-0322). Built by the pipeline and shipped to `dev` as commit `a8f6af4991` before the board moved out of Notion on 2026-12-07; the full original text stayed in Notion.

## Done when
- The commit is on `main` (the promotion marks this ticket Done).
