---
id: "t-20261223-board-mjs-claim-refuses-a-ticket-that"
title: "board.mjs claim refuses a ticket that is not in To Do"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/board-mjs-claim-refuses-a"
commit: ""
model: "sonnet · medium"
createdAt: "2026-12-23T12:17:41.838Z"
updatedAt: "2026-12-24T01:20:41.555Z"
doneAt: ""
---
## Goal
Two pipeline runs working the board at the same time cannot take the same ticket.

## Context
`node scripts/board.mjs claim <id>` sets any ticket to In progress whatever its status (`cmdClaim`). On 2026-12-23 several runs worked the board in parallel and had to check `get-card` by hand before each claim, which still leaves a gap between the check and the claim. Board writes are compare-and-swap (`scripts/lib/board-store.mjs`): a rejected push is fetched and the edit re-applied, so a check made inside the write sees the other run's claim.

## Scope
In: `claim` refuses a ticket whose status is not To Do (exit 1, naming the current status), checked inside the write; `.claude/skills/team-run/SKILL.md` says what to do then (skip the card). A resumed card of the same run keeps working (it is not claimed again, or says so explicitly).
Out: the intake's stale sweep, `set-status`.

## Constraints
- `board.mjs` is on the owner-only list: the change is held for the owner.

## Done when
- A test in `scripts/board.test.mjs`: `claim` on a To Do ticket succeeds; a second `claim` on it exits 1 and leaves the first model text and log untouched.
- `claim` on a QA or Done ticket exits 1.
