---
id: "t-20261223-wordle-1v1-enter-does-nothing-right"
title: "Wordle 1v1: Enter does nothing right after pressing Play"
status: "Backlog"
priority: "P2"
category: "Bug"
difficulty: ""
target: "dev"
source: "team run 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T19:54:51.958Z"
updatedAt: "2026-12-23T19:54:51.958Z"
doneAt: ""
---
## Goal
After pressing "Play 1v1", a player can submit a Wordle guess with Enter without clicking the board first.

## Context
Seen by the upgrade check on 2026-12-23 while driving a 1v1 Wordle match: after "Play 1v1" the button keeps keyboard focus, and Wordle ignores Enter while a button has focus. The same code is on `main` and `dev`. Not yet reproduced by hand: reproduce first.

## Scope
Find where the Wordle renderer ignores Enter and why focus stays on the button; fix for online and single-player.

## Constraints
Read `docs/GAME_DESIGN_CONSTRAINTS.md`. Keep Enter on a deliberately focused button working.

## Done when
A check starts a 1v1 Wordle match with the mouse, types a word and presses Enter, and the guess is submitted, on desktop.
