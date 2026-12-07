---
id: "t-20261207-difficulty-t10a-admin-readout-of-plays"
title: "Difficulty T10a: admin readout of plays and scores per level"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:26.342Z"
updatedAt: "2026-12-07T08:36:26.342Z"
doneAt: ""
---
## Goal
Show on each admin game card how many games were played on each level, how many were finished, and the mean score per level.

## Context
Ticket T10a of `docs/games/DIFFICULTY_PLAN.md`. Depends on T1 (the `difficulty` field on `GameSession`): do not start before T1 is on `dev`. Without this readout nobody can tell whether Easy is actually easier.

## Scope
In: `backend/trivia/admin_api.py`, `src/views/Admin.tsx`, tests.
Out: calibration and relabelling (T10b), points, any player-facing screen.

## Constraints
- Admin-only endpoint; same permission class as the existing admin game stats.
- A game with no level data shows nothing extra, not a row of zeros.

## Done when
- With seeded `GameSession` rows, the endpoint returns the expected plays, completion and mean score per level (test).
- The admin card renders the three numbers per level at 390x844 and 1100x900 without overflow (screenshots attached).
