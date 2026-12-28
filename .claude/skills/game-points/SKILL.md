---
name: game-points
description: Use when the points of a Swish Quest game change or might be wrong somewhere - Stefan names new points ("make Hard 40", "Wordle should pay less", "different points per level"), a change touches a scoring constant, maxPoints or a cap, a new game or level gets points, `check:game-points` fails, or Stefan asks what a game pays and where that is written.
---

# Game points

What a game pays is one number in one file, and everything else follows from it. You change the number, let the rest update,
fix what cannot update by itself, and show Stefan what players see.

The numbers are Stefan's. If he gave none, show him what the game pays now and what each option would do, then ask.

## 1. See what it pays now

`npm run check:game-points -- <game>` prints the scoring and the lines that state it. For a change, first work out and tell him
in one or two lines:
- **Guessing.** What a player earns by answering at random. A two-way choice is right half the time, so a high-paid
  Hard level can pay more for guessing than a lower level pays for knowing.
- **The maximum.** Rule 9.1 aims at 100 to 200 for a perfect game. Points already earned are never recalculated.

He decides; do not argue it twice.

## 2. Change the number

`src/utils/gameScoring.ts` (Who Would Win: `src/utils/whoWouldWinPoints.ts`). Nowhere else.

| Follows by itself | How |
|---|---|
| Rules, instructions, the "How to play" text (`src/configurations/howToPlay.ts`) and search description; "up to N" on the tile, game picker, Ladder and start screen; the line under the level switch; "Correct! +N"; the result's "/ N"; the admin panel's Points fact | computed from the scoring file |
| The server's caps (`backend/trivia/awarding.py`), the list in `docs/games/MASTER_PLAN.md`, the `**Points:**` line of each question-writer guide | `npm run points:sync`. A hook runs it after an Edit or Write of the scoring files; after a change made any other way (sed, a script), run it yourself |
| The automated players (`scripts/ui-check/games/`) | they import the scoring file |

A new text about points is computed too (`${...}` from the scoring file), never typed as a number.

**New points per level:** give the game a `Record<Difficulty, number>`, use `levels(...)` for its `difficulties` in `GameUtils.tsx`, and let the
renderer pay by the level of the question (`PlayOffSeries.tsx`, where online rounds mix levels) or of the run (`pointsPerCorrect`, `TicTacToe.tsx`).
**New game, or a new kind of formula:** add it to `ANSWERS` or `FORMULA` in `scripts/check-game-points.mjs`, and a `**Points:**` line to its guide.

## 3. Fix what is left

`npm run check:game-points` names every line that still disagrees. What cannot update by itself:

- `scripts/test-game-scoring.mjs` states the numbers a second time on purpose: change them by hand.
- `multiplayer_server/src/`: `MAX_SCORE` and the Tic-Tac-Toe duel (`TTT_*_SCORE`, repeated in `TTT_ONLINE`). A relay change is parked for Stefan.
- Sentences whose meaning changes, not only the number ("a full board pays one cell extra").

The check reads numbers next to "points" or "pts" on a line that names the game. It cannot see a number written as a word, in a picture, or
on a line that names no game, so also run `git grep -nw <old number>` and read the hits about this game. If one was missed, make it
computed or add it to the check, so it is found next time.

## 4. Prove it

- `npm run check:game-points`, `npm run test:game-scoring`, the backend tests `trivia.tests.test_awarding` and `trivia.tests.test_score_award`.
- Play it in the browser on every level, all right and some wrong: message, running score, result and the score sent to
  `/trivia/log-session/` agree. Screenshots of the idle screen and the result, phone and desktop.
- Playable online: a mixed round pays each question what it says.

## 5. Ship it in the right order

The dev site uses the production backend. A raised maximum therefore shows on dev but is still cut to the old cap until Stefan
promotes; a promote brings the page and the cap together. Say this when you report.

## Done when

The check and tests pass, he saw the screens, and the report names the old and new points and what waits for his promote.
