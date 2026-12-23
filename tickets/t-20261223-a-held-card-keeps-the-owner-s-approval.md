---
id: "t-20261223-a-held-card-keeps-the-owner-s-approval"
title: "A held card keeps the owner's approval when only nearby lines moved"
status: "Backlog"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "team run Features 4, 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T14:45:44.969Z"
updatedAt: "2026-12-23T14:45:44.969Z"
doneAt: ""
---
## Goal
Stefan approves a held card once. Lines that moved around it on dev do not cancel that approval.

## Context
The approval is the `git patch-id --stable` of the whole diff (`scripts/team/lib/patch-id.mjs`), context lines included. On 2026-12-23 the security advisories card went back to him after he had said "ship it": every added and removed line was unchanged, but two files had to be re-merged. `docs/team/DECISIONS.md` is append-only and nearly every card writes to it, so held cards that touch it collide with each other.

## Scope
- Find what cancels approvals most (held cards since the gate exists) and propose the smallest safe fix, for example: keep log entries out of the held diff and add them after approval, or give append-only logs a union merge and leave them out of the patch id.
- Out: any change that lets an edited line of code, CI, rules or legal text ship on an old approval.

## Constraints
The gate is an owner-only surface. A script must prove what did not change; an agent's judgment is not enough.

## Done when
A test shows that a held card rebased over another card's log entry keeps its approval, and that a one-line code edit still loses it.
