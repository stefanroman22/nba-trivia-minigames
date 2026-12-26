---
id: "t-20261207-performance-player-index-out-of"
title: "Performance: player index out of localStorage, preconnect, socket only on game pages, small rail thumbnails"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 P-5 P-6 P-8 P-9"
needsOwner: false
paused: false
attempts: 0
branch: "team/performance-player-index-out"
commit: "58cb247f148c9f3c6be04adab1ecc3c9d1288a29"
model: "sonnet · medium"
createdAt: "2026-12-07T08:35:57.737Z"
updatedAt: "2026-12-26T10:11:07.941Z"
doneAt: "2026-12-26T10:11:07.941Z"
---
## Goal
Game pages load and start faster on a phone, and Safari users stop silently losing the cached player index.

## Context
Independent review, 2026-12-07.
- P-5: `players-index.json` (4.1 MB) is written to localStorage (`src/utils/pool.ts:118-145`); that exceeds Safari's quota, so the write fails and the file is downloaded again on every visit. `/data/*` has `max-age=300` in `vercel.json`.
- P-6: no `preconnect` to the API and data hosts in `src/app/layout.tsx`.
- P-8: the socket connects on every page for signed-in users (`src/context/MultiplayerContext.tsx:507-512`); it is needed on game pages only.
- P-9: the game rail shows full-size JPGs as thumbnails (`src/views/MiniGame.tsx:485`).

## Scope
In: the four items above. For P-5 use the HTTP cache or IndexedDB instead of localStorage.
Out: `next/image` (Vercel Image Optimization is metered: not without the owner's decision); `vercel.json` cache headers are CI config (owner-only surface) and go in a separate change.

## Done when
- Safari iOS: second visit to a game page does not download `players-index.json` again.
- Landing page as a signed-in user opens no socket connection.
- Lighthouse mobile on `/` and one game page: no regression, LCP not worse.
