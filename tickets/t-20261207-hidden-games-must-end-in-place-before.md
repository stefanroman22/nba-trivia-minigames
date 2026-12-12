---
id: "t-20261207-hidden-games-must-end-in-place-before"
title: "[declined] Hidden games must end in place before they are un-hidden (Bingo, PackFive, Imposter)"
status: "Backlog"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 hidden-games"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:12.073Z"
updatedAt: "2026-12-12T01:10:51.488Z"
doneAt: ""
---
## Goal
The day a hidden game is switched on it already follows the same end-of-game rules as the live games.

## Context
Independent review, 2026-12-07. The renderers are unreachable today, and `check:games` skips hidden games, so nothing guards them. `BingoGame.tsx:122`, `PackFive.tsx:183` and the Imposter renderer end on the full-screen result although they reveal answers (Rules 7.3 and 7.4 require ending in place). Connections was fixed on 2026-12-07.

## Scope
In: those three renderers' end of game; make `check:games` also check hidden games (as a warning list).
Out: un-hiding any game (owner decision), their question data.

## Done when
- `npm run check:games` reports hidden games too and all pass.
- Each of the three ends in place with `EndSequence` and `ScorePanel`.
