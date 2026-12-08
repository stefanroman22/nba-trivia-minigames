---
id: "t-20261208-restart-the-nightly-answer-roll-up-so"
title: "Restart the nightly answer roll-up so the 30-day answer retention holds again"
status: "Backlog"
priority: "P1"
category: "backend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: true
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-08T07:58:41.770Z"
updatedAt: "2026-12-08T07:58:41.770Z"
doneAt: ""
---
## Goal
The nightly answer roll-up runs again, so the weekly `prune_personal_data` deletes raw answers older than 30 days and the "answers 30 days" retention in the record of processing holds again; until then answers are kept longer than the privacy documents say and the table grows toward the database's free size limit.

## Context
Waits on the Fan Favorites roll-up ticket ("Fan Favorites standings: count from the anonymous roll-ups"). Release this one only after that is on `main` and deployed: a roll-up run before it would let the next prune delete Fan Favorites answer breakdowns for good.

The owner, answering the inbox item about restarting the 30-day answer clean-up:

```
Yes but fix Fan Favorites first
```

`rollup_answers` ran only in `.github/workflows/factory-nightly.yml`, disabled since 2026-10-30. `prune_personal_data` still runs weekly (`.github/workflows/prune-personal-data.yml`, Sundays 03:17 UTC) but deletes answers only up to the roll-up watermark, which has not moved since then, so it deletes none. Source: `docs/reviews/2026-12-07-usage-audit.md` ("The 30-day answer cleanup has stopped").

## Scope
In: a scheduled run of `python manage.py rollup_answers --trigger schedule` before `prune_personal_data` (in `prune-personal-data.yml` or a small workflow of its own); the comment in `factory-nightly.yml` that says the roll-up waits on the owner.
Out: re-enabling the rest of `factory-nightly.yml` (the question factory stays retired), `backend/users/retention.py` periods, the roll-up code.

## Constraints
- CI and the deletion of personal data are owner-only surfaces: the change is held for the owner at review and reaches production only when he promotes.
- The first run deletes every raw answer older than 30 days that has been rolled up: permanent, and approved by the owner on the condition above.
- Free tier only: the job must stay inside the GitHub Actions minutes it uses today (public repository).

## Done when
- The workflow file runs `rollup_answers` before `prune_personal_data` in the same job, checked by reading the diff.
- `cd backend && python manage.py test users.test_retention trivia.tests.test_rollup` passes.
- After the owner promotes, a run of the workflow (`workflow_dispatch`) ends green, and its log shows the rolled-up row count and a `guess_logs` deletion count.
