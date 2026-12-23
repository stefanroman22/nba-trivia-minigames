---
id: "t-20261223-every-release-also-updates-the-online"
title: "Every release also updates the online-play server and runs the after-release checks"
status: "QA"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/every-release-also-updates"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T13:02:43.449Z"
updatedAt: "2026-12-23T16:13:32.800Z"
doneAt: ""
---
## Goal
Every release also updates the online-play server when its code changed and runs the after-release checks, without anyone remembering to start them.

## Context
`relay-deploy.yml` and `seo-audit.yml` start on a push to `main`. The promote job in `dev-ci.yml` pushes with `GITHUB_TOKEN`, and GitHub does not start push workflows for such a push (the comment above "Mark QA tickets" in that file says so for `main-sync.yml`). So on 2026-12-23 a promotion with changes in `multiplayer_server/` left the relay on its old version, and no SEO audit ran until it was started by hand. The job already starts `logic-live.yml` with `gh workflow run`, which does work with this token.

## Scope
1. After the push, the promote job starts `seo-audit.yml` and, only when the promoted range changes `multiplayer_server/`, `relay-deploy.yml` with the right before and after commits (add inputs, since a manual run has no `event.before`).
2. It also starts `smoke-daily.yml` on the new `main`.
3. A relay deploy that cannot run (for example `RAILWAY_TOKEN` missing) opens one inbox item that says in plain words that online play still runs the old version and what to do.
4. The live probes also report which relay version is running, if `/health` can carry the commit, so a relay behind `main` is visible.
5. Correct `docs/DEPLOYMENT.md` and `docs/testers/README.md` where they say these run on every push.

## Constraints
- The relay deploy keeps its present safety: after the frontend is live, once live rooms drain.
- No double runs when `main` is pushed with another token and the push trigger does fire.
- Do not deploy the relay while building or testing this ticket.

## Done when
- `node --test` covers the decision: relay files changed starts the relay deploy, no relay change does not.
- A dry run of the job prints the workflows it would start for the range 1bddb9d6..8099a09b, and `relay-deploy.yml` is one of them.
