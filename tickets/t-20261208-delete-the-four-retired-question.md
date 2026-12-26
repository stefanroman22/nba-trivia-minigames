---
id: "t-20261208-delete-the-four-retired-question"
title: "Delete the four retired question-factory workflows"
status: "Done"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "team/delete-the-four-retired"
commit: "fd7b3aaca183486ffd76adab970c3b56c2ecf0e9"
model: "sonnet · medium"
createdAt: "2026-12-08T07:59:31.315Z"
updatedAt: "2026-12-26T10:11:17.700Z"
doneAt: "2026-12-26T10:11:17.700Z"
---
## Goal
The four retired question-factory workflows are gone from `.github/workflows`, so no one (a person or an agent) can switch one back on and have questions generated, checked or renamed outside a session the owner starts.

## Context
The owner, answering the inbox item "Delete the four disabled question workflows?":

```
Yes delete them
```

The workflows: `.github/workflows/doctor-research.yml`, `editorial-author.yml`, `maintain-questions.yml`, `rename-email-derived-names.yml`, all disabled. The owner's rule (CLAUDE.md, "Game data", 2026-10-30): questions are written only through the question writer in a session he starts; no automation generates, checks or publishes questions.

Live references found:
- `docs/legal/RECORD_OF_PROCESSING.md` line 43: the Anthropic processor row exists because of `doctor-research.yml`.
- `docs/DEPLOYMENT.md` lines 240 and 256: `maintain-questions.yml` as the manual refresh of the hidden games' questions (superdraft/imposter).
- `.github/workflows/publish-game-data.yml` line 6: a comment saying it supersedes `maintain-questions.yml`.
Mentions under `docs/superpowers/` and `docs/team/designs/` are historical records and stay as they are.

## Scope
In: delete the four workflow files; update the two `docs/DEPLOYMENT.md` references and the `publish-game-data.yml` comment so nothing points to a deleted file.
Out: `docs/legal/RECORD_OF_PROCESSING.md` (legal text: report the stale Anthropic row as a follow-up for the owner, do not edit it); the scripts the workflows called (report any that nothing else uses as a follow-up); repository secrets.

## Constraints
- CI is an owner-only surface: the change is held for the owner at review and reaches production only when he promotes.
- Legal text changes only with the owner: name the stale row in the report instead of editing it.

## Done when
- `ls .github/workflows | grep -cE 'doctor-research|editorial-author|maintain-questions|rename-email-derived-names'` prints `0`.
- `grep -rnE 'doctor-research|editorial-author|maintain-questions|rename-email-derived-names' .github docs/DEPLOYMENT.md` prints nothing.
- The report lists the legal-text follow-up and any scripts left with no caller.
