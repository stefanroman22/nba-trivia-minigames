---
id: "t-20261224-a-share-link-that-challenges-a-friend"
title: "A share link that challenges a friend on the same round, first on Guess the Series Winner"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "marketing proposal P-11"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-24T01:09:50.091Z"
updatedAt: "2026-12-24T01:09:50.091Z"
doneAt: ""
---
## Goal
A player who finished a round can send a link that opens that same round, so the friend can try to beat the score they were sent. Today "Share result" opens the game with a different round, so the score cannot be answered.

## Context
Owner question first: should a share be able to challenge a friend on the same round?

From marketing proposal P-11 (`docs/marketing/proposals.md` on `dev`). HoopGrids and Ballrs do this, known from search results only. "Share result" is on every visible game since 2026-12-23 (`src/components/GameResult.tsx`, `src/components/ScorePanel.tsx`); its text and link format is owner decision D5. How often shares bring visits is not measured yet.

## Scope
In: a pilot on one single-player game, Guess the Series Winner; the link opens the round just played, and the end screen shows both scores side by side. The pilot is shown to the owner before any other game gets it.
Out: the two daily games (everyone already has the same puzzle), online play, other games, the approved result text (D5).

## Constraints
- A challenge replay earns no points, for a guest or a signed-in player: otherwise a known round could be replayed for the leaderboard.
- The link never holds or shows an answer. The sender's score in it is a claim, so it is shown and never stored or ranked.
- No account needed on either side, no new personal data stored, no change to question data. If a round cannot be addressed without one of these, stop and report.
- The canonical URL stays clean (D5).

## Done when
- A new ui-check id in `scripts/ui-check/CHECKS.md` finishes a round of `/series-winner`, copies the link, opens it in a fresh browser context and finds the same round; `node scripts/ui-check/run.mjs --only "<that id>" --vp all --mode dev` passes.
- A backend test shows that a finished challenge replay adds no points.
- Screenshots of the end screen with both scores at 360x640, 390x844 and desktop.
