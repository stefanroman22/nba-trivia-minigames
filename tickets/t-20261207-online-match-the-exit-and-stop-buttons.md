---
id: "t-20261207-online-match-the-exit-and-stop-buttons"
title: "Online match: the exit and stop buttons are too small to tap (18 px tall)"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: "trivial"
target: "dev"
source: "browser check 2026-12-07"
needsOwner: false
paused: false
attempts: 0
branch: "team/online-match-the-exit-and"
commit: "ab90d19873bdd41dfe2bb3a417f06ebf4c95154f"
model: "sonnet · medium"
createdAt: "2026-12-07T08:36:49.064Z"
updatedAt: "2026-12-10T01:52:38.097Z"
doneAt: "2026-12-10T01:52:38.097Z"
---
## Goal

The small text buttons under an online match ("Exit game", "Leave room", "Close room", "Change game", "Stop match") are easy to hit with a thumb.

## Context

A browser run of the checks on 2026-12-07 measured `.om-exit` at about 63×18 CSS px on a phone. That is under the 24×24 minimum of WCAG 2.5.8 that the `tap-target` rule of `scripts/ui-check/CHECKS.md` enforces, and far under the 44 px the app uses for touch elsewhere. When two of them sit side by side (`.om-exitrow`: "Change game" and "Stop match") a miss stops the match for both players.

- Style: `src/styles/Multiplayer.css:230` (`.om-exit`) and the `.om-exitrow` rule next to it.
- Used in `src/components/MultiPlayer/OnlineMatch.tsx:92-97` and `:232`.

## Scope

In: the hit area and spacing of `.om-exit` and `.om-exitrow` (padding, min-height, gap). The look stays a quiet underlined text link.
Out: the wording, what the buttons do, any other multiplayer control.

## Constraints

- Keep the text size and colour; grow the hit area with padding and min-height, not the font.
- The match layout must not shift: check the board and the score row do not move on phone-390 and desktop-1366.
- `docs/GAME_DESIGN_CONSTRAINTS.md` applies (spacing tokens).

## Done when

- Every `.om-exit` button is at least 44 px tall on touch viewports and at least 24×24 px everywhere, with at least 12 px between the two buttons of `.om-exitrow`.
- `node scripts/ui-check/run.mjs --only "MP-MATCH-01,MP-PROP-02" --vp all --mode dev` passes with no `tap-target` or `tap-target-touch` entry for `.om-exit`.
