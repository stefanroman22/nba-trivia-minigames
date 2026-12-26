---
id: "t-20261213-online-play-relay-dead-room-after"
title: "Online play relay: dead room after restart, Imposter double finalize, idle draw points"
status: "Done"
priority: "P2"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "owner agent 2026-12-13 (split from t-20261207-online-play-follow-ups-from-the-2026-12)"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-play-relay-dead-room"
commit: "d6df2db647a695cfab71c4c4d571fbfd1c0ececf"
model: "opus · high"
createdAt: "2026-12-13T01:10:13.465Z"
updatedAt: "2026-12-26T10:11:22.287Z"
doneAt: "2026-12-26T10:11:22.287Z"
---
## Goal
Online play stops losing or double-counting rounds: a waiting player whose room died after a relay restart is told so, an Imposter round is finalized once, and an online Tic-Tac-Toe draw that came only from idle turns pays what Stefan decides.

## Context
Split by the owner agent on 2026-12-13 from `t-20261207-online-play-follow-ups-from-the-2026-12` (site review 2026-12-07); that card keeps the client-only items. These three need the relay (`multiplayer_server/src/`), which reaches production only through Stefan, and one needs his points decision.
- S-07: after a relay restart, a player who only waits stays in a room that no longer exists. The relay already answers `roomLeft` to a room event for an unknown room; the client should also send its room code with `identify` (`src/context/MultiplayerContext.tsx`) so the relay can answer at reconnect (`multiplayer_server/src/index.js`).
- Imposter: when the last two answers arrive in the same tick, `finalizeImposter` in `multiplayer_server/src/turnGames.js` can run twice.
- Tic-Tac-Toe online: a game that ends as a draw by idle turns pays both players 180 points today.

## Scope
In: `multiplayer_server/src/index.js`, `multiplayer_server/src/turnGames.js`, `src/context/MultiplayerContext.tsx`, `multiplayer_server/test/`, `docs/constraints/MULTIPLAYER_CONSTRAINTS.md`.
Out: the client-only items of the parent card, matchmaking, any other game's points.

## Constraints
- Waits for Stefan's answer on the idle draw before it is built (needsOwner). Build the draw rule exactly as he answers.
- No change to existing events or payload shapes; new fields only.
- A relay change is held for Stefan at review by design.

## Done when
- A test in `multiplayer_server/test/`: a socket that identifies with a room code the relay does not know receives `roomLeft`.
- A test: two final Imposter answers in the same tick finalize the round once (one result event, one award).
- A test: an online Tic-Tac-Toe draw reached only through idle turns pays what Stefan decided; a played-out draw still pays as today.
- `npm test` in `multiplayer_server/` passes.
