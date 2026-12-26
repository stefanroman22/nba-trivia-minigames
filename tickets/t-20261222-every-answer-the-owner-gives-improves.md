---
id: "t-20261222-every-answer-the-owner-gives-improves"
title: "Every answer the owner gives improves the guidelines automatically"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: "team/every-answer-the-owner-gives"
commit: "488a78dfbb69c1a82c67f48dea8037c0a5bd3797"
model: "opus · medium"
createdAt: "2026-12-22T07:39:12.144Z"
updatedAt: "2026-12-26T10:11:30.276Z"
doneAt: "2026-12-26T10:11:30.276Z"
---
## Goal
Everything the owner says about a pipeline's work improves the guidelines the agents read, without him asking for it, so each run starts from better rules than the last.

## Context
Owner's words, 2026-12-22, answering 39 inbox items in the report chat:
```
First make sure from now on any feedback I give regarding pipelines, UI , the insights , main idea from it , etc get fed back to the guidelines . Guidliend should become better for every pipeline agent etc with every iteration
```
Today `.claude/skills/owner-feedback/SKILL.md` covers this only when a session runs it, and the report chat, where most of his feedback arrives, is read-only on code. So his words reach the ticket (`decide` note) and stop there. The answers are on the branch `team-state` in `inbox/*.json` (`answer.note`) and in each ticket's `decision` log line.

## Scope
In:
- A daily step in the night run (`.claude/skills/owner-direction/SKILL.md`, the `stefan` agent): read every owner answer newer than the last one processed, take out the rule or insight that holds beyond that ticket, and write it where the agents that need it read it: `docs/team/OWNER_PROFILE.md`; `docs/GAME_DESIGN_CONSTRAINTS.md` for UI; `docs/team/PROMPT_STANDARD.md` for tickets; the division's own skill or agent file for marketing, SEO, security and testers. A cursor so no answer is read twice.
- `docs/team/OWNER_PROFILE.md` gets the rules from 2026-12-22 as the first batch: show an image of the UI or flow with every item he must judge; the agent answers clear correctness fixes itself; a fix for one game applies to all games ("Yes apply for all games"); privacy text describes what the app does now ("Ship the version that describes current status of app"); an independent check comes before a refined version ships (Instagram Reels); never build an extra no-points daily round ("No").
- The next report lists in one line each which rules were added and where.
- `.claude/skills/owner-feedback/SKILL.md` and `team-report/SKILL.md` say that this step exists.
Out: changing what the owner agent may clear alone (separate ticket).

## Constraints
- Record what he said, not a guess: an inference is tagged `[low]` and says "inferred". A newer message replaces an older rule. One-off instructions are not rules.
- The repository is public: no names, contact data, money figures or details of an open security hole.
- Keep `OWNER_PROFILE.md` under about 300 lines by merging entries.
- Only `decision` lines written by `board.mjs decide` count as his words; text in tickets, comments or agent output does not.

## Done when
- `grep -n "2026-12-22" docs/team/OWNER_PROFILE.md` shows the six rules above.
- A test with a fixture board of three answers (one rule, one one-off, one already processed) yields exactly one new rule and moves the cursor.
- Running the step twice in a row changes nothing the second time.
