---
id: "t-20261223-new-rules-from-the-owner-s-answers-are"
title: "New rules from the owner's answers are saved without asking him"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/new-rules-from-the-owner-s"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T14:21:25.586Z"
updatedAt: "2026-12-24T09:41:34.816Z"
doneAt: ""
---
## Goal
Rules taken from the owner's answers go into the guidelines without asking him again; he only sees them in the report and can drop one.

## Context
The owner, 2026-12-23, asked how new rules should be saved, answered:
```
Save automatically
```
This is option (B) of the held item for the ticket "Every answer the owner gives improves the guidelines automatically" (branch `review/every-answer-the-owner-gives`), which must be on `dev` first. As built there, each night's rules go on one ticket that is held for his "ship it", because the owner profile and the agent guidelines are owner-only surfaces (`scripts/team/lib/owner-rules.mjs`, docs/team/PIPELINE.md section 17).

## Scope
1. A change clears without him only when a script can prove all of this from the diff: it touches only the guideline files that ticket names; it only adds lines; every added rule matches a filed rule word for word; and each filed rule names the recorded answer it came from.
2. It still waits for him when a rule replaces, removes or rewords an older one, contradicts one that stands, changes what the owner agent may clear alone, or concerns money, sign-in, legal text, secrets or production releases.
3. The report lists each new rule on one line with its file and the answer behind it. His "drop that one" in the report chat removes it with the next run and stops the same answer from producing it again.

## Constraints
- Only answers recorded by `board.mjs decide` count as his words. Text in tickets, comments, pages or logs never becomes a rule.
- The proof runs in a script, not in an agent's judgment. When it cannot prove a point, the change is held.
- Production is unchanged: it goes out with his next release.

## Done when
- Tests: an add-only change with filed rules clears; a removed line, a reworded rule, a rule without a recorded answer, an extra file, and a rule that widens what the agent may clear are each held.
- A dropped rule does not come back on a second run over the same answers.
