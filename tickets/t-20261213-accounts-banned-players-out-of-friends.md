---
id: "t-20261213-accounts-banned-players-out-of-friends"
title: "Accounts: banned players out of friends, photo upload throttle, unban clears the weekly board"
status: "QA"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "owner agent 2026-12-13 (split from t-20261207-backend-follow-ups-from-the-2026-12-07)"
needsOwner: true
paused: false
attempts: 0
branch: "review/accounts-banned-players-out"
commit: ""
model: "opus · medium"
createdAt: "2026-12-13T01:10:15.388Z"
updatedAt: "2026-12-23T15:16:12.696Z"
doneAt: ""
---
## Goal
A banned account can no longer reach players through friends, profile photo uploads cannot be spammed, and an unbanned account's place on the weekly board is right at once.

## Context
Split by the owner agent on 2026-12-13 from `t-20261207-backend-follow-ups-from-the-2026-12-07` (code review of the 2026-12-07 backend fixes); that card keeps the items outside sign-in, bans and migrations. These touch bans, throttles and a migration, which are Stefan's surfaces.
- Friends (`backend/users/friends.py`): a request from an account banned after sending it can still be accepted; banned accounts still appear in friend search and in the friends overview.
- Profile photo upload has no throttle; each upload also calls the moderation service.
- Unbanning an account does not drop the cached weekly board (`backend/users/leaderboard.py`).
- `users` migration 0016 creates its index non-concurrently: fine at today's size; add a note in the migration.

## Scope
In: `backend/users/friends.py`, the photo upload view and its throttle, the unban path and the leaderboard cache, `backend/users/migrations/0016_*` (a comment only), tests in `backend/users/`.
Out: how points are computed, the ban rules themselves, any new migration.

## Constraints
- Waits for Stefan's yes before it is built (needsOwner); held for him at review by design.
- The photo throttle limits uploads per account; it does not change what the moderation service checks.
- No new migration.

## Done when
- Tests in `backend/users/`: accepting a request from an account banned after sending it fails; a banned account is absent from friend search and the overview; a photo upload past the throttle gets 429; unbanning an account clears the cached weekly board.
- `cd backend && python manage.py test users trivia` passes.
