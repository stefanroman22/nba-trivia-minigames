---
id: "t-20261207-check-bug-lc-rooms-09-lc-rooms-09-trips"
title: "[check-bug] LC-ROOMS-09: LC-ROOMS-09 trips the relay's per-account join throttle because LC-ROOMS-03..08 alre…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:996e1ff2696e cb:LC-ROOMS-09; checker:logic run:20261108-0236-logic"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-lc-rooms-09-lc"
commit: "5a5fab00725da179352bdabab8b55c80989750fb"
model: ""
createdAt: "2026-12-07T08:35:39.804Z"
updatedAt: "2026-12-07T08:40:19.332Z"
doneAt: "2026-12-07T08:40:19.332Z"
---
The Logic check LC-ROOMS-09 is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261108-0236-logic dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

LC-ROOMS-09 (guest/host/third-player leaving: lobby update, matchStopped, memberLeft, opponentLeft, friendRoomCancelled, roomLeft after the grace) verified nothing this run past step 1.

## Current

The rooms suite runs serially in one worker; testuser5 (PEER) emits joinFriendRoom 7 times in LC-ROOMS-03 (1), -04 (2 wrong codes), -05, -06, -07, -08 (1 each) in about 9 s, then LC-ROOMS-09 step 1 joins (8th) and re-joins after leaveMatch (9th) inside the same fixed 10 s window, so the relay answers friendJoinError 'Too many attempts. Wait a few seconds and try again.'. join()'s result is ignored on the re-join, so step 2 starts with nobody seated (host friendError 'Need at least 2 players to start.') and 5 protocol violations follow.

## Expected

The check must not depend on how fast the previous tests ran: before LC-ROOMS-09 (and any test that joins repeatedly) wait until the relay's join window has expired (JOIN\_WINDOW\_MS 10 s after the first join of the window, or simply 10.5 s since PEER's first join), or make join() detect the 'Too many attempts' friendJoinError, wait out the window and retry once; also check the re-join result in step 1. The relay behaviour (8 joins per 10 s per account, fixed window) is intentional anti brute-force, not an app bug.

## Files

- scripts/logic-check/specs/rooms/rooms.spec.mjs:114 — join() emits joinFriendRoom with no awareness of the relay's per-account throttle; LC-ROOMS-03..08 each call it for PEER and LC-ROOMS-09 step 1 (lines 408 and 412) is the 8th and 9th join in the window
- multiplayer\_server/src/index.js:77 — JOIN\_WINDOW\_MS 10000 / JOIN\_MAX\_TRIES 8 per account (overLimit fixed window, line 713; joinThrottled line 720; the error at line 983)

## How to fix

- In rooms.spec.mjs add a helper that records the time of PEER's first join in the current window and, before a join that would be the 8th in 10 s, waits out the remainder of JOIN\_WINDOW\_MS (parse JOIN\_WINDOW\_MS / JOIN\_MAX\_TRIES from multiplayer\_server/src/index.js like ROUND\_GAMES, so a change follows).
- Or add a wait(10\_500) at the start of LC-ROOMS-09 (it joins 6+ times by itself).
- In LC-ROOMS-09 step 1 check the re-join result (return when it is null) so a failed join cannot cascade into false protocol violations.

## Acceptance

- \`node scripts/logic-check/run.mjs --only LC-ROOMS-09 --ref main\` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/logic-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/logic-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:996e1ff2696e = env\|rooms-join-throttle-window.
