# UI check: live code, games part A

Games: Tic-Tac-Toe, Series Winner, Name the NBA Club, Guess the MVP (+ the all-games shell check).
Code: `main` @ `8099a09`, production build run locally (not against swishquest.com itself). Run `20261225-1150`, 2026-12-25.

## Result

- **Automated checks: 99 ran, 99 passed**, 132 skipped (no clock / give-up / daily mode in these games; wrong, partial, timeout and latency run on 3 core screen sizes only).
- **Issues: 10** (major 1 · minor 4 · polish 5). Passing checks did not find them; they come from warnings, screenshots and hand probes.
- **`dev` fixes 1 of 10** (M2). The other 9 are unchanged on `dev`.

**Recommendation:** fix 008 first. It hits every player who types a few letters and taps Confirm. Take 001, 002 and 003 with it (cheap). 004–006 are optional copy. 007 and M1 only matter if your touch standard is 44 px (they pass WCAG's 24 px).

## Issues

| id | severity | game | screens seen | picture | fixed on dev? |
|---|---|---|---|---|---|
| 008 | major | Tic-Tac-Toe, Name the Club, Guess the MVP | phone 390, desktop 1366 | 008-suggestion-list-stays-open.jpg | no |
| 001 | minor | Guess the MVP | all 7 | 001-guess-mvps-confirm-live.jpg | no |
| 002 | minor | Name the Club | all 7 | 002-name-logo-confirm-live.jpg | no |
| 003 | minor | Tic-Tac-Toe | phones, tablet 768 | 003-tictactoe-name-lines-apart.jpg | no |
| M2 | minor | Guess the MVP | all | M2-guess-mvp-title-wrong.jpg | **yes** |
| 004 | polish | Guess the MVP | all 7 | 004-guess-mvps-season-twice.jpg | no |
| 005 | polish | Guess the MVP | all | 005-guess-mvps-placeholder.jpg | no |
| 006 | polish | Name the Club | all | 006-name-logo-placeholder.jpg | no |
| 007 | polish | all four | phones, tablets | 007-info-button-30px.jpg | no |
| M1 | polish | Tic-Tac-Toe | phones, tablets | M1-tictactoe-end-buttons-38px.jpg | no |

001–008 are validated `UIC-20261225-1150-00N` findings (an assertion fails on this code). M1 was measured by the run but needs a finished game, so it has no assertion. M2 was seen on the run's screenshots.

### 008 · major · Suggestion list stays open after Confirm
- **Now:** type 2+ letters, tap Confirm with the list open. The list stays open: the answer ("It was …") prints on top of the first suggestion, Close game is covered, the list is **still open in the next round**, and tapping outside does not close it.
- **Expected:** closes on Confirm, on a new round and on a tap outside.
- **Where:** `src/components/AutoCompleteInput.tsx:45`. It closes only on picking a suggestion, Enter, Escape or Tab.
- **Why no check caught it:** the test harness presses Escape before Confirm (`scripts/ui-check/games/helpers.mjs:154`), which works around the bug. That is a gap in the check too.
- **Wider:** the same component is used by other games (Contexto, Career Path, Fan Favorites, Who Are Ya, Starting Five and hidden ones). Likely affected; not tested here.

### 001 / 002 · minor · Confirm stays live while the answer is shown
- **Now:** after answering, Confirm stays bright and the field editable for 1.5–1.8 s. A press does nothing; text typed then is wiped.
- **Expected:** disabled until the next round (Series Winner locks its cards).
- **Where:** `src/Game Renderers/GuessMvps.tsx:215`, `src/Game Renderers/NameLogo.tsx:301`.

### 003 · minor · Two-line player names are spread apart
- **Now:** in solved cells "Jermaine / O'Neal" reads as two separate lines (24 px line pitch for ~11 px text).
- **Where:** `src/styles/TicTacToe.css:176` (`.ttt-cell-swap` inherits line-height; the 1.1 on the inline span is ignored).

### M2 · minor · Title says "Guess the MVP", questions ask other awards
- **Now:** "Guess the MVP" asks for Sixth Man, Defensive Player, Rookie of the Year, Finals MVP.
- **dev:** already renamed to "Guess the Award Winner". Needs only a promote.

### 004 · polish · Season printed twice
Eyebrow "2023-24" right above "…in 2023-24?". `GuessMvps.tsx:190`.

### 005 / 006 · polish · Placeholder style differs
"Guess the Player..." and "Guess the Team..." vs Tic-Tac-Toe's "Name a player…" (casing and ellipsis). `GuessMvps.tsx:199`, `NameLogo.tsx:286`.

### 007 · polish · Info button is 30×30 px on touch
Next to every game title. `src/styles/MiniGame.css:116`.

### M1 · polish · End buttons are 38 px tall on touch
Play again / Share result / Close game in Tic-Tac-Toe's end panel. `.btn-sm`, `src/styles/ui.css:26`.

## Seen and not counted
- Close game and "Report a problem" links are under 44 px; their 24 px hit area is deliberate in the CSS.
- Full-screen results (three games) lay out buttons differently from Tic-Tac-Toe's in-place end: intended and tested.
- A 0-point game ends with "No points this round" although it was five rounds. Wording opinion.

## Caused by the container, not the site
- `cdn.nba.com` and Wikimedia are blocked here (warnings on Who Are Ya during the shell check).
- Chromium build is newer than the one the repo pins.
- A first full run was thrown away: the local relay had been shut down under it. Nothing from it is used.

## Not covered
- swishquest.com itself (game checks never run against the live site); real iOS Safari or Android devices.
- Online play, idle screens and pages outside these four games (other sessions).
- 008 was probed on 2 of 7 screen sizes; the code has no size condition.
- Screenshot review was a sample, not every shot of every state.
- Board tickets: dry run only, nothing written.
