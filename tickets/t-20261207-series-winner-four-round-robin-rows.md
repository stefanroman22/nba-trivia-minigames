---
id: "t-20261207-series-winner-four-round-robin-rows"
title: "Series Winner: four round-robin rows from 1953-54 are not series"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 C-15"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:24.385Z"
updatedAt: "2026-12-07T08:36:24.385Z"
doneAt: ""
---
## Goal
Every Series Winner question is a real playoff series with one winner.

## Context
Independent review, 2026-12-07. The pool has 912 series (80 Finals). Four rows come from the 1953-54 round-robin stage, which had no series winner in the usual sense. The copy that said "NBA Finals" although all rounds are asked was corrected on 2026-12-07.

## Scope
In: remove or exclude those four rows; a validator rule for round-robin stages.
Out: the renderer.

## Constraints
Game data: republishing needs the owner's go-ahead in a question-writer session.

## Done when
- The validator rejects round-robin rows; a dry run lists exactly those four.
