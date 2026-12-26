---
id: "t-20261209-daily-streak-for-guests-too-with-a"
title: "Daily streak for guests too, with a 'still open today' line on the home page"
status: "Done"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-01"
needsOwner: false
paused: false
attempts: 0
branch: "team/daily-streak-for-guests-too"
commit: "aa1dd2cd5426d6da787025592c3863aeb273b653"
model: "owner-approved held card · rebase"
createdAt: "2026-12-09T01:09:26.569Z"
updatedAt: "2026-12-26T10:11:19.252Z"
doneAt: "2026-12-26T10:11:19.252Z"
---
## Goal
A guest who finishes a daily game sees a day counter ("N days in a row") that survives a reload, and on the home page, before Paris midnight, one plain line says today's daily is still open. Daily products keep players with a streak; today a guest, who never signed up, sees none.

## Context
Owner question first: should a guest get a streak at all? It is a sign-up perk today (`src/components/GuestPanel.tsx`: "Daily streaks & rank progress"), and a counter kept in the browser needs a new row in the privacy page's browser-storage table (`src/app/privacy/page.tsx`, the table that lists `nba-mg:wordle-device-id`). Both are his call.

From marketing proposal P-01 (`docs/marketing/proposals.md`): NYT Games, LinkedIn Games, NBA Play and Duolingo all show a streak with a warning before it ends. The signed-in streak lives in `backend/users/models.py` (`streak_days`, `streak_best`, `streak_freezes`, written only by `trivia.awarding`) and reaches the client through `src/store/award.ts`. Daily games and the Paris day: `src/utils/dailyGame.ts` (`parisDateKey`). Home page: `src/views/Landpage.tsx`.

## Scope
In: a guest streak kept on the device (one scoring daily play per Paris day, same rule as the account streak, no freezes); the counter on the daily games' end screen for guests and signed-in players alike, in the existing score area style; the "still open today" line on the home page when today's daily is unplayed and the streak is above 0; the privacy-page row for the new browser key.
Out: the account streak's rules and points, freezes, reminders (web push or email), any change to how points work, merging a guest streak into an account at sign-up (follow-up if he wants it).

## Constraints
- Legal text: the privacy-page row is owner-only (PIPELINE §17); the build stops on hold for him there.
- The end screen must not restate what the board shows (Rule 7.1) and keeps its 30 px top and bottom (Rule 4.5); the counter is one short line, no new card.
- Every browser-storage read and write is wrapped so a blocked storage renders the page without the counter.
- No motion timings retuned; reuse the existing text-swap for the number.

## Done when
- A ui-check scenario: as a guest, finish today's Wordle, reload `/wordle`: the end state shows `1 day in a row`; with the stored day set to yesterday and count 3, finishing today shows `4 days in a row`.
- On `/` as a guest with an unplayed daily and a stored count above 0, a line naming today's daily is visible; after playing it, the line is gone.
- GM-wordle-daily-lock and GM-contexto-* still pass on all 7 viewports.
