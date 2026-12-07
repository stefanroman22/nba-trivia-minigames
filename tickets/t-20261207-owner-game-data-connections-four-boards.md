---
id: "t-20261207-owner-game-data-connections-four-boards"
title: "[owner · game data] Connections: four boards have a second valid solution"
status: "Backlog"
priority: "P2"
category: "backend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 B-09"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-07T08:36:10.143Z"
updatedAt: "2026-12-07T08:36:10.143Z"
doneAt: ""
---
## Goal
Each Connections board has exactly one correct grouping, so the game never answers "One away!" to a grouping that is true.

## Context
Independent review, 2026-12-07. The game is hidden today; this matters the day it is un-hidden. In `backend/trivia/data/connections.json` a two-tile swap keeps every group true on:
- cn-022: Hakeem Olajuwon (DPOY 1993, 1994) with Alonzo Mourning (1990s center)
- cn-023: Yao Ming (2000s All-Star) with Pau Gasol (Hall of Fame 2023)
- cn-026: Stephen Curry (scoring titles 2016, 2021) with Russell Westbrook; Rodman also fits "Multiple-time DPOY"
- cn-032: Kyle Lowry (6x All-Star 2015-20) with Klay Thompson
Doubtful: cn-024 (Vince Carter under "2010s Dunk Contest stars"; he won in 2000) and cn-037 (overlapping "The ___" nicknames).
The validator passes all 60 boards because it skips labels it cannot derive.

## Scope
In: those six boards. Out: the renderer.

## Constraints
Game data: fixed only in a question-writer session the owner starts.

## Done when
- For each listed board no two-tile swap leaves all four group labels true.
- The validator reports labels it could not check instead of passing them silently.
