---
id: "t-20261209-declined-add-to-home-screen-nudge-after"
title: "[declined] Add-to-home-screen nudge after a finished daily"
status: "Backlog"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "marketing proposal P-08"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-09T01:09:35.531Z"
updatedAt: "2026-12-09T01:09:35.531Z"
doneAt: ""
---
## Goal
After finishing a daily game, a player is offered to add the site to the home screen.

## Context
Marketing proposal P-08 (`docs/marketing/proposals.md`). The web manifest exists (`src/app/manifest.ts`). Declined by the owner agent on 2026-12-09; the reason is the ticket's comment.

## Scope
In: one line on the daily end screen where the browser supports an install prompt.
Out: native apps, notifications.

## Constraints
Rule 7.1 and 4.5 hold on the end screen.

## Done when
- On a browser that fires `beforeinstallprompt`, the line is visible after a finished daily; elsewhere it is absent.
