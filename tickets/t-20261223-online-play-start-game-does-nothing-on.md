---
id: "t-20261223-online-play-start-game-does-nothing-on"
title: "Online play: Start game does nothing on the first device after the account opens on a second one"
status: "Backlog"
priority: "P2"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "pipeline: t-20261223-online-play-tests-the-edge-cases-lost"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T17:06:18.831Z"
updatedAt: "2026-12-23T17:06:18.831Z"
doneAt: ""
---
## Goal
A player who opens Swish Quest on a second tab or device is never left with a room screen whose buttons do nothing.

## Context
Found 2026-12-23 while adding the online-play edge-case checks (t-20261223-online-play-tests-the-edge-cases-lost).
The host is in a friend-room lobby and the same account connects from a second tab or device. The first screen still
shows the room with a ready "Start game"; pressing it does nothing and says nothing. In `multiplayer_server/src/index.js`
`uidOf()` is null for the socket that the newer one replaced.
Same cause, read from the code and not run: a replaced device that searches for a match is told "You need to be signed
in to play online." although the player is signed in. The opponent may also see "<name> reconnected." when nobody dropped.

## Scope
The relay and the online-play screen: decide what the replaced screen shows, and make its actions answer.

## Constraints
- The relay is an owner-only surface: the change is held for Stefan, and the relay is deployed only on his word.

## Done when
- `MP-TABS-02` passes with its `test.fail()` marker removed (it arrives with the edge-case checks).
- A replaced device that searches for a match gets a true message.
