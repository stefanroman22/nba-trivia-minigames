---
id: "t-20261207-backend-follow-ups-from-the-2026-12-07"
title: "Backend follow-ups from the 2026-12-07 code review (batch)"
status: "Done"
priority: "P2"
category: "backend"
difficulty: "standard"
target: "dev"
source: "site-review 2026-12-07 followups"
needsOwner: false
paused: false
attempts: 0
branch: "team/backend-follow-ups-from-the"
commit: "9680e307bfe00e506d2c62149093feb44be805eb"
model: "opus · medium"
createdAt: "2026-12-07T08:36:45.115Z"
updatedAt: "2026-12-13T09:48:30.923Z"
doneAt: "2026-12-13T09:48:30.923Z"
---
## Goal

Close what the code review of the 2026-12-07 backend fixes left open. Each line can ship alone.

## Context

The fixes themselves are on the session branch (`backend: site review fixes`). A reviewer read them and found no blocker; these are the remaining gaps. Several lines touch `backend/users/views.py` or `models.py`, which are owner-only surfaces, so expect this card to be held for the owner.

## Scope

- Who Would Win vote dedupe (`backend/trivia/views.py`, the vote write): two requests at the same moment can both be counted, and the dedupe forgets a vote once the 30-day raw-row cleanup removes it. Either enforce it with a unique constraint, or document it as best-effort in `docs/constraints/BACKEND_CONSTRAINTS.md`.
- Friends (`backend/users/friends.py`): a request from an account banned after sending it can still be accepted; banned accounts still appear in search and in the overview; `_get_target` matches the username case-sensitively.
- Profile photo upload has no throttle. Add one (each upload also calls the moderation service).
- A daily game started before midnight and finished after it gives the bonus and the streak to the finish day. It should follow `play_day`, like the session log now does.
- Weekly leaderboard: the player's own rank can be off by one when tied; unbanning an account does not drop the cached board.
- `users` migration 0016 creates its index non-concurrently. Fine at today's size; note it in the migration if left.

## Constraints

- No change to how points are computed beyond the lines above.
- A migration needs the owner (owner-only surface).

## Done when

- Each item is done with a test in `backend/users/` or `backend/trivia/tests/`, or struck out with the reason.
- `python manage.py test users trivia` passes.
