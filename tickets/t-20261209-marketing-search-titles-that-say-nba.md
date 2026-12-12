---
id: "t-20261209-marketing-search-titles-that-say-nba"
title: "[marketing] Search titles that say \"NBA quiz\" for Guess the MVP and Career Path"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "trivial"
target: "dev"
source: "marketing fp:[mkt-search-titles] run:20261209-2330-mkt"
needsOwner: false
paused: false
attempts: 0
branch: "team/marketing-search-titles-that"
commit: "a03aee9c5807744015290801c477d9ff9cb17239"
model: "sonnet · medium"
createdAt: "2026-12-09T23:33:28.473Z"
updatedAt: "2026-12-12T09:58:37.452Z"
doneAt: "2026-12-12T09:58:37.452Z"
---
## Goal
People who search for a quiz about NBA MVPs or about player career paths see Guess the MVP and Career Path on the first page of Google, but almost none of them click: the result's title names the game the way the site does, not the way they search. A search title that starts with the phrase they typed turns impressions the site already earns into players, with no new content and no change to the game itself.

## Context
- Evidence (private, kept in the marketing run): both pages are shown on Google's first page and get far fewer clicks per view than the site's other game pages; the queries behind them use "NBA" and "quiz" or "game", which the current titles lack. Pages whose title starts with the searched phrase (Tic-Tac-Toe, Who Are Ya) earn several times the click rate.
- Titles today come from the game's visible name: `generateMetadata` in `src/app/[game]/page.tsx` returns `title: entry.name`, and the root layout's template (`src/app/layout.tsx`, `title.template`) appends ` | Swish Quest`. Open Graph and Twitter titles are built in the same function from `entry.name`.
- Game entries: `src/utils/GameUtils.tsx` (`id: "guess-mvps"` and `id: "career-path"`, each with its visible `name`); the entry type is in `src/types/types.tsx` (`seoDescription?: string` is the precedent for a search-only field).
- Target phrases are the public keyword map, `scripts/seo/keyword-map.json`: the `primary` phrase of `/guess-mvps` and of `/career-path`. Rules: `scripts/seo/CHECKS.md` OP-01 and OP-02; suggested titles in `docs/seo/onpage-guide.md`, Area 2 (adjust the MVP one: the game covers several awards, not only the MVP).

- Filed by the marketing team (run 20261209-2330-mkt) from `docs/marketing/tickets/mkt-search-titles.md`. Expected effect: medium; measured by clicks and click-through rate of /guess-mvps and /career-path in Search Console, 28 days after ship vs the 28 before.

## Scope
- An optional `seoTitle` field on the game entry type, used by `generateMetadata` for the page title and the Open Graph and Twitter titles when present; `entry.name` stays the fallback, so every other page renders exactly as today.
- Set `seoTitle` for `guess-mvps` and `career-path` only, each starting with its primary phrase from the keyword map, accurate to the game, 30 to 60 characters including the ` | Swish Quest` suffix, followed by a short accurate tail such as "Guess the Award Winners" or "Guess the Player".
- Out of scope: the visible game names, the H1 and the game cards (a product naming change is the owner's), the meta descriptions, other pages, the keyword map.

## Constraints
- The visible name of each game stays as it is everywhere in the app, including the H1, the home page cards and the end screen.
- No keyword stuffing: one phrase, brand once at the end, no repeated words.
- The canonical URL, the sitemap and the JSON-LD stay unchanged.
- If OP-02 cannot pass without touching the visible name, stop and ask rather than renaming the game.

## Done when
- `npm run check:seo` passes.
- `node scripts/seo/onpage.mjs --site http://localhost:5173 --as https://swishquest.com --run-dir .team/onpage-titles` reports no OP-02 failure for `/guess-mvps` or `/career-path` (dev server running).
- The served HTML of `/guess-mvps` and `/career-path` has a `<title>` that starts with its keyword-map primary phrase (case aside) and ends with `| Swish Quest`, and `/tictactoe` keeps its current title.
