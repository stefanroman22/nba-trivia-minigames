---
id: "t-20261207-keyboard-focus-is-lost-when-confirm-or"
title: "Keyboard: focus is lost when Confirm or a choice button disables itself"
status: "In progress"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 C-14 follow-up"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: "sonnet · medium"
createdAt: "2026-12-07T08:36:14.248Z"
updatedAt: "2026-12-24T01:16:49.647Z"
doneAt: ""
---
## Goal
A keyboard player keeps their place: after confirming an answer or picking a choice, focus stays on a sensible control instead of dropping to the page.

## Context
Independent review, 2026-12-07. Buttons that set `disabled` while focused lose focus. Series Winner was fixed with `aria-disabled` on 2026-12-07. The same pattern remains in the shared input row (Confirm is `disabled` when the field is empty: Name the Logo, Starting Five, Fan Favorites, Contexto, Career Path, Tic-Tac-Toe, Guess the MVP) and in choice buttons (Connections tiles, Heatmap cells, Bingo cells, PackFive).

## Scope
In: solve it once in `Button` / `GameFrame.InputRow` (`aria-disabled` plus a guarded handler), and apply the same to the choice buttons listed.
Out: visual styling: a disabled-looking button must look exactly as it does today.

## Done when
- Keyboard only, on each listed game: Tab to Confirm, submit, focus is still on a control of the game.
- ui-check games suite passes on all 7 viewports.
