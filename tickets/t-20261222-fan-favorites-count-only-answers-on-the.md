---
id: "t-20261222-fan-favorites-count-only-answers-on-the"
title: "Fan Favorites: count only answers on the board, and record the new counts"
status: "Done"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: "team/fan-favorites-count-only"
commit: "5766eefa71e8980ed8609a6a8738d7c2d91e3ee2"
model: "sonnet · medium"
createdAt: "2026-12-22T07:39:23.649Z"
updatedAt: "2026-12-26T10:11:34.964Z"
doneAt: "2026-12-26T10:11:34.964Z"
---
## Goal
Faked answers cannot move a Fan Favorites board, and the record of processing describes the new anonymous counts.

## Context
The owner approved the Fan Favorites standings fix on 2026-12-22 (`Yes`), offered as "as is, with follow-up tickets for the record-of-processing line and for counting only answers that are on the board". The fix adds an anonymous table of per-answer counts (branch `review/fan-favorites-standings-count`).

## Scope
In: count an answer only when it is on that board's answer list; one line for the table in `docs/legal/RECORD_OF_PROCESSING.md` (anonymous counts, no user link, kept without limit).
Out: restarting the nightly roll-up (its own ticket).

## Constraints
- Start after the standings fix is on `dev`.
- Do not change counts already stored without reporting how many rows would change.

## Done when
- A backend test: an answer that is not on the board leaves the standings unchanged; one that is adds one.
- `grep -n "CorrectAnswerStats" docs/legal/RECORD_OF_PROCESSING.md` finds the line.
