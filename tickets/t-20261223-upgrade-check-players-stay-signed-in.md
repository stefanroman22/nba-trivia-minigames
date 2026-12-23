---
id: "t-20261223-upgrade-check-players-stay-signed-in"
title: "Upgrade check: players stay signed in and matches work while a release goes out"
status: "QA"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/upgrade-check-players-stay"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T13:02:41.525Z"
updatedAt: "2026-12-23T19:54:27.424Z"
doneAt: ""
---
## Goal
Players who are signed in or in the middle of a match keep working while a release goes out.

## Context
The owner, 2026-12-23, asked that no release can sign players out or break login or online play. His words are in the ticket "Release gate: no release goes live unless login, games and online play pass".
The current checks start every part of the app fresh, at one version, on sqlite. Real releases are different: the site, the API and the relay go live minutes apart (on 2026-12-23 the site was released while the relay stayed on its October version), browsers still run the old site, and production is Postgres with existing rows (`docs/DEPLOYMENT.md`).

## Scope
An upgrade check, added to the release gate (it can start as its own script before the gate exists):
1. Start the stack at `origin/main` on a Postgres service container. Create test users and some played games. Two browsers log in, and one starts a daily game.
2. Migrate that same database to the candidate commit and switch the API and the site to it. Both browsers reload: still signed in as the same users, with points, streak and history unchanged. A session whose access token has expired still refreshes.
3. Version mix, one full friend-room match each: new site with the old relay, and old site with the new relay.
4. The old API still answers on the migrated database, since both run together during a deploy and after a rollback.
5. A relay restart during a match: both players get a clear outcome and can start a new match without reloading.

## Constraints
- Test users exist only in the job's own database. Nothing connects to production.
- "Old relay" means the version production really runs. Read it from the last successful relay deploy when one is recorded; otherwise take the version from an input. Never assume it equals `main`.
- No paid service. At most 10 minutes added to the gate, in its own parallel job.

## Done when
- The check passes from today's `main` to today's `dev`. Link the run.
- It fails, naming the step, on a test branch where the signing key changes between versions, and on one where a migration drops a column the old API reads.
- The new check ids are in `scripts/logic-check/CHECKS.md` or `scripts/ui-check/CHECKS.md`.
