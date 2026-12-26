---
id: "t-20261207-difficulty-t4-code-part-question-levels"
title: "Difficulty T4 (code part): question levels in the index for any question game"
status: "Done"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: "team/difficulty-t4-code-part"
commit: "3619679a349a01aa778350b74f3138d546b37534"
model: "opus · medium"
createdAt: "2026-12-07T08:36:30.392Z"
updatedAt: "2026-12-26T10:11:14.187Z"
doneAt: "2026-12-26T10:11:14.187Z"
---
## Goal
Publish each question's level in a `bands` map in the question index, so any question game can deal by level without reading `item[1]`.

## Context
Ticket T4 of `docs/games/DIFFICULTY_PLAN.md`, code part only. Tic-Tac-Toe keeps its level in `item[1]`; Career Path uses `item[1]` as a weight, so a shared reader needs its own field. `docs/DATA_PIPELINE.md` describes the publisher.

## Scope
In: `backend/trivia/questions/runner.py` (`_kept`), `questions/games/tictactoe.py`, `publish_v3.py`, `src/utils/gameData.ts` (`pickQuestion`), `multiplayer_server/src/gameData.js` (accept the field, nothing else), `scripts/test-game-data.mjs`.
Out: `.claude/skills/nba-question-writer/` (the owner's writer session edits its own process), running a publish, labelling or changing any question, any game's switch.

## Constraints
- No publish is run by this card; the change is proven with a dry run and tests.
- No silent fallback: a band below its floor is not offered. A player who picks Easy never receives a Hard board.
- An index without `bands` behaves exactly as today.
- The relay change is read-only acceptance of the new field. If it needs more than that, stop and report: relay changes reach production only through the owner.

## Done when
- A dry-run Tic-Tac-Toe index has a `bands` map with three levels.
- Career Path's `item[1]` weights are unchanged.
- `npm run test:game-data` passes the existing difficulty checks plus two new ones: "bands map wins over item[1]" and "an index without bands deals from all".
