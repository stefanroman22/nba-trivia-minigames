---
id: "t-20261207-owner-infra-the-planned-cookie-session"
title: "[owner · infra] The planned cookie session cannot work while the API is on another site"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 S-13"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:18.504Z"
updatedAt: "2026-12-07T08:36:18.504Z"
doneAt: ""
---
## Goal
Decide how the API is reached before the cookie-session work (Phase 2) starts, so that work is not built on something browsers will block.

## Context
Independent review, 2026-12-07. `backend/users/session_cookie.py` and `backend/backend/settings.py:137-140` plan a cookie session. The API is served from a `vercel.app` host while the site is `swishquest.com`: a cross-site cookie is blocked by Safari and by Chrome's third-party cookie rules.

## Scope
In: the decision. Two options: serve the API at `api.swishquest.com` (a DNS record on the domain the owner already has), or proxy `/api/*` through the frontend project.
Out: building Phase 2.

## Constraints
Domain and DNS settings are the owner's. A subdomain on the existing domain should cost nothing; confirm on the registrar and Vercel before acting. A proxy adds function invocations on the frontend project (free-tier usage).

## Done when
- The owner has picked one option and it is written into `docs/DEPLOYMENT.md`.
