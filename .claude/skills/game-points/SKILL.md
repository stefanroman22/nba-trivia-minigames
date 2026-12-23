---
name: game-points
description: Use when the points of a Swish Quest game change or might be wrong somewhere - Stefan names new points ("make Hard 40", "Wordle should pay less", "different points per level"), a change touches a scoring constant, maxPoints or a cap, a new game or level gets points, `check:game-points` fails, or Stefan asks what a game pays and where that is written.
---

# Game points

What a game pays is written in about ten places: the code that counts it, the server that caps it, the texts players read, the
admin panel, the tests and the guides. You end with every one of them saying the same, and Stefan having seen what players see.

The numbers are Stefan's. If he gave none, show him what the game pays now and what each option would do, then ask.

## 1. See what it pays now

`npm run check:game-points -- <game>` prints the scoring and the guides that state it. For a change, first work out and tell him in one or
two lines:
- **Guessing.** What a player earns by answering at random. A two-way choice is right half the time, so a high-paid
  Hard level can pay more for guessing than a lower level pays for knowing.
- **The maximum.** Rule 9.1 aims at 100 to 200 for a perfect game. Points already earned are never recalculated.

He decides; do not argue it twice.

## 2. Change the source

| What | Where |
|---|---|
| Points per right answer, formulas, points per level | `src/utils/gameScoring.ts` (Who Would Win: `whoWouldWinPoints.ts`). A plain fixed number per answer: `pointsPerCorrect` in `src/utils/GameUtils.tsx` |
| The most a game pays | `maxPoints` in `GameUtils.tsx`: computed from the constants, or equal to them |
| Different points per level | `points` on each entry of `difficulties`; the renderer pays by the level of the question, as `PlayOffSeries.tsx` does, so online rounds with mixed levels stay right |

These follow by themselves: the tile, the game picker, the Ladder's "How points work", the idle chip and the line under the level switch, the
"Correct! +N" message, the result's "/ N", and the admin panel's Points fact (`src/utils/gameContext.ts`).

## 3. Change the copies

`npm run check:game-points` names each one that is now wrong, with its file and line:

| Place | Why it matters |
|---|---|
| `backend/trivia/awarding.py` `GAME_MAX_POINTS` (online Wordle: `MATCH_MAX_POINTS`) and `trivia/tests/` | the server cuts every score to it; too low and the player sees points he never gets |
| `rules`, `instruction`, `seoDescription` in `GameUtils.tsx` | what players and search engines read; a level's points are written "40 on Hard" |
| `multiplayer_server/src/index.js` `MAX_SCORE`, `turnGames.js` `TTT_*_SCORE` | the online cap and the Tic-Tac-Toe duel. A relay change is parked for Stefan |
| `docs/games/MASTER_PLAN.md`, the deviations table of `docs/GAME_DESIGN_CONSTRAINTS.md` | the game list, and games that differ from rule 9.1 |
| `nba-question-writer/references/games/<game>.md`, `references/difficulty/<game>.md` | what the other skills believe |
| `scripts/ui-check/games/<game>.mjs`, `scripts/test-game-scoring.mjs` | the automated players expect the old score |

The check reads numbers next to "points" or "pts" on a line that names the game. It cannot see a number written as a word, in a picture, or
on a line that names no game, so also run `git grep -nw <old number>` and read the hits about this game. Text about the scoring
that is found missing here gets a line in the check, so it is found next time.

A new game, or one that changes from a fixed number to a formula, is added to `ANSWERS` or `FORMULA` in `scripts/check-game-points.mjs`.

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
