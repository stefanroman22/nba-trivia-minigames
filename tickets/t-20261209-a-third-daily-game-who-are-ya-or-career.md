---
id: "t-20261209-a-third-daily-game-who-are-ya-or-career"
title: "A third daily game: Who Are Ya or Career Path, one mystery per Paris day"
status: "In progress"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-02"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: "opus · medium"
createdAt: "2026-12-09T01:09:28.968Z"
updatedAt: "2026-12-23T14:33:17.443Z"
doneAt: ""
---
## Goal
A returning player has a third once-a-day puzzle that is not a word game: a daily player guesser (Who Are Ya) or a daily Career Path, the same mystery for everyone each Paris day, picked from questions already live.

## Context
Owner question first: which game becomes the third daily (Who Are Ya or Career Path), and may it draw from the live pool without a separate daily list? A daily locks one play a day, which changes how that game is played, so it is a product decision.

From marketing proposal P-02 (`docs/marketing/proposals.md`): NBA Play runs six dailies, Poeltl and RenderFoot lead with a daily player guesser, Immaculate Grid and HoopGrids with a daily grid. Swish Quest has two dailies, Wordle and Contexto, both word games. `docs/games/MASTER_PLAN.md` rates the attribute-feedback guesser the second most wanted format. Existing pieces: `src/utils/dailyGame.ts` (Paris day, seeded pick; `DAILY_EXCLUDED_IDS` keeps locked dailies out of "today's game"), the server gate `DailyPlay` in `backend/trivia/models.py` (one play per identity per game per day, already game-keyed), and the Wordle/Contexto lock UI.

## Scope
In: a daily mode for the chosen game: a deterministic pick per Paris day from the live pool, the one-play-a-day server gate, the lock state on the landing card and side panel matching Wordle's, the game added to `DAILY_EXCLUDED_IDS`.
Out: new questions (question writer only, in a session he starts), points scales, the unlimited mode of the same game (it stays as it is, beside the daily, unless he says otherwise).

## Constraints
- Question data: the pick reads the published pool and writes nothing to it. If the pool is too small for a year without repeats, stop and report the count instead of generating anything.
- The daily's lock and the card's "played today" state follow the existing Wordle pattern exactly (consistency, and a played daily is not clickable).
- The gate touches backend views and possibly a migration (owner-only surfaces, PIPELINE §17): expect a hold.

## Done when
- A unit test: the pick for a given Paris date is the same on two calls and differs on the next day; `node scripts/test-daily-game.mjs` passes.
- A ui-check `daily-lock` scenario for the chosen game: finish, close, reload: no Play button, the landing card and rail item show the played state.
- `python manage.py test trivia` passes, including a second play on the same day refused by the server.
