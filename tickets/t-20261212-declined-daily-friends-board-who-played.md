---
id: "t-20261212-declined-daily-friends-board-who-played"
title: "[declined] Daily friends board: who played today and a shared streak"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-03"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-12T01:10:34.265Z"
updatedAt: "2026-12-12T01:10:34.265Z"
doneAt: ""
---
## Goal
On the friends view, a player sees which friends played today's daily and how they did, plus a shared "days in a row we all played" count.

## Context
Marketing proposal P-03 (`docs/marketing/proposals.md`), modelled on Duolingo friend streaks, Snapchat streaks and LinkedIn Games connection boards. Declined by the owner agent on 2026-12-12; the reason is the ticket's comment.

## Scope
In: a daily layer on the friends view (`backend/users/friends.py`).
Out: everything else.

## Constraints
Needs a choice about what friends may see of each other (owner) and builds on the guest streak of P-01, which is not decided.

## Done when
- Not defined: this waits for P-01 and the owner's privacy choice.
