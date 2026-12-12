---
id: "t-20261207-performance-cache-public-api-responses"
title: "[declined] Performance: cache public API responses at the CDN"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 P-4"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:35:55.822Z"
updatedAt: "2026-12-12T01:10:47.649Z"
doneAt: ""
---
## Goal
Public, non-personal API responses are served from Vercel's edge cache, so the landing page and leaderboard do not wait on a cold serverless function.

## Context
Independent review, 2026-12-07. Unauthenticated `get-users` (leaderboard) responses carry no `s-maxage`; profile photos are not versioned in their URL (`backend/users/photos.py:113-118`), so they cannot be cached for long.

## Scope
In: `s-maxage` plus `stale-while-revalidate` on unauthenticated leaderboard reads, `Vary: Authorization`, a version in photo URLs with a long max-age.
Out: anything personal or authenticated.

## Constraints
Must stay inside the free tier: caching reduces function invocations, it must not add a paid feature. A signed-in user must never receive another user's cached response.

## Done when
- `curl -I` on the unauthenticated leaderboard shows the cache headers; the same request with an Authorization header is not served from the shared cache.
- Backend tests cover both cases.
