---
id: "t-20261207-difficulty-t10b-report-tic-tac-toe"
title: "Difficulty T10b: report Tic-Tac-Toe boards whose results contradict their label"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "difficulty-plan 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:32.450Z"
updatedAt: "2026-12-07T08:36:32.450Z"
doneAt: ""
---
## Goal
List the Tic-Tac-Toe boards whose solve rate contradicts their label (an Easy board players fail more than a Hard one), so Stefan can relabel them in a question-writer session.

## Context
Ticket T10b of `docs/games/DIFFICULTY_PLAN.md`. Depends on T1. 278 boards went live unchecked on 2026-10-30, so some labels are probably wrong. Relabelling is question data and stays with the owner; this card only reports.

## Scope
In: `backend/trivia/questions/calibration.py` (`source="label"`), `admin_questions.py` (read endpoint or command output), tests.
Out: changing any label, any publish, the labeler UI.

## Constraints
- Read-only: no label, question or stats row is written.
- A board with too few plays to judge is listed as "not enough data", never as a contradiction.

## Done when
- With seeded `QuestionStats` rows, `monotonic()` on label bands returns the expected result and the report lists exactly the seeded contradicting boards (test).
- The report states the minimum play count it used.
