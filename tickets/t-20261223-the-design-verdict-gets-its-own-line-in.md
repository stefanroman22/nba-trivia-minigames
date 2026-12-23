---
id: "t-20261223-the-design-verdict-gets-its-own-line-in"
title: "The design verdict gets its own line in every item Stefan receives"
status: "Backlog"
priority: "P2"
category: "pipeline"
difficulty: ""
target: "dev"
source: "team run Features 4, 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T15:19:32.849Z"
updatedAt: "2026-12-23T15:19:32.849Z"
doneAt: ""
---
## Goal
The owner agent's one-line design verdict is shown with every item Stefan receives, on its own line.

## Context
Follow-up of the design-eye card (`review/...a-design-eye`). There the line is appended to the hold reason only when the whole fits in 240 characters, so of 39 real hold reasons about 3 would carry it; it is always recorded as a ticket comment.

## Scope
- `decide()` returns `design`; `owner-gate.mjs` puts it in the needs-you file; `notify.mjs`, `openItem` (`scripts/lib/board-model.mjs`) and `inboxText` (`scripts/lib/report-format.mjs`) carry and print it as `Design:`.
- Remove `withDesign` and its quote handling.
- Build only after the pictures card and the design-eye card are both on `dev`.

## Done when
A test holds a card with a 600-character question and the report shows the whole question and the `Design:` line.
