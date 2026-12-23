---
id: "t-20261215-marketing-share-result-on-every-game-s"
title: "[marketing] \"Share result\" on every game's end screen"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "marketing fp:[mkt-share-all-games] run:20261215-0516-mkt"
needsOwner: false
paused: false
attempts: 0
branch: "team/marketing-share-result-on"
commit: "57e20a8f10b576c28dc33572882aac50457189e6"
model: "sonnet · medium"
createdAt: "2026-12-15T05:17:16.959Z"
updatedAt: "2026-12-23T12:42:12.510Z"
doneAt: "2026-12-23T12:42:12.510Z"
---
## Goal
Every visible game ends with the same spoiler-free "Share result" action the daily games got, so any finished game can bring a friend back to that game. One share pattern across the app keeps the end screen consistent and multiplies the chances that a result lands in a group chat.

## Context
- Builds on mkt-share-daily: its share helper and button are the pattern; reuse them, do not fork them.
- The games are listed in `src/utils/GameUtils.tsx`; renderers are in `src/Game Renderers/`; the end of game is `src/components/GameResult.tsx` for most of them. Hidden or coming-soon games are out of scope.
- Format (owner decision D5): score line (for example "7/10") plus a short emoji bar of correct and wrong answers, the game name and `https://swishquest.com/<game>?s=<game>`. No question text, no answer, no player name.

- Filed by the marketing team (run 20261215-0516-mkt) from `docs/marketing/tickets/mkt-share-all-games.md`. Expected effect: high; measured by plays per game and new players 28 days after ship vs the 28 before (product digest); share rate per game once the event table is live.

## Scope
- A text builder per game family where the result shape differs (score games, grid games, guess-the-player games), in the shared helper.
- The Share result button on every visible game's end-of-game panel, placed exactly as in the daily games.
- Cases per builder in `scripts/test-share-text.mjs` (from mkt-share-daily): no answer, question or player name in the text.

## Constraints
- `docs/GAME_DESIGN_CONSTRAINTS.md` sections 7 and 8.1 are mandatory reading; the panel layout must not change on any of the 7 viewports beyond the added button.
- No tracking call here; no new dependency; canonical URLs unchanged.
- Multiplayer results (rooms) are out of scope: the room invite is its own share.

## Done when
- `npm run test:share-text` passes with a case per visible game.
- `node scripts/ui-check/run.mjs --only "GM-SHELL-01" --vp all --mode dev` still passes, and a new `GM-SHARE-ALL` scenario (added to `scripts/ui-check/CHECKS.md`) that finishes each visible game and reads the clipboard text passes with `--vp all --mode dev`.
