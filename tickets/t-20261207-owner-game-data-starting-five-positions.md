---
id: "t-20261207-owner-game-data-starting-five-positions"
title: "[owner · game data] Starting Five: positions are wrong in about 45% of lineups"
status: "Backlog"
priority: "P1"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 C-05"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:16.206Z"
updatedAt: "2026-12-07T08:36:16.206Z"
doneAt: ""
---
## Goal
Every Starting Five card asks for the position the player actually started at, so a correct name is never rejected because the data put him in the wrong slot.

## Context
Independent review, 2026-12-07. `backend/trivia/data/starting-five.json` has 503 games. 481 list their positions in the fixed order F, F, G, G, C regardless of who the players are, and 225 games have at least one player in the wrong position family. Cause: an older import. The current fetcher (`backend/trivia/data_pipeline/sources.py:341-347`) derives positions correctly. Reviewer's repro: `t1.mts` in the review notes.

## Scope
In: re-derive the positions of the existing 503 lineups with the current fetcher logic, add a validator, republish.
Out: the renderer (its matching by position family is correct), adding new lineups.

## Constraints
Game data: republishing is the owner's go-ahead in a question-writer session (rule of 2026-10-30). The code part (validator, a management command that reports the mismatches) can be built by the pipeline without publishing.

## Done when
- A validator fails on any lineup whose listed position does not match the player's position family.
- A dry-run report lists the lineups that would change.
- After the owner's go-ahead: the republished file passes the validator.
