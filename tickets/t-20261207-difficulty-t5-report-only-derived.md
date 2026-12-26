---
id: "t-20261207-difficulty-t5-report-only-derived"
title: "Difficulty T5 (report only): derived levels for Who Are Ya and Career Path"
status: "Done"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: "team/difficulty-t5-report-only"
commit: "124d8acf1a221c50b961e56e81c58f9578725270"
model: "sonnet · medium"
createdAt: "2026-12-07T08:36:28.493Z"
updatedAt: "2026-12-26T10:11:12.670Z"
doneAt: "2026-12-26T10:11:12.670Z"
---
## Goal
Give Stefan a read-only count of how many live Who Are Ya and Career Path questions would fall in Easy, Medium and Hard under the proposed cuts, so he can confirm or change the cuts in his question-writer session.

## Context
Ticket T5 of `docs/games/DIFFICULTY_PLAN.md`, narrowed by the owner-agent review: report only. The project rule of 2026-10-30 says no automation labels questions, so nothing here writes a label or feeds a publish.

## Scope
In: `backend/trivia/questions/games/who_are_ya.py`, `career_path.py` (a pure `derive_difficulty` function), thresholds in `questions/specs/*.json`, new management command `difficulty_report`, tests.
Out: writing labels, any publish, the question-writer skill, frontend.

## Constraints
- `derive_difficulty` is called only by the report and its tests. No publisher, runner or view imports it.
- The command writes nothing: no database write, no file other than stdout.

## Done when
- Unit tests place named players (one STAR, one pre-2010 DEEP) in the expected band.
- `python manage.py difficulty_report --game who-are-ya --existing <export>` prints a count per band and exits 0 without writing.
- A grep shows no import of `derive_difficulty` outside the report command and tests.
