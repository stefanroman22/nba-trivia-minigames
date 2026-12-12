---
id: "t-20261212-declined-a-second-streak-freeze-or-a"
title: "[declined] A second streak freeze or a repair after a missed day"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "marketing proposal P-05"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-12T01:10:36.126Z"
updatedAt: "2026-12-12T01:10:36.126Z"
doneAt: ""
---
## Goal
A player can hold a second streak freeze (earned by playing, never bought) or repair a streak within a day of a break.

## Context
Marketing proposal P-05 (`docs/marketing/proposals.md`), modelled on Duolingo freezes and Snapchat restores. Swish Quest holds one freeze by default. Declined by the owner agent on 2026-12-12; the reason is the ticket's comment.

## Scope
In: streak progression (`backend/users/models.py`).
Out: everything else.

## Constraints
Changes how progression works (owner decision); any paid repair is money (owner).

## Done when
- Not defined: this needs streak-length data and the owner's go-ahead first.
