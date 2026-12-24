---
id: "t-20261223-board-a-ticket-can-only-be-claimed-once"
title: "Board: a ticket can only be claimed once, and a working run keeps its ticket"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/board-a-ticket-can-only-be"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T14:28:33.444Z"
updatedAt: "2026-12-24T09:57:18.782Z"
doneAt: ""
---
## Goal
Two runs can never work on the same ticket, and a run that is still working never loses its ticket.

## Context
Several agent sessions share the board since 2026-12-23. Two gaps showed up that day:
- `board.mjs comment` does not change a ticket's `updatedAt`, and `scripts/team/intake.mjs` puts an In-progress ticket back to To Do when `updatedAt` is older than `maxRunMinutes` (90). A live ticket was swept at 14:21 UTC, one minute after a progress comment.
- `board.mjs claim` moves a ticket to In progress whatever its status is, so two runs can claim the same one.

## Scope
1. `claim` refuses a ticket that is not in To Do, with a clear exit code the team-run skill handles by skipping it. The check runs on the freshly fetched board inside the existing compare-and-swap loop.
2. A heartbeat for a running ticket: a comment by the run that holds it, or a small `touch` command, updates the time the sweep looks at. The team-run skill sends it at least every 40 minutes.
3. A run whose ticket was swept notices before it ships and stops instead of shipping twice.

## Constraints
- A comment by anyone else, the owner agent included, must not keep a dead run's ticket alive.
- A run that really died is still swept.

## Done when
- `node --test` covers: a second claim is refused, two claims at the same moment give one winner, a heartbeat prevents the sweep, a dead run is swept, and a stranger's comment does not count.
