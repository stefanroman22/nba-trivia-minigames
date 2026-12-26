---
id: "t-20261207-difficulty-t1-record-the-level-of-every"
title: "Difficulty T1: record the level of every finished game"
status: "Done"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: "team/difficulty-t1-record-the"
commit: "209403f9a520c496011d34b9c9a60f8907e2275c"
model: "sonnet · medium"
createdAt: "2026-12-07T08:36:34.512Z"
updatedAt: "2026-12-26T10:11:16.082Z"
doneAt: "2026-12-26T10:11:16.082Z"
---
## Goal
Store which level each game was played on, so adoption and score per level can be measured before points per level are decided.

## Context
Ticket T1 of `docs/games/DIFFICULTY_PLAN.md`. `GameSession` has no difficulty field. The site-review fixes of 2026-12-07 already added trivia migration `0020_gamesession_play_day_and_more`, so this migration is the next number after whatever is on `dev` when the card is built. This card contains a migration, so the owner review holds it for Stefan: that is expected.

## Scope
In: `backend/trivia/models.py`, one new migration, `backend/trivia/views.py` (`log_session`, `multiplayer_result`), `src/views/MiniGame.tsx` (the `awardPoints` request body), backend tests.
Out: points, caps and multipliers (T3), any UI, the relay's own payloads.

## Constraints
- Accepted values: `easy`, `medium`, `hard`. Anything else is stored as an empty string, never an error.
- A game without levels sends no field; the server stores an empty string.
- Points awarded do not change in this card.

## Done when
- `manage.py migrate` applies cleanly on a fresh database and on one at the current `dev` head.
- A test posts `difficulty: "hard"` to `log-session` and finds it on the `GameSession`; `"extreme"` is stored as `""`; a post without the field stores `""`.
- `GM-tictactoe-perfect` sees `difficulty` in the `log-session` request body.
- `cd backend && python manage.py test trivia users` passes.
