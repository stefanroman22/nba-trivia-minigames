---
id: "t-20261207-online-play-countdown-from-the-server-s"
title: "Online play: countdown from the server's remaining time; stop sending base64 photos"
status: "Done"
priority: "P2"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 A-18 S-09"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-play-countdown-from"
commit: "5129204fdaaca6a9d44a65038e92b130738885b5"
model: "opus · medium · plan fable"
createdAt: "2026-12-07T08:36:22.410Z"
updatedAt: "2026-12-26T10:11:11.019Z"
doneAt: "2026-12-26T10:11:11.019Z"
---
## Goal
Both players of an online game see the same turn clock, and room messages stay small.

## Context
Independent review, 2026-12-07.
- A-18: the turn countdown compares the server's deadline with the device clock (`src/Game Renderers/TicTacToe.tsx:357`); a phone whose clock is off shows the wrong time left.
- S-09: the relay broadcasts each player's photo as base64 in `publicUser` (`multiplayer_server/src/index.js:199-209`).

## Scope
In: the relay sends `remainingMs` with each turn and a `photo_version` instead of the image; the client counts down from `remainingMs` and loads the photo by URL.
Out: game rules.

## Constraints
Relay changes reach production only through a PR to `main` that the owner merges (the relay host is billed; owner-only surface).

## Done when
- Relay tests cover `remainingMs`; a simulated client with a clock 90 s off shows the right countdown.
- A room join message is under 2 KB.
