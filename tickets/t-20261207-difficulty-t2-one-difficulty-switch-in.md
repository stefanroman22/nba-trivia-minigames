---
id: "t-20261207-difficulty-t2-one-difficulty-switch-in"
title: "Difficulty T2: one difficulty switch in the game shell (pilot on Tic-Tac-Toe)"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: "team/difficulty-t2-one-difficulty"
commit: "d3933ed74adc3879b75ceca7e27fc80179adfcba"
model: "opus · medium · plan sonnet"
createdAt: "2026-12-07T08:36:36.545Z"
updatedAt: "2026-12-09T02:28:41.481Z"
doneAt: "2026-12-09T02:28:41.481Z"
---
## Goal
Move the Easy / Medium / Hard switch out of Tic-Tac-Toe into the shared game shell, so every later game gets the same control. Tic-Tac-Toe must look and behave exactly as it does today.

## Context
Only Tic-Tac-Toe has difficulty today and its switch is wired by hand. `docs/games/DIFFICULTY_PLAN.md` (sections "Shared implementation" and "Owner-agent review") is the design; this is ticket T2 and the pilot for the rest. `docs/GAME_DESIGN_CONSTRAINTS.md` is mandatory reading; Rule 2.1 gets the new rule in the same change.

## Scope
In: new `src/components/DifficultySwitch.tsx`, `src/hooks/useDifficulty.ts`, `src/views/MiniGame.tsx`, `src/styles/MiniGame.css`, `docs/GAME_DESIGN_CONSTRAINTS.md` Rule 2.1.
Out: points per level (T3, waits for the owner), any other game's levels, question data, the relay, `src/motion/tokens.ts`.

## Constraints
- The switch always shows the same three options: Easy, Medium, Hard. Never two, never a game-specific label. Default Medium.
- Hidden in a friend room, on a game without `difficulties`, and while a daily game is locked.
- On reload with Hard saved, the first painted frame already shows Hard: no slide, no flash.
- Picking a level moves nothing else on the idle screen.

## Done when
- Tic-Tac-Toe idle screen is pixel-equal to today at 360x640 and 390x844 with the switch present and Play fully visible (screenshots attached).
- A reload with Hard saved paints Hard in the first frame (rAF probe).
- No switch on a game without `difficulties`, in a friend room, or on a locked daily game.
- `node scripts/ui-check/run.mjs --only "G-LAYOUT-01,G-A11Y-01,GM-SHELL-01,GM-tictactoe-perfect" --vp all --mode dev` passes on all 7 viewports.
- Rule 2.1 in `docs/GAME_DESIGN_CONSTRAINTS.md` describes the switch.
