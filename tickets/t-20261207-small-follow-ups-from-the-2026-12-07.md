---
id: "t-20261207-small-follow-ups-from-the-2026-12-07"
title: "Small follow-ups from the 2026-12-07 review (batch)"
status: "QA"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 minor"
needsOwner: true
paused: false
attempts: 0
branch: "review/small-follow-ups-from-the"
commit: ""
model: "opus · medium"
createdAt: "2026-12-07T08:36:01.612Z"
updatedAt: "2026-12-25T10:10:02.227Z"
doneAt: ""
---
## Goal
Close the small, low-risk leftovers of the 2026-12-07 review. Each line can ship alone.

## Context
Found during the review or by the agents fixing its findings; none is a visible defect on its own.

## Scope
- C-17: guests behind one IP (a school, a mobile carrier) share the 20 per hour daily-play throttle (`backend/backend/settings.py`, WordlePlayRateThrottle). Key it by device id when one is sent.
- C-18: a second account on a shared browser is locked out of the daily game because the lock is account OR device. Decide the rule (owner) and implement.
- Starting Five: retyping a wrong name costs another life; Fan Favorites answers "Already tried" for free. Owner decides whether Starting Five should match.
- Copy: Tic-Tac-Toe says "Not in our player index", the other games "Not in our player pool". Unify (and update the assertion in `scripts/ui-check/games/tictactoe.mjs`).
- `src/components/RenderGame.tsx` does not pass `multiplayer` to Who Are Ya and Contexto; they infer solo from `onClose`. Pass it explicitly.
- Move Who Are Ya's feedback functions from the `.tsx` into a `.ts` util so a node test can pin the null-position case.
- Starting Five: the lives element has an `aria-label` but no role; overlapping 1500 ms popup timers can hide a newer message early (use the single-timer pattern Career Path now has).

## Done when
- Each item is either done with its own check, or struck out with the owner's decision noted.
