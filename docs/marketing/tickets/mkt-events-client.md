---
id: mkt-events-client
title: Send the game events from the frontend
rank: 7
gate: owner
decision: D2
kind: tracking
effect: medium
category: frontend
priority: P2
difficulty: standard
measure: the analyst verifies each event fires where it should (marketing run, verify.json)
after: mkt-events-backend@Done
---
## Goal
The games send the agreed events to the first-party endpoint, so the weekly marketing digest can show activation, games per session, share rate, abandonment and the sign-up funnel. Without the client side the event table stays empty and every growth change is judged blind.

## Context
- The endpoint and the event list come from mkt-events-backend (`POST /api/events/`, batch of up to 20, unknown names and keys dropped). The research's event table with per-event properties: `docs/marketing/research/2026-12-07-analytics-growth-ads.md`, section 2.
- Where things happen: game renderers in `src/Game Renderers/`, the end of game in `src/components/GameResult.tsx`, the landing grid in `src/views/Landpage.tsx`, auth and sign-up flows under `src/components/` and `src/store/`, rooms in the multiplayer client. The existing signed-in activity hook `src/hooks/useActivityTracker.ts` shows how the app already posts in the background.
- Share events (`share_clicked`, `share_landed` from `?s=`) hook into the share helper of mkt-share-daily / mkt-share-all-games when they have shipped; skip them otherwise.

## Scope
- A tiny `track(name, props)` helper: a random `sid` created in memory per tab (a module variable, never written to storage or a cookie), a queue flushed every few seconds and on `pagehide` with `navigator.sendBeacon`, failures dropped silently.
- `ref_class` worked out on the first page of a tab from `document.referrer` (search engines, social sites, same origin, none) and `?s=`; the raw referrer never leaves the browser.
- The calls at each event's place, with the properties listed in the research table; `question_answered` only at milestones (first, middle, last question) to keep volume low.
- A switch: no event is sent when `NEXT_PUBLIC_EVENTS_ENABLED` is not `"1"` (documented in `docs/DEPLOYMENT.md` env list), so the owner decides when collection starts.

## Constraints
- No third-party script, no new storage key, no cookie; the Wordle device id must not be reused (it is justified only for the daily limit).
- Tracking must never delay or break a game: no await on `track`, no error surfaced to the player.
- `docs/GAME_DESIGN_CONSTRAINTS.md` is unaffected (no visible change); if a renderer has to be restructured to find its hook point, stop and ask.

## Done when
- `npm run test:track` passes: a new `scripts/test-track.mjs` run with `node --experimental-strip-types` (the repo's frontend test pattern) covering the in-memory sid, batching, the beacon on pagehide and nothing sent with the switch off.
- With `NEXT_PUBLIC_EVENTS_ENABLED=1` in dev, `node scripts/ui-check/run.mjs --only "GM-SHELL-01" --vp all --mode dev` passes and the run's network log shows `POST /api/events/` requests after a finished game.
- `grep -n "localStorage\|sessionStorage\|document.cookie" src/utils/track.ts` finds nothing (or the helper's actual path).
