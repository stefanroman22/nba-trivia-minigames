---
id: "t-20261222-privacy-page-list-the-browser-storage"
title: "[declined] Privacy page: list the browser storage that keeps an unfinished daily game (already on dev)"
status: "Backlog"
priority: "P1"
category: "frontend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-22T07:39:18.935Z"
updatedAt: "2026-12-25T01:08:56.524Z"
doneAt: ""
---
## Goal
The privacy page lists the browser storage that keeps an unfinished daily game, because the site now stores it.

## Context
The owner approved "Daily games: a reload must not cost the player the day" on 2026-12-22 (`Ship it`). That branch stores today's board in the browser under `nba-mg:daily-board:…` and does not touch `src/app/privacy/page.tsx`. The hold recommended adding the row to the same card. He also said, on another privacy card: "Ship the version that describes current status of app".

## Scope
In: one row in the storage table: what is stored (today's unfinished Wordle or LeContexto board), why (finish the game after a reload or a lost connection), how long (until the game ends or the day changes).
Out: any other privacy text; a version bump.

## Constraints
- Three other approved branches edit this page: `review/owner-legal-privacy-page-says`, `review/performance-player-index-out`, `review/marketing-privacy-policy-and`. Build on `dev` as it is then and keep their rows.
- It must reach production together with the daily resume, or before it.

## Done when
- `route: /privacy`, `selector: main`, `expect: text "daily"` in the storage table; `grep -n "daily-board" src/app/privacy/page.tsx` finds the row.
