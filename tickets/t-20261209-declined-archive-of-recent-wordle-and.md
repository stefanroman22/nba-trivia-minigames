---
id: "t-20261209-declined-archive-of-recent-wordle-and"
title: "[declined] Archive of recent Wordle and Contexto days"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-07"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-09T01:09:33.445Z"
updatedAt: "2026-12-09T01:09:33.445Z"
doneAt: ""
---
## Goal
A player who missed a day can still play the last few days of Wordle and Contexto.

## Context
Marketing proposal P-07 (`docs/marketing/proposals.md`). NYT Games, Sporcle, Puzzmo and NBA Play keep archives, mostly as the paid reason. Declined by the owner agent on 2026-12-09; the reason is the ticket's comment.

## Scope
In: free play of the last few days of Wordle and Contexto, without points.
Out: paid access, any other game.

## Constraints
No points for archive plays. Any paid access is money (owner).

## Done when
- On `/wordle`, a past day's puzzle can be opened and finished, and the account's points do not change (`POST /trivia/log-session/` not credited).
