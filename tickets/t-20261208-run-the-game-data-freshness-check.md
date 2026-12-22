---
id: "t-20261208-run-the-game-data-freshness-check"
title: "Run the game-data freshness check weekly and the live logic probes twice a day"
status: "To Do"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "review/run-the-game-data-freshness"
commit: ""
model: "sonnet · medium"
createdAt: "2026-12-08T08:00:32.209Z"
updatedAt: "2026-12-22T07:37:16.296Z"
doneAt: ""
---
## Goal
The game-data freshness check runs weekly instead of daily and the live logic probes run twice a day instead of four times, cutting scheduled GitHub Actions runs that rarely find anything now that questions only change in owner sessions.

## Context
The owner, answering the inbox item "Apply the remaining free usage savings?":

```
Yes to the three schedule changes, no Redis for now
```

Source: `docs/reviews/2026-12-07-usage-audit.md` ("For the owner to decide", items 3 and 6). Today:
- `.github/workflows/game-data-freshness.yml`: `cron: "30 6 * * *"` (daily, about 5.7 min a run, ~172 min a month).
- `.github/workflows/logic-live.yml`: `cron: "0 */6 * * *"` (4 a day).
The third change (the SEO agent) is its own ticket.

## Scope
In: the two `cron` lines and the comments and docs that state those frequencies (search `docs/` and the two workflow headers, e.g. `docs/testers/README.md`, `docs/logic-check/README.md`).
Out: what the jobs check, their scripts, every other workflow, Redis / caching (the owner declined it for now).

## Constraints
- CI is an owner-only surface: the change is held for the owner at review and reaches production only when he promotes.
- Keep the freshness check on a weekday morning UTC after the overnight sync it follows (it says "after the PC's overnight NBA sync"); keep the two logic probes about 12 hours apart.

## Done when
- `grep -n cron .github/workflows/game-data-freshness.yml` shows one weekly schedule; `grep -n cron .github/workflows/logic-live.yml` shows a schedule that fires twice a day.
- `grep -rnE 'every 6 h|four times|4 a day|daily' docs/testers docs/logic-check .github/workflows/game-data-freshness.yml .github/workflows/logic-live.yml` shows no line that still states the old frequency of these two jobs.
