---
id: "t-20261223-online-play-tests-the-edge-cases-lost"
title: "Online play tests: the edge cases (lost connection, two tabs, 3+ players, host leaves)"
status: "Done"
priority: "P1"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-play-tests-the-edge"
commit: "4df2f87e5e8589ce93c7ed82fe8f42f0b576ce36"
model: "opus · medium"
createdAt: "2026-12-23T13:02:45.529Z"
updatedAt: "2026-12-26T10:11:36.480Z"
doneAt: "2026-12-26T10:11:36.480Z"
---
## Goal
The online-play tests cover the ways a real match goes wrong, not only the ways it goes right.

## Context
The owner, 2026-12-23: "play onlin couple games, epxlore eahc edge case, play multipleyr betwene themeslevd only somwho, play with code and room".
`scripts/ui-check/CHECKS.md` already covers, with two logged-in browsers: matchmaking, creating and joining a room by code, a wrong code, changing the game, results, a draw, rematch, leaving, reload during a match, timeouts, and one full round of every online game (`MP-*`). The socket rules are in `LC-ROOMS-01` to `-10`.

## Scope
Compare that list with `multiplayer_server/src/index.js`, `turnGames.js`, `src/context/MultiplayerContext.tsx` and `docs/constraints/MULTIPLAYER_CONSTRAINTS.md`, and add checks for what is missing. Expected gaps, to confirm in the code first:
1. The connection drops for a few seconds during a round and comes back; and it stays gone.
2. The same account in two tabs or on two devices.
3. A room with three or more browsers: one leaves in the lobby, one mid-round.
4. The host leaves the lobby.
5. Someone who is not logged in opens Play Online, or has a code.
6. The access token expires during a match.
7. Both players finish at the same moment; a double click on Start or Join.
8. A full room, a room that already started, and a code used after the room closed.
9. After a match: points are added once to each account, and the leaderboard agrees.
A real bug found on the way becomes its own ticket with the failing check, not a silent fix here.

## Constraints
- Local stack and its test users only.
- Each check asserts what the player sees, plus the server state where points are involved. No check that only confirms nothing crashed.
- Stable: 10 passes in a row before it joins the list the release gate runs. Slow ones (real 30 s waits) carry `@slow`.

## Done when
- Every gap above is a check id in CHECKS.md, or is listed there with the reason it cannot be automated.
- `node scripts/ui-check/run.mjs --only "MP-*"` passes on pair A, 10 runs in a row for the new checks.
