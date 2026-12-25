# UI check, live code: games part B

- Code tested: `main` @ `8099a09` (what swishquest.com runs), local prod build. Run `20261225-1135`, mode prod.
- Games: Fill in the Starting 5, NBA Wordle, Fan Favorites, Career Path. Suite `games`, 7 viewports.
- Checks: **95 passed, 0 failed, 129 skipped**. Judge: 1 validated finding, 0 rejected.
- `dev` compared at `04b1a28`: **none of the issues below is fixed there.**
- Nothing was fixed, no tickets were written (board push was a dry run; it would create 1 card for 001).

## Issues

| id | severity | game | screens | what is wrong | proof | fixed on dev? |
|---|---|---|---|---|---|---|
| GB-002 | major | Starting 5 | phones 360 / 390 / 414 | "Play again" leaves you at the bottom of the new board | hand-measured | no |
| UIC-20261225-1135-001 | minor | Wordle | phone 360 / 390, desktop 1366 | keys show the result before the tiles flip | validated by the pipeline | no |
| GB-003 | minor | Fan Favorites | desktop 1366, phone 390 (longer boards) | "Not on the board" appears below the screen | hand-measured | no |
| GB-004 | polish, your call | Fan Favorites | all | end board is orange / grey, not green / red | code + screenshot | no |

Only 001 passed the validation step. GB-002 to 004 were reproduced by hand with scripts; the severity on them is a judgement.

### GB-002 (major): "Play again" leaves the new game off screen

Picture: `002-starting-five-replay-off-screen.jpg`

- Steps: phone, finish a Starting 5 game, scroll to "Play again", press it.
- Now: the page keeps its scroll position (about 780 to 840 px). Matchup, score and lives of the new game are about 450 to 550 px above the screen. You see the last card, the multiplayer panel and "How to play".
- Expected: the new matchup is in view.
- Measured: stuck on 360x720, 390x664, 414x715. Fine on 768, 1280 and 1920 wide. 1366x657 was fine in the hand retry, but one screenshot from the suite shows it scrolled past the matchup there too.
- Code: `src/views/Trivia/MiniGame.tsx:278` `handleStart` does not scroll; `handleRestart` (:326, Close game) does.
- Fan Favorites and Career Path did not show this.

### UIC-20261225-1135-001 (minor): Wordle gives the result away early

Picture: `001-wordle-keys-before-tiles.jpg`

- Steps: type a guess, press Enter.
- Now: the keyboard keys change colour at once. The tiles reveal over the next 1.75 s.
- Expected: keys change after the row has finished flipping.
- Code: `src/Game Renderers/Wordle.tsx:212`. `dev` edits this file but not the key colouring.

### GB-003 (minor): wrong-answer message off screen

Picture: `003-fan-favorites-message-below-fold.jpg`

- Steps: Fan Favorites on a 1366x657 window (common laptop), do not scroll, submit a wrong answer.
- Now: on boards with many answers, "Not on the board" is drawn under the bottom edge (seen at 673 to 694 px on a 657 px screen). The only visible sign is an empty heart. The "+N fans said it!" message uses the same place (not measured).
- On a 390x664 phone view, a 4-line question also pushed it partly below the edge (suite screenshot).
- How often: depends on question length and answer count. Many boards are fine.
- The design rule (1.1) only asks for a fit at 390x844, so this is a gap in the rule as much as in the game.

### GB-004 (polish, your call): end board colours

Picture: `004-fan-favorites-end-colours.jpg`

- Now: found answers orange, missed answers grey (`src/styles/FanFavorites.css:28-29, 60-72`).
- `docs/GAME_DESIGN_CONSTRAINTS.md` Rule 7.1 says green = got, red = missed, and lists no exception for this game.
- It may be intentional. Either change the colours or record the exception.

## Seen and not filed

Small touch targets (automated warnings on all four games). The judge did not file them. WCAG AA asks 24 px, Apple's guideline 44 px:

- under 24 px high: "Close game" 63x18, Career Path "see full career" chip 110x22
- 24 px to 44 px: info button 30x30, "Report a problem" 95x24, end-screen buttons 38 high, Starting 5 inputs 38 high (68 px wide on some phones), Fan Favorites input 40 high, Wordle keys 24 to 30 wide

## Caused by the test container, not the site

- `cdn.nba.com` and `upload.wikimedia.org` are blocked here: player photos show as silhouettes, with console errors.
- The repo's Playwright expects Chromium 151; the container has 159. It was pointed at the installed one. The first attempt failed for this reason only and was rerun.

## Not covered

- Other games and `GM-SHELL-01` (other sessions).
- Online play of these four games.
- Player photos (blocked host).
- Safari / iOS and a real on-screen keyboard: Chromium emulation only.
- Wrong, partial and latency checks run on phone 390, tablet 768, desktop 1366 only.
- Daily lock: Wordle only (the other three are not daily). None of the four has a clock or a give-up button.
