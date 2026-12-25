# UI check, online play, part 1 (pairA + pairB)

Code checked: `main` @ `8099a09`, production build on a local stack. Nothing was opened or played on the live site.
Pairs: pairA = `desktop-1366` (host) + `phone-390` (joiner); pairB = `phone-360` (host) + `desktop-1920` (joiner).
Run id `20261225-1135`.

## Result

- 29 check runs, **28 passed, 1 failed** (`MP-RES-01` on pairA; a fault in the check, not in the site).
- **9 confirmed issues:** 2 major, 3 minor, 4 polish (one of the polish items is a design opinion).
- None of the 9 showed up as a failed check. All came from reviewing screenshots and measuring the pages.

## Confirmed issues

| id | sev | where | screen sizes | picture | fixed on `dev`? |
|---|---|---|---|---|---|
| MPAB-01 | major | Friend room start: the game is partly above the screen while the clock runs | phone-360 (bad), phone-390 (slight) | `match-starts-above-screen.jpg` | no |
| MPAB-02 | major | Friend room lobby: Start game and Close room are below the screen after Generate code | phone-360 | `start-game-below-screen.jpg` | no |
| MPAB-03 | minor | Online-only controls under 44px (Back arrow 24x24, Hide 59x25, Back to lobby 89x23, See answers 124x32, mini code bar copy 30x30) | phone-360, phone-390 | `small-touch-targets.jpg` | no |
| MPAB-04 | minor | Results: the "declined" / "No response in time" notice covers "You win!" / "You lost" for about 3 s | phone-360, phone-390, desktop-1366 | `notice-covers-result.jpg` | no |
| MPAB-05 | minor | Side card still says "Private match in progress." on results and "In a match" on results and "Match ended" | all four | `card-says-match-running.jpg` | no |
| MPAB-06 | polish | LeContexto answer review: "Found in 1 guesses" (also in single player) | all (seen desktop-1366) | `contexto-1-guesses.jpg` | no |
| MPAB-07 | polish | Shared (i) button 30x30 and dialog close 32x32 (also outside online play) | phone-360, phone-390 | `info-and-close-buttons.jpg` | no |
| MPAB-08 | polish | Who Are Ya answer review: the DRAFT chip wraps to its own line (shared with single player) | phone-390 | `who-are-ya-draft-wraps.jpg` | no |
| MPAB-09 | polish, design call | Results: three different styles for Back to lobby, See answers, Close room | all | `results-three-link-styles.jpg` | no |

"Fixed on dev" was judged from `git diff origin/main origin/dev` of the files involved; `dev` was not run.

### Details

**MPAB-01** (no automated criterion; needs two players). Measured with taps and scrolling done as a person would
(scroll only as far as needed to reach a button). On 360x720 the host has to scroll to 358px to reach Start game;
after the start the question sits at y -29 to 0, off screen. On 390x664 the waiting joiner loses the round and score
line only. 1v1 matchmaking was fine. Measured on Guess the Series Winner; other games likely behave the same,
because the button's position is what sets the scroll (inference, not measured).
Look at `src/components/MultiPlayer/OnlineMatch.tsx` (nothing brings the game into view when a match starts).

**MPAB-02** (finding `UIC-20261225-1135-001`, acceptance assertion fails). Start game at y 919-957 on a 720px screen.
`src/components/MultiPlayer/MultiplayerPanel.tsx:62-66`: `scrollIntoView` runs while the card still has the menu's height.

**MPAB-03** (finding `UIC-20261225-1135-002`, assertion fails). `src/styles/MiniGame.css` `.mp-back`; `src/styles/FriendPlay.css`
`.fp-toggle`, `.fp-mini-copy`, `.fp-mini-expand`; `src/styles/Multiplayer.css` `.om-review`, `.om-link`.

**MPAB-04** `src/styles/Multiplayer.css` `.om-notice` sits at the top of the card, where the headline is.

**MPAB-05** `src/components/MultiPlayer/FriendPlay.tsx:100-106`, `MultiplayerPanel.tsx:128`.

**MPAB-06** `src/components/review/BoardReviews.tsx:346`.

## Not issues of the site

- `MP-RES-01` pairA failure: the "reconnected" notice covers the Exit link for 3.2 s. The code does that on purpose;
  the check should wait for the notice to clear.
- The first run failed outright: the repo pins Playwright 1.62.1 and the container has a newer Chromium. Rerun
  through a browser-path shim in a scratch folder; no repo file changed.
- `cdn.nba.com` and `upload.wikimedia.org` are blocked here, so logos and player photos showed as placeholders.
- No timing budget failed.

### Suspected from screenshots, then dropped

The test tool scrolls pages in ways a person does not, so these did not hold up: the result headline scrolled under
the header on desktop, the desktop page scrolled down when a match starts, "Match ended" above the screen on phones,
the host landing at the footer after Stop match. The Wordle answer tiles showing as dashes was the flip animation
caught halfway.

## Not covered

- pairC and pairD (`tablet-768`, `tablet-1280`, `phone-414` + `phone-390`): the other session.
- Checks that ran on neither of my pairs because they are tied to another pair: **none**.
- Tied to pairA by design, so not run on pairB: the ten `MP-GAME-*` full matches and `MP-TIMEOUT-01`. On
  `phone-360` and `desktop-1920` only Guess the Series Winner and Tic-Tac-Toe were played to the end.
- Rooms with 3 or 4 players actually playing (only the seat stepper was checked).
- A real phone: the on-screen keyboard and iOS/Android browser bars were not emulated.
- Remote logos and photos (blocked hosts, above).
