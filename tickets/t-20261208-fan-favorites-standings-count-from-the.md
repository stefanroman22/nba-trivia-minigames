---
id: "t-20261208-fan-favorites-standings-count-from-the"
title: "Fan Favorites standings: count from the anonymous roll-ups, not raw answers"
status: "Done"
priority: "P1"
category: "backend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "team/fan-favorites-standings-count"
commit: "d7b7589231bdfb392773ef95d277a3b2e2443a8e"
model: "sonnet · medium"
createdAt: "2026-12-08T07:58:39.767Z"
updatedAt: "2026-12-23T12:34:57.419Z"
doneAt: "2026-12-23T12:34:57.419Z"
---
## Goal
Fan Favorites live standings are counted from the anonymous roll-ups, not from raw answer rows, so the 30-day answer retention can run again without shrinking, freezing or resetting any Fan Favorites board, and the breakdown of which correct answer players gave is kept for as long as the question exists.

## Context
The owner, answering the inbox item about restarting the 30-day answer clean-up:

```
Yes but fix Fan Favorites first
```

Today `backend/trivia/utils/fan_favorites.py` `live_standings()` counts raw `GuessLog` rows (`game="fan-favorites"`, `correct=True`) per answer and switches a board from its seed counts to live counts at `LIVE_STANDINGS_MIN_GUESSES = 500`; `build_pools_from_db` calls it (`refresh_live_standings`, `live_standings`). `prune_personal_data` (`backend/users/retention.py`, `GUESS_LOG_DAYS = 30`) deletes raw `GuessLog` rows older than 30 days up to the roll-up watermark. The roll-ups (`backend/trivia/questions/rollup.py`) keep `QuestionStats` (attempts/correct per question per day) and `WrongAnswerStats` (per wrong answer), so no per-answer count of *correct* answers survives a prune: once the clean-up runs, a board would only see the last 30 days and the per-answer split would be lost for good.

The pattern to follow is `backend/trivia/games/who_would_win.py` `tally()`: counts already folded into a roll-up table, plus raw rows above the `guess_log` `RollupWatermark`, so nothing is counted twice or lost.

## Scope
In: the roll-up (`backend/trivia/questions/rollup.py`) folds Fan Favorites correct answers into an anonymous per-question, per-answer count kept forever (a new table, or an existing one if it fits without changing its meaning); `live_standings()` reads roll-up counts plus raw rows above the watermark; tests in `backend/trivia/tests/` (`test_rollup.py` and the Fan Favorites tests).
Out: the scheduling of `rollup_answers` / `prune_personal_data` (a separate ticket that waits on this one), the Fan Favorites UI, the question data, `LIVE_STANDINGS_MIN_GUESSES`.

## Constraints
- A new table is a migration, an owner-only surface: the change is held for the owner at review; it reaches production only when he promotes.
- The new counts are anonymous (no user id), like `QuestionStats` and `WrongAnswerStats`, so they may be kept forever under the record of processing.
- Do not run `rollup_answers` or `prune_personal_data` against production: no answer row may be deleted before this ships.

## Done when
- `cd backend && python manage.py test trivia.tests.test_rollup` passes, including a new test: Fan Favorites correct answers that were rolled up and then pruned from `GuessLog` still count in `live_standings()`, and a raw row above the watermark is counted once.
- A test shows `live_standings()` gives the same result before and after `rollup_answers` followed by `prune_personal_data` on the same data.
- `cd backend && python manage.py test` passes.
