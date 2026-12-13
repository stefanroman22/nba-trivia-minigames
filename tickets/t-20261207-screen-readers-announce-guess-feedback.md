---
id: "t-20261207-screen-readers-announce-guess-feedback"
title: "Screen readers: announce guess feedback once, from the shell"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 B-05 A-11"
needsOwner: false
paused: false
attempts: 0
branch: "team/screen-readers-announce-guess"
commit: "9c4c06e79669a75351fe196578ab0ec6f0f6b8c6"
model: "opus · medium · plan sonnet"
createdAt: "2026-12-07T08:36:08.070Z"
updatedAt: "2026-12-13T09:57:15.089Z"
doneAt: "2026-12-13T09:57:15.089Z"
---
## Goal
A blind player hears whether each guess was right, and what the answer was, in every game, exactly once.

## Context
Independent review, 2026-12-07. The shell's `.feedback-slot` (`src/views/MiniGame.tsx`, about line 433) is `aria-hidden="true"` and every `SubmitGuessPopup` portals into it, so no game announces its feedback. As a stop-gap on 2026-12-07 four renderers got their own polite status regions (Wordle, Series Winner, Starting Five, Name the Logo). Who Would Win already had one.

## Scope
In: make the shell slot (or a visually hidden mirror beside it) `role="status" aria-live="polite"`, then remove the per-game regions added on 2026-12-07 so nothing is read twice. Lives and hearts counters get `role="img"` where they only have an `aria-label`.
Out: any visible change.

## Done when
- With a screen reader on `/fan-favorites`, `/guess-mvps`, `/career-path` and `/wordle`: one announcement per guess.
- No pixel change at 390x844 and 1366x768 (ui-check games suite passes).
