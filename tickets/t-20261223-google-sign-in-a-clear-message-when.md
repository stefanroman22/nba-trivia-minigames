---
id: "t-20261223-google-sign-in-a-clear-message-when"
title: "Google sign-in: a clear message when Google can't be reached, instead of a server error"
status: "To Do"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T14:24:39.083Z"
updatedAt: "2026-12-23T14:24:39.083Z"
doneAt: ""
---
## Goal
When Google cannot be reached while a sign-in is being checked, the player sees a clear "try again" message instead of a server error.

## Context
Found on 2026-12-23 by the ticket "Google sign-in tested end to end against a stand-in for Google", by reading the code; not reproduced yet.
In `backend/users/google_auth.py`, `verify_google_code` catches only `ValueError` around `id_token.verify_oauth2_token(...)`. That call also fetches Google's certificates. A failed fetch (`google.auth.exceptions.TransportError`) and a wrong issuer (`google.auth.exceptions.GoogleAuthError`) are, as far as read, not `ValueError`, so the request would end in a 500. The code exchange just above it already handles an unreachable Google. The owner asked the same day that nothing may stop players from signing in without us noticing.

## Scope
1. Confirm in the installed `google-auth` version which exceptions the call can raise.
2. Turn a failed certificate fetch into the existing "Couldn't reach Google. Please try again." answer, and any other rejection into the existing "Google sign-in failed. Please try again.".
3. Add both cases to the `LC-AUTH-GOOGLE-*` checks with the stand-in in `scripts/check-core/lib/djsettings/google_standin.py`.

## Constraints
- A sign-in is never accepted because a check could not run: every failure stays a refusal. No verification step is removed or loosened.
- Nothing else in the sign-in flow changes. This is an owner-only surface, so the card will be held for him.

## Done when
- A backend test for each case fails on today's code (500) and passes after: status 400 or the status the view uses for `GoogleAuthError`, with the message above.
- The existing Google checks and the `users` tests pass.
