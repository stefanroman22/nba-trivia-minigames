---
id: "t-20261223-google-sign-in-tested-end-to-end"
title: "Google sign-in tested end to end against a stand-in for Google"
status: "Done"
priority: "P1"
category: "backend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: "team/google-sign-in-tested-end-to"
commit: "4d8ba77ff0d1e26cd4d7e504d60bbb8e7b6347fd"
model: "opus · medium"
createdAt: "2026-12-23T13:02:47.780Z"
updatedAt: "2026-12-26T10:11:38.209Z"
doneAt: "2026-12-26T10:11:38.209Z"
---
## Goal
We know that signing in and signing up with Google works before a release, up to the point where Google itself takes over.

## Context
The owner, 2026-12-23, asked that no release can stop players from signing in. Most accounts use Google. Today `AC-GOOGLE-01`, `LC-AUTH-GOOGLE-01` and `LC-LIVE-05` prove that the button opens Google's window and the client id is accepted; `LC-AUTH-07` proves that bad input is refused. The code exchange, creating the account and logging in again are a manual owner check (`docs/ui-check/README.md`, "Manual owner checks"). Google blocks automated logins, so a robot using a real Google account is not an option.

## Scope
1. A stand-in for Google's token and profile answers, used only by the test stack, in front of the real `POST /api/login/google/`.
2. Checks: a new Google user gets an account and is signed in; the same user later gets the same account; an email that already has a password account follows the current rule; a banned account is refused; an expired or wrong-audience answer is refused; Google not answering shows a clear message and leaves the form usable.
3. One browser check: click "Continue with Google", the stand-in answers, the avatar appears, a reload stays signed in.

## Constraints
- No change to the production sign-in code, and no switch in it that could turn verification off. The stand-in lives in the test settings or the test process only.
- No real Google account, secret or client secret in the tests.

## Done when
- The new ids are in `scripts/logic-check/CHECKS.md` and `scripts/ui-check/CHECKS.md` and pass locally.
- `git diff` shows no change under `backend/users/` outside tests, or the ticket explains the exact line and why.
- The manual check in `docs/ui-check/README.md` is reduced to what only a person can do.
