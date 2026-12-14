---
id: "t-20261207-pipeline-owner-gate-follow-ups-from-the"
title: "[declined] Pipeline owner gate: follow-ups from the independent review"
status: "Backlog"
priority: "P2"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "gate-review 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:43.154Z"
updatedAt: "2026-12-14T01:09:32.636Z"
doneAt: ""
---
## Goal

Close the minor findings of the independent review of the owner gate (`docs/team/PIPELINE.md` section 17). The two blockers and the other findings were fixed on the session branch; these were left.

## Context

All of these files are owner-only surfaces (the pipeline's own gate), so this card will be held for the owner whatever the review says.

## Scope

- Two cards whose titles give the same slug share `review/<slug>` and `.team/run/<slug>/`. A held card and a new card with the same slug can overwrite each other. Make the slug unique per card (suffix from the page id).
- The three-review cap counts per attempt, not per card: a card that fails and is retried gets three more. Count across attempts.
- The daily report window has a start but no end (`scripts/lib/report-window.mjs`): a late catch-up report and the next one can list the same cards.
- `node scripts/notion.mjs release-card --decision approved` can be run by anyone holding the Notion token. It should only be reachable from intake, with the Slack reaction of `slack.slackUserId` as its input.
- `scripts/team/qa.mjs` (around line 288) reads the first `## QA assertions` heading, so text in a card body could win over the ticket's own. Read it from the generated ticket only.

## Done when

- Each item has a test under `scripts/team/` or `scripts/lib/`, and `node --test scripts/team/lib/*.test.mjs scripts/team/*.test.mjs scripts/lib/*.test.mjs` passes.
