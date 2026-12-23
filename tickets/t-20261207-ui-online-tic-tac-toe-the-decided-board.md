---
id: "t-20261207-ui-online-tic-tac-toe-the-decided-board"
title: "UI: Online Tic-Tac-Toe: the decided board and You win! / Draw! banner is replaced by the results at once (+3)"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "migrated 2026-12-07, was ui-check fp:c97e4ae4239a,1f93576360b3,0a9ca32af74c,faa7eb801d7c ids:UIC-20261101-0226-001,UIC-20261101-0226-003,UIC-20261101-0226-006,UIC-20261101-0226-007 run:20261101-0226"
needsOwner: false
paused: false
attempts: 1
branch: "team/ui-online-tic-tac-toe-the"
commit: "b91f060c26c0f870ca773871b1d48a0134cef8b9"
model: "sonnet · medium"
createdAt: "2026-12-07T08:35:37.585Z"
updatedAt: "2026-12-23T12:34:54.341Z"
doneAt: "2026-12-23T12:34:54.341Z"
---
> Moved from the Notion board on 2026-12-07. Its `findings.json` attachment did not move with it, so verify with the ui-check ids named under Acceptance (`node scripts/ui-check/run.mjs --only "<ids>" --vp all --mode dev`), not with `verify.mjs --from`. It ships to `dev` like any ticket. Two earlier pipeline attempts failed; the reason was not recorded.

UI check run 20261101-0226 (prod build · code main@710a6a0) found 4 open finding(s) that share files or acceptance checks, so they are fixed together by frontend-engine. Target: main.

Regression: these came back after https://app.notion.com/p/ui-check-Contexto-stage-shrinks-50-px-on-the-first-guess-then-grows-48-50-px-per-guess-row-15-4042cfb1c59581cabccbf099a0d01590 (Done, commit 769cdcc on origin/main).

## Findings

### UIC-20261101-0226-001 · Online Tic-Tac-Toe: the decided board and You win! / Draw! banner is replaced by the results at once

major · frontend · flow · route /tictactoe · viewports pairA, pairB, pairC, pairD · state: playing, the duel is decided (win, loss or draw), both players

Current: The relay settles a duel in the same tick as its last move and MATCH\_RESULT switches to the results screen immediately, so TicTacToe's 1800 ms banner hold never plays. The mover sees no banner (0 ms on phone-360, phone-414, tablet-768, desktop-1366 hosts, including 'Draw!'); the other player sees 'You win!' / 'Opponent wins' / 'Draw!' and the decided board for 333-348 ms only (phone-390, tablet-1280, desktop-1920 joiners). Expected at least 1000 ms.

Expected: Both players see the decided board and its banner for about 1.8 s (at least 1000 ms) before the results replace it.

Evidence: check MP-RESULT-02 · decided board (banner) on screen 0 ms host / 348 ms joinerms @phone-390; decided board (banner) on screen 337ms @desktop-1366 · selector .ttt-banner

<image source="notion-file-block://40b2cfb1-c595-810f-a9aa-f9dc012ed361/c0010453-cc28-4e24-9172-22287171fdc5?space_id=af32cfb1-c595-81b7-8a30-0003e70f938a&name=MP-RESULT-02.jpg">
UIC-20261101-0226-001 MP-RESULT-02
</image>

- shot (run dir): shots/MP-RESULT-02/mp@pairA-host-playing.jpg
- shot (run dir): shots/MP-GAME-tictactoe/mp@pairA-host-lobby.jpg

Files:

- src/context/MultiplayerContext.tsx:563 — matchResult socket handler dispatches MATCH\_RESULT at once, cutting the renderer's held banner
- src/Game Renderers/TicTacToe.tsx:375 — the 1800 ms hold (later(onGameEnd, 1800)) that never gets to show

How to fix:

- Change: In the matchResult handler, when the current phase is playing and state.turnState is decided (winnerUid or draw), defer dispatching MATCH\_RESULT until the decided board has been visible \~1800 ms (setTimeout of 1800 minus time since the deciding turnState), then dispatch
- Change: Keep the deferred timer cancelled on leave / opponentLeft / matchRestart so a stale result cannot fire
- Change: Make sure the mover sees the banner as well: the deciding turnState must render the banner before the result arrives
- Reuse: the existing 1800 ms hold in TicTacToe.tsx
- Reuse: later() timer helper
- Rules: MP-3, MP-8

Acceptance:

- The duel-banner lines of MP-RESULT-02 and MP-GAME-tictactoe disappear: the banner and the decided board stay on screen at least 1000 ms on both players' screens
- check MP-RESULT-02 @ mp@pairA, mp@pairB, mp@pairC, mp@pairD passes
- check MP-GAME-tictactoe @ mp@pairA passes
- verify: node scripts/ui-check/verify.mjs UIC-20261101-0226-001 --from \<attached findings.json> --mode dev

### UIC-20261101-0226-003 · Tic-Tac-Toe stage flickers 1.4 px while cells are claimed at 360 px

minor · frontend · layout · route /tictactoe · viewports phone-360 · state: perfect, turns 4-9 (a cell claimed per turn)

Current: .stage-shell alternates 432 -> 433.4 -> 432 px (1.4 px) on turns 4, 5, 6 and later while the board fills, at phone-360 only. A static check (select a cell, submit a wrong name, 2.5 s, watch .stage-shell) does not move it, so the trigger is a claimed cell (name swap, score digits 9 -> 131) and not the popup or the selection.

Expected: Stage height constant while playing (Rule 6.2): 0 px change on every turn.

Evidence: check GM-tictactoe-perfect · stage height change 432 -> 433.4px @phone-360 · selector .stage-shell

<image source="notion-file-block://40b2cfb1-c595-8192-8b05-c3b2efe0d84f/2c335f2f-9439-464a-8e5c-6effde534c21?space_id=af32cfb1-c595-81b7-8a30-0003e70f938a&name=GM-tictactoe-perfect.jpg">
UIC-20261101-0226-003 GM-tictactoe-perfect
</image>

- shot (run dir): shots/GM-tictactoe-perfect/games@phone-360-resized-turn5.jpg
- shot (run dir): shots/GM-tictactoe-perfect/games@phone-360-resized-turn6.jpg

Files:

- src/styles/TicTacToe.css:68 — the header track is content-sized (minmax(..., auto)); the only grid track that can change height. The three cell rows are fixed minmax(0, clamp(48px, 9dvh, 88px)).
- src/Game Renderers/TicTacToe.tsx:132 — claimed cell swaps its content through SwapText inside a scaling motion.button; the status row score is the other element that changes on every claim

How to fix:

- Change: Find the element that moves: run GM-tictactoe-perfect at phone-360 (or log getBoundingClientRect of .ttt-grid, .gf-status and .gf-inputrow before/after a claim) and fix that one box.
- Change: If it is the header track: give it a fixed height (the two-line label height already computed in the min() term) instead of auto, so a wrapped label never changes it.
- Change: If it is the status row: reserve the score width/line-height (ScorePanel's --digits reserve) so 1 -> 3 digits cannot change the line box.
- Reuse: ScorePanel in src/components/ScorePanel.tsx (AnimatedNumber reserves its final width)
- Reuse: GameFrame slots in src/components/ui/GameFrame.tsx
- Rules: RULE 6.2, RULE 4.4

Acceptance:

- GM-tictactoe-perfect on games@phone-360 no longer lists the \`stage-resized\` line for .stage-shell (all other lines of that check stay as they are).
- check GM-tictactoe-perfect @ games@phone-360 passes
- verify: node scripts/ui-check/verify.mjs UIC-20261101-0226-003 --from \<attached findings.json> --mode dev

### UIC-20261101-0226-006 · Rejected-move notice covers the turn label and clock in online Tic-Tac-Toe on phones

minor · frontend · layout · route /tictactoe · viewports phone-390 · state: playing, joiner's turn, a refused move

Current: On phone-390 the warn notice "\<name> doesn't fit that square." is absolutely placed at the top of .om (top: calc(6px - stage-pad)) and sits on top of .ttt-turn (YOUR TURN) and .ttt-clock while the 25 s turn clock runs (3.2 s each time).

Expected: A notice never hides the turn label or the clock: it appears in a spot that is clear of them (below the board, or in the renderer's own feedback popup).

Evidence: check MP-GAME-tictactoe · notice over turn label and clock covered @phone-390 · selector .om-notice

<image source="notion-file-block://40b2cfb1-c595-8110-823b-f0fcb0633082/1928a0fa-f1d1-4e7b-b44f-f16994417f24?space_id=af32cfb1-c595-81b7-8a30-0003e70f938a&name=MP-GAME-tictactoe.jpg">
UIC-20261101-0226-006 MP-GAME-tictactoe
</image>

- shot (run dir): shots/MP-GAME-tictactoe/mp@pairA-joiner-rejected.jpg

Files:

- src/components/MultiPlayer/OnlineMatch.tsx:246 — NoticeBar is rendered over the top of .om for every phase
- src/styles/Multiplayer.css:305 — .om-notice absolute at top:-6px (phone: calc(6px - var(--stage-pad)))
- src/context/MultiplayerContext.tsx:630 — turnReject becomes a global NOTICE

How to fix:

- Change: Show a turnReject on the playing stage below the turn row/board (or in the game's own flashPopup, as the solo 'doesn't fit' feedback does) instead of the top overlay, when the phase is playing
- Change: Or keep the overlay but give the playing stage a reserved notice row above the turn/clock row so nothing is covered
- Reuse: flashPopup in TicTacToe.tsx
- Reuse: AutoHeight
- Rules: UI-12, MP-3

Acceptance:

- The notice-covers lines of MP-GAME-tictactoe disappear on phone-390 (joiner)
- check MP-GAME-tictactoe @ mp@pairA passes
- verify: node scripts/ui-check/verify.mjs UIC-20261101-0226-006 --from \<attached findings.json> --mode dev

### UIC-20261101-0226-007 · Online results/play 'Exit game' link is 18 px tall

minor · frontend · a11y · route /series-winner · viewports pairB · state: results (also playing, waiting) of an online match

Current: .om-exit is a text link with no padding: 54×18 px on desktop-1920 (joiner), 66×18 px on phones/tablets (touch warnings on every online game page, with .om-review 124×32).

Expected: At least 24×24 px (WCAG 2.5.8), ideally 44 px tall on touch.

Evidence: check MP-PROP-01 · om-exit size 54×18px @desktop-1920 · selector div.stage-inner > div > div.om > div.om-stage.om-stage--results > button.om-exit

<image source="notion-file-block://40b2cfb1-c595-8179-b757-ed386c9cfb1f/405ccafa-55d0-4a36-a0d9-8623537d1e5d?space_id=af32cfb1-c595-81b7-8a30-0003e70f938a&name=MP-PROP-01.jpg">
UIC-20261101-0226-007 MP-PROP-01
</image>

- shot (run dir): shots/MP-PROP-01/mp@pairB-joiner-tap-target-1.jpg

Files:

- src/styles/Multiplayer.css:230 — .om-exit has font-size 12px and no padding / min-height

How to fix:

- Change: Give .om-exit padding (e.g. 6px 10px with negative margin to keep the visual spacing) or min-height: 24px; inline-flex centring
- Change: On (pointer: coarse) raise to min-height 44px
- Rules: WCAG 2.5.8

Acceptance:

- The tap-target line for button.om-exit on /series-winner disappears from MP-PROP-01 on mp@pairB
- check MP-PROP-01 @ mp@pairB passes
- verify: node scripts/ui-check/verify.mjs UIC-20261101-0226-007 --from \<attached findings.json> --mode dev

## Pipeline

- Engine protocol: "Fixing a UI-check finding" in .claude/agents/frontend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from \<attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule\|route\|selector):
- c97e4ae4239a = duel-banner\|/tictactoe\|.ttt-banner
- 1f93576360b3 = stage-resized\|/tictactoe\|.stage-shell
- 0a9ca32af74c = notice-covers\|/tictactoe\|.om-notice
- faa7eb801d7c = tap-target\|/series-winner\|div.stage-inner > div > div.om > div.om-stage.om-stage--results > button.om-exit
