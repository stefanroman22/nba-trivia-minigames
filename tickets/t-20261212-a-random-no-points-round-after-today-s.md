---
id: "t-20261212-a-random-no-points-round-after-today-s"
title: "A random no-points round after today's Wordle or Contexto is finished"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-04"
needsOwner: true
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-12T01:10:32.386Z"
updatedAt: "2026-12-12T01:10:32.386Z"
doneAt: ""
---
## Goal
A player who has finished today's Wordle or Contexto can keep playing: one button in the finished game starts a random round that earns no points, so the visit does not end after one puzzle.

## Context
Owner question first: is an extra, no-points random round after the daily a direction he wants? It is a new mode and it pulls against the one-a-day scarcity of the dailies and his rule that a played daily is not clickable (landing card and side panel, 2026-10-07).

From marketing proposal P-04 (`docs/marketing/proposals.md`): RenderFoot offers an unlimited mode after both its NBA dailies; `docs/games/MASTER_PLAN.md` notes the "unlimited" clone economy around the NBA player guesser. Existing pieces: the daily lock (`backend/trivia/wordle_daily.py`, `DAILY_GAMES`, one play per identity per game per Paris day), the multiplayer Wordle round that already draws a fresh random word (`get_wordle` in `backend/trivia/views.py`), the renderers `src/Game Renderers/Wordle.tsx` and `Contexto.tsx`, and `src/utils/dailyGame.ts`.

## Scope
In: after the daily is finished, one neutral secondary button in the game's end state ("Play a random round") that starts a random round in the same shell; the random round's result screen says it earns no points.
Out: the landing card and side panel (a played daily stays not clickable there), points, streaks, the daily pick itself, any new words or questions.

## Constraints
- A random round never awards points or counts toward a streak or the leaderboard (no leaderboard farming).
- It never draws today's daily answer, and it reads the published pools only: no question data is written.
- One button, neutral style (one accent colour rule), reusing the existing end-of-game components (`EndSequence`, `ScorePanel`); 30 px top and bottom in every state (Rule 4.5).
- Prefer the existing `wordle/` endpoint and the Contexto question store (`src/utils/questions.ts` `fetchQuestion`): a new route in `backend/trivia/urls.py` is an owner-only surface and would hold the card.

## Done when
- As a guest at 390x844: finish today's Wordle, the end state shows the random-round button; click it, a new board opens with a word that is not today's; finishing it changes no points (`/get-users/` and the profile unchanged) and the landing card still shows the played state.
- The same for Contexto.
- `npm run check:games` and the ui-check games suite pass on all 7 viewports.
