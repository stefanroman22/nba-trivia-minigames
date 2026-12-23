---
id: "t-20261223-start-the-restore-and-fix-path-by"
title: "Start the restore-and-fix path by itself after a failed check"
status: "Backlog"
priority: "P1"
category: "CI"
difficulty: ""
target: "dev"
source: "team run 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T19:01:20.773Z"
updatedAt: "2026-12-23T19:01:20.773Z"
doneAt: ""
---
## Goal
A failed check after a release starts the restore-and-fix path by itself, without anyone running a command.

## Context
The owner, 2026-12-23 (ticket t-20261223-a-failed-check-after-a-release-restore): a failure after release is solved on the spot, not at the next run. That ticket built the path as commands in `scripts/release-recovery/`, held on branch `review/a-failed-check-after-a`. Start this only after it is on `dev`. `docs/testers/README.md` on that branch lists the follow-ups.

## Scope
1. A GitHub workflow that runs `scripts/release-recovery/run.mjs` after a failing `logic-live`, `smoke-daily` or `seo-audit` run on a new release.
2. Hold auto-promotion while an emergency is open.
3. Start the team run for that one ticket in Actions with the existing `CLAUDE_CODE_OAUTH_TOKEN`.
4. Give it only the rights it needs to push `main`, and measure how long `security/pr-scan` takes on a restore commit.

## Constraints
No paid service, no new secret, no model use when everything is green. Prove it in a dry mode that cannot push to `main`.

## Done when
A dry run on a `ci-test/...` branch shows each step for a broken-login release. Link it.
