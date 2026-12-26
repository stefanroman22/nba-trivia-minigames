---
id: "t-20261222-owner-agent-clears-the-clear-cases"
title: "Owner agent clears the clear cases itself, security fixes included"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: "team/owner-agent-clears-the-clear"
commit: "cf882423571186d97f9280d3c9a8b94f4ae68671"
model: "opus · medium · plan fable"
createdAt: "2026-12-22T07:39:14.474Z"
updatedAt: "2026-12-26T10:11:31.855Z"
doneAt: "2026-12-26T10:11:31.855Z"
---
## Goal
The owner agent (`stefan`) settles the clear cases itself, so the owner's inbox holds only decisions that need him.

## Context
Owner's words, 2026-12-22. Item 3 (wrong Starting Five positions): `Yes - should have been answered by agent Stefan`. He then answered "same as 3" to items 2, 8, 32, 33, 36, 37 and 38, and:
```
15. Ship it - any secrutiy issue with clear info and action should be automatically published by virtual agent Stefan
24. Fix them and ship again should already be okayed by Stefan agent
```
What those items were: wrong or ambiguous question data (2, 3); a daily game that survives a reload (8); ad slots and the consent button while the ads flag is off (32, 33); a button already proven on other games (36); dependency and workflow fixes from the security scan (15, 24, 37); a read-only SEO script (38).
Today `scripts/team/lib/owner-rules.mjs` `OWNER_ONLY` holds every one of these by path, whatever the change does. The gate: `docs/team/PIPELINE.md` §17.

## Scope
In: replace the all-or-nothing hold with classes the agent may clear, each decided by the script from the diff, not by the agent's word:
1. Security fixes with a named finding and a named fix: dependency and lockfile updates within the same major version, and fixes confined to the files the finding names. Cleared and promoted.
2. Code on an ads path when `NEXT_PUBLIC_ADS_ENABLED` stays off and no publisher id, flag default or legal text changes.
3. Read-only scripts and scheduled checks (no new secret, no wider workflow permission, no deploy step).
4. Questions about data that is plainly wrong: the agent answers "fix it" instead of asking him.
5. A finished card whose only open point is an environment that could not test it: the agent decides on the evidence from the other games or screens.
Also: when the scanner flags a value that is a test fixture or a documented development default, the agent marks it as a false positive with a reason instead of opening a "revoke" item. The two in item `i-20261212-revoke-2-leaked-credentials-at-the` look like that and need confirming.
Update `CLAUDE.md`, §17, `owner-review` and `OWNER_PROFILE.md` to match.
Out, still his: money, sign-in and permissions, database migrations, the relay, new legal purposes or data collection, switching ads on, new modes and points, motion timings, writing new questions.

## Constraints
- Data corrections: his answer moves the decision to the agent. It does not say that automation may write or publish questions, so the 2026-10-30 rule for new questions and for publishing stays. If the build needs that to change, hold with that one question.
- The gate, its rules and the `stefan` agent's own files stay on the owner-only list: the agent never widens its own authority.
- A path that matches no class is held, as today.

## Done when
- Unit tests in `scripts/team/lib` replay the seven approved diffs above: 8, 24 without its relay part, 32, 33, 36, 37 and 38 clear; a migration, a relay change, a new privacy purpose and a flag switched on are held.
- `promotable()` accepts a cleared class 1 commit and still refuses every held surface.
