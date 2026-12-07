---
id: "t-20261207-owner-game-data-wordle-daily-word-is-an"
title: "[owner · game data] Wordle: daily word is an obscure surname 96% of the time"
status: "Backlog"
priority: "P1"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 C-01"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:20.377Z"
updatedAt: "2026-12-07T08:36:20.377Z"
doneAt: ""
---
## Goal
The daily Wordle word is a surname most NBA fans know, so the game is winnable by knowledge and not by luck.

## Context
Independent review, 2026-12-07. `backend/trivia/wordle_daily.py:43-67` (`candidate_words` / `_pick_word`) draws uniformly from every 5-letter surname in the player index: 535 words, of which fame tier 1 has 7, tier 2 has 7, tier 3 has 5, tier 4 has 484, and 32 are not in the index at all. Guesses are not checked against a word list (`src/Game Renderers/Wordle.tsx:83-118`).

## Scope
In: which surnames may be the daily word, and the same list for the online Wordle (`/trivia/wordle/`).
Out: the Wordle UI, scoring, the daily lock.

## Constraints
This changes game data. Rule of 2026-10-30: question data is decided only in a question-writer session the owner starts. Needs the owner's decision on the cut-off (suggested: fame tier 3 or better from the curated dataset, about 19 words today, which is too few: decide whether to add first names or 6-letter days).

## Done when
- The owner has chosen the word pool rule.
- `python manage.py test trivia` has a test that every candidate word meets that rule.
- Solo and online Wordle draw from the same list.
