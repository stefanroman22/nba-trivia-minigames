---
id: "t-20261224-declined-superdraft-back-with-a-season"
title: "[declined] SuperDraft back with a season-record ending"
status: "Backlog"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "marketing proposal P-13"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-24T01:09:55.724Z"
updatedAt: "2026-12-24T01:09:55.724Z"
doneAt: ""
---
## Goal
SuperDraft Five is playable again and ends with a simulated season record instead of a percentile.

## Context
Marketing proposal P-13 (`docs/marketing/proposals.md` on `dev`), modelled on 82-0.com. Declined by the owner agent on 2026-12-24; the reason is the ticket's comment.

## Scope
In: the ending of `src/Game Renderers/SuperDraft.tsx`.
Out: everything else.

## Constraints
The question carries only height, rings, career points and birth year per player (`backend/trivia/questions/games/superdraft.py`).

## Done when
- Not defined: declined.
