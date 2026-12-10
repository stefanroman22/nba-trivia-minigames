---
id: "t-20261207-owner-feel-tic-tac-toe-reveal-timing"
title: "[owner · feel] Tic-Tac-Toe reveal timing differs from Rule 7.2"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 A-24"
needsOwner: false
paused: false
attempts: 0
branch: "team/owner-feel-tic-tac-toe-reveal"
commit: "342381eb721f31a38e3c0593d82fb2e0b41f93ee"
model: "opus · medium"
createdAt: "2026-12-07T08:36:03.544Z"
updatedAt: "2026-12-10T10:07:14.646Z"
doneAt: "2026-12-10T10:07:14.646Z"
---
## Goal
Decide whether the Tic-Tac-Toe end reveal keeps its own pace or follows the pace every other game uses.

## Context
Independent review, 2026-12-07. `src/Game Renderers/TicTacToe.tsx:72-73` reveals at 500 ms / 380 ms; Rule 7.2 of `docs/GAME_DESIGN_CONSTRAINTS.md` gives 300 ms / 260 ms. Nothing was changed: durations are an owner feel decision (2026-10-07).

## Scope
In: those two values or the rule's wording. Out: any other timing.

## Done when
- The owner has played both and picked one; the code and Rule 7.2 say the same thing.
