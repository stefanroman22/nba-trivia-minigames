---
id: "t-20261207-daily-games-a-reload-must-not-cost-the"
title: "Daily games: a reload must not cost the player the day (Wordle, Contexto)"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 A-05 C-03"
needsOwner: false
paused: false
attempts: 0
branch: "team/daily-games-a-reload-must-not"
commit: "26c6fd618481a2c4ca1e706a3eb97cd3f1b1bd21"
model: "sonnet · medium"
createdAt: "2026-12-07T08:35:59.661Z"
updatedAt: "2026-12-26T10:11:09.507Z"
doneAt: "2026-12-26T10:11:09.507Z"
---
## Goal
A player who reloads the page, loses connection or closes the tab in the middle of today's Wordle or Contexto can come back and finish the same game, instead of finding the day already used.

## Context
Independent review, 2026-12-07. The daily play is recorded on the server when the player presses Play (`src/utils/wordleDaily.ts:111-118, 138-164` → `backend/trivia/views.py:236-251`), before the first guess. The board lives only in React state, so a reload shows "already played" with nothing to resume. An interim warning before leaving a running daily game was added on 2026-12-07; this card is the real fix.

## Scope
In: Wordle and Contexto solo. Save `{day, qid, guesses}` in localStorage after each guess; on load, when the day is locked and a saved unfinished board for that day exists, resume it in place.
Out: online games, the once-a-day rule on the server, other games.

## Constraints
- The saved board must be tied to the day the server returned (the `day` field of daily-play), never a day computed on the device.
- A finished game must not be resumable for more points.
- No new screen: the game resumes in the normal playing layout (Rule 5.1: nothing animates that did not change).

## Done when
- `/wordle` at 390x844: make two guesses, reload: the two rows are there and the game continues; finishing awards points once.
- Same on `/contexto`.
- After finishing, reload shows the normal "played today" state, not a resumable board.
- A unit test covers save, resume and the finished case.
