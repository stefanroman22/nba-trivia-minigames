---
id: "t-20261209-marketing-spoiler-free-share-result-on"
title: "[marketing] Spoiler-free \"Share result\" on the daily Wordle and Contexto"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "marketing fp:[mkt-share-daily] run:20261209-2330-mkt"
needsOwner: false
paused: false
attempts: 0
branch: "team/marketing-spoiler-free-share"
commit: "6d78cc836d7f579f488189c3b61bfb0da3a95555"
model: "sonnet · medium"
createdAt: "2026-12-09T23:33:26.634Z"
updatedAt: "2026-12-10T09:56:30.070Z"
doneAt: "2026-12-10T09:56:30.070Z"
---
## Goal
A player who finishes today's Wordle or Contexto can share a spoiler-free result with one tap, and the link in it brings a friend to the same daily game. Daily games grow through group chats, where the shared grid is the advert; today no visible game can share anything, so every finished daily game ends without a way to tell anyone.

## Context
- Only the hidden SuperDraft has a share action (`shareText` / `copyShare` in `src/Game Renderers/SuperDraft.tsx`); reuse its approach where it fits, not its text.
- The daily games: `src/Game Renderers/Wordle.tsx` and `src/Game Renderers/Contexto.tsx`, one play per Paris day, gated by the server (`src/utils/wordleDaily.ts`). The end of game is the shared `src/components/GameResult.tsx` (Wordle and Contexto have no Play again).
- The approved format (owner decision D5 in `docs/marketing/decisions.json`): a result text with no answer in it (Wordle: the emoji grid of hits, near-misses and misses per guess; Contexto: the number of guesses and a short emoji bar of closeness), the game name, the Paris date or day number, and the link `https://swishquest.com/<game>?s=<game>`.
- `?s=<game>` only marks that a visitor came from a share. The canonical URL of every page stays without parameters (`src/app/<route>/page.tsx` metadata already sets it; check it still does).
- Background: `docs/marketing/research/2026-12-07-analytics-growth-ads.md`, section 4.

- Filed by the marketing team (run 20261209-2330-mkt) from `docs/marketing/tickets/mkt-share-daily.md`. Expected effect: high; measured by plays and new players of /wordle and /contexto 28 days after ship vs the 28 before (product digest); share_clicked and share_landed once the event table is live.

## Scope
- A small shared share helper (text builder per game plus the share action): `navigator.share` where it exists (phones), otherwise copy to the clipboard with a visible "Copied" confirmation that matches the app's existing feedback style.
- A "Share result" button on the end-of-game panel of Wordle and Contexto only, placed per `docs/GAME_DESIGN_CONSTRAINTS.md` (read section 7, end of game, and 8.1, shared components, before touching the panel).
- On arrival with `?s=`, remove the parameter from the address bar without a reload (`history.replaceState`), so a copied URL stays clean. No storage, no cookie, no request.
- Tests of the text builders in the repo's frontend test pattern (`scripts/test-*.mjs` with `node --experimental-strip-types`, wired as an npm `test:` script): the text never contains the answer, today's word or the target player.
- Out of scope: other games (mkt-share-all-games), images or share cards rendered as pictures, any tracking call (the event ticket adds `share_clicked` later).

## Constraints
- The share text must not reveal the answer in any form (letters, name, hint). A player who reads it before playing learns nothing.
- No third-party share widget or script; no new dependency.
- The canonical link tag and the sitemap stay unchanged.
- Shared shell rules of `docs/GAME_DESIGN_CONSTRAINTS.md` apply; the button must not move the result panel's other buttons on any of the 7 viewports.
- Stop and ask if the approved format cannot be built as written (for example a share sheet limit): do not invent a different format.

## Done when
- `npm run test:share-text` passes: a new `scripts/test-share-text.mjs` run with `node --experimental-strip-types` (the repo's pattern, like `test:daily-countdown`), including a case that fails if the answer appears in the text.
- A ui-check scenario per game (new ids, e.g. `GM-wordle-share` and `GM-contexto-share`, added to `scripts/ui-check/CHECKS.md`) finishes the daily game, presses Share result and reads the clipboard text; `node scripts/ui-check/run.mjs --only "GM-wordle-share,GM-contexto-share" --vp all --mode dev` passes.
- Opening `/wordle?s=wordle` shows the game and the address bar ends at `/wordle`; the page's canonical link is `https://swishquest.com/wordle`.
