---
id: "t-20261209-bring-nba-grid-back-with-a-rarity-score"
title: "Bring NBA Grid back with a rarity score"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "marketing proposal P-06"
needsOwner: false
paused: false
attempts: 0
branch: "team/bring-nba-grid-back-with-a"
commit: "93504e1480f8dd9bd6657a85de2b50dcb71952b3"
model: "opus · medium"
createdAt: "2026-12-09T01:09:31.173Z"
updatedAt: "2026-12-26T10:11:20.697Z"
doneAt: "2026-12-26T10:11:20.697Z"
---
## Goal
NBA Grid (the 3x3 criteria grid) is playable again, fits today's shell rules, and shows how rare each pick was plus a total rarity score, because the grid is the best-known format in NBA trivia.

## Context
Owner question first: why is NBA Grid hidden, and should it come back? The repository does not say why it was hidden. If the reason is a quality or data problem, that answer replaces this ticket.

From marketing proposal P-06 (`docs/marketing/proposals.md`). `docs/games/MASTER_PLAN.md` W2-1: built 2026-07-06, "#1 market demand"; Immaculate Grid, HoopGrids and RenderFoot run daily grids with a rarity total. Renderer `src/Game Renderers/NbaGrid.tsx`, criteria `src/utils/criteria.ts`, rarity from the guess log (`backend/trivia/awarding.py`, `admin_api.py`). A game's visibility is its `is_active` row, switched from the admin page.

## Scope
In: bring `NbaGrid.tsx` up to the current shell rules (end in place with `EndSequence` and `ScorePanel`, Rules 4.5, 5.1, 6.3, 7.1, 7.3), the per-square rarity and a total in the end state, a ui-check adapter so `check:games` and the GM- suite cover it.
Out: switching the game on (he does that in admin), new boards or criteria (question data), a daily grid (a separate decision), points scales.

## Constraints
- Question data stays as it is; if the live boards are too few or wrong, stop and report rather than edit them.
- No new styles where the shell already has a component; rarity reads as plain text in the existing score area.

## Done when
- `npm run check:games` lists nba-grid and passes.
- `node scripts/ui-check/run.mjs --only "GM-nba-grid-perfect,GM-nba-grid-wrong" --vp all --mode dev` passes with the game switched on in dev.
- At the end of a game each square shows a percentage and the score area shows one total.
