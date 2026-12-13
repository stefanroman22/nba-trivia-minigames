---
id: "t-20261207-online-play-follow-ups-from-the-2026-12"
title: "Online play follow-ups from the 2026-12-07 review (batch)"
status: "Done"
priority: "P2"
category: "multiplayer"
difficulty: "standard"
target: "dev"
source: "site-review 2026-12-07 followups"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-play-follow-ups-from"
commit: "875670c552f3db7508b0e387ec2f0a796a638d6d"
model: "sonnet · medium (opus for shell/GuessMvps steps)"
createdAt: "2026-12-07T08:36:41.029Z"
updatedAt: "2026-12-13T03:10:21.041Z"
doneAt: "2026-12-13T03:10:21.041Z"
---
## Goal

Close what the relay and client fixes of 2026-12-07 left open in online play.

## Context

The relay fixes are on the session branch (`relay: site review fixes`). Relay changes reach production only through an owner-merged PR to main, so the relay lines of this card will be held for the owner.

## Scope

- S-07, client half: after a relay restart, a player who only waits (does nothing) stays in a room that no longer exists. The relay now answers `roomLeft` to any room event for an unknown room; the client should also send its room code with `identify` so the relay can answer at reconnect. Files: `src/context/MultiplayerContext.tsx`, `multiplayer_server/src/index.js`.
- Imposter: when the last two answers arrive in the same tick, the round can be finalized twice (`multiplayer_server/src/turnGames.js`). Guard the finalize.
- Tic-Tac-Toe online: a game that ends as a draw by idle turns still pays both players 180 points. Decide whether an idle draw pays (owner) and implement.
- Close game during the short end beat (0.3 to 2.5 s) of Starting Five, Guess the MVP and Connections discards the run with no award; Who Are Ya and Contexto flush the decided result on unmount. Make the three match.
- The side drawer's page links skip the leave question that the other exits ask during a room or a daily game.
- `docs/ARCHITECTURE.md` section 3 still describes friend rooms as they were before the lobby grace and `roomLeft` changes.

## Constraints

- No change to the protocol's existing events or payload shapes; new fields only.
- `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` updated in the same change.

## Done when

- Each item is done with a test in `multiplayer_server/test/` (relay) or a ui-check MP- check (client), or struck out with the owner's decision.
- `npm test` in `multiplayer_server/` passes.
