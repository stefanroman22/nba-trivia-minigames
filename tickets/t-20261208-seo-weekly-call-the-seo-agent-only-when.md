---
id: "t-20261208-seo-weekly-call-the-seo-agent-only-when"
title: "SEO weekly: call the seo agent only when the run has something to judge"
status: "Backlog"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: true
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-08T08:00:34.313Z"
updatedAt: "2026-12-08T08:14:18.728Z"
doneAt: ""
---
## Goal
The weekly SEO run calls the seo agent (the largest model) only when its measurements hold something to judge, as the marketing run and the checkers already do, so a quiet week costs no agent run.

## Context
The owner, answering the inbox item "Apply the remaining free usage savings?":

```
Yes to the three schedule changes, no Redis for now
```

Source: `docs/reviews/2026-12-07-usage-audit.md` item 4. Today `scripts/seo/run.mjs` step 5 always runs `agentStep()` after the audit, the Search Console pull and the ledger merge. The pattern to follow is the marketing run's signals (`scripts/marketing/run.mjs`, `scripts/marketing/lib/signals.mjs`: "a quiet week wakes nobody"). Ledger and audit: `scripts/seo/ledger.mjs`, `scripts/seo/audit.mjs`. Docs: `docs/seo/README.md`.

## Scope
In: a deterministic "anything to judge" check in `scripts/seo/run.mjs` (or a small helper beside it) that compares this run's audit and ledger with the previous run's: a new or changed failing check, a URL whose indexing state changed, a new URL, an open owner action that changed, or no agent run for 4 weeks; when nothing qualifies, skip the agent, keep the previous REPORT/findings decisions, and say so in the run record. Tests beside `scripts/seo/run.test.mjs`. A flag to force the agent (e.g. `--judge always`) for manual runs.
Out: the audit checks themselves, the on-page phase, Search Console access, the schedule of `seo-weekly.yml`.

## Constraints
- Search Console numbers and queries stay private as today: the skip reason in the log, the record and any ticket names no query and no figure.
- A skipped judgement is not a failure: the run still exits 0 and writes its record.

## Done when
- `node --test scripts/seo/` passes, including new tests: an unchanged audit and ledger skips the agent; a new failing check runs it; `--judge always` runs it.
- A dry run with the previous run's data (`node scripts/seo/run.mjs --dry-run ...` as `docs/seo/README.md` describes) logs that the agent was skipped and why.
