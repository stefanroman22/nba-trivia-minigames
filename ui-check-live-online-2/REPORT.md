# UI check of the live code: multiplayer, part 2 (pairs C and D)

Run `20261225-1135`, production build of `main` @ `8099a09b`, local stack only (the live site was not touched).
`dev` compared @ `04b1a288`. Nothing was fixed, no tickets were filed.

- **Pair C:** tablet 768x954 (host) + tablet 1280x720 (joiner)
- **Pair D:** phone 414x715 (host) + phone 390x664 (joiner)

## Result

**18 of 18 tests passed** (9 checks x 2 pairs): MP-MATCH-01, MP-PROP-01, MP-PROP-02, MP-RES-01, MP-RESULT-01,
MP-RESULT-02, MP-ROOM-01, MP-ROOM-02, MP-ROOM-03.

**3 issues the checks did not catch.** The automated judge filed 0 findings; these came from reviewing the screenshots
and from a temporary two-player probe, run on `main` and again on `dev`. The IDs are assigned by hand and are not in
the findings ledger.

| ID | Severity | Issue | Sizes | Fixed on dev? |
|---|---|---|---|---|
| OL2-1 | **major** | Friend-room match starts with the game scrolled off the screen | phones 390, 414 | **No** |
| OL2-2 | minor | Rematch notices cover the "You win!" / "You lost" headline | all four | **No** |
| OL2-3 | minor | Two-line names split apart in the Tic-Tac-Toe answer review | phones (tablets when a name wraps) | **No** |

## OL2-1 (major): the match starts above the screen

![OL2-1](ol2-1-friend-room-start-phone.jpg)

**Steps (phone):** open Series Winner or Tic-Tac-Toe, Play with a friend, create or enter a room code, host taps Start.

How much of the game is on screen 2 s after Start:

| | joiner, 390px | host, 414px |
|---|---|---|
| Series Winner, main | 8% (the intro before it: 0%) | 46% (intro: 37%) |
| Tic-Tac-Toe, main | 4% | 55% |
| Series Winner, dev | 0% | 46% |
| Tic-Tac-Toe, dev | 0% | 55% |

- In Tic-Tac-Toe the turn label and clock are **0% visible for both players**, with 25 s turns.
- Tablets (768, 1280): 100% visible. Public 1v1: 100% visible on all four sizes.
- Effect (judgement): a player can miss that the match started and lose time or a turn.
- Likely cause: below 1200px, opening the lobby scrolls down to the panel (`MultiplayerPanel.tsx:65`) and nothing
  scrolls back when the match starts.
- Confidence: high in Chromium phone emulation. Real iOS and Android browsers were not tested.

## OL2-2 (minor): the notice covers the result headline

![OL2-2](ol2-2-notice-covers-headline.jpg)

**Steps:** finish a 1v1, tap Play again, the opponent declines (or the request is withdrawn).

- "testuser2 declined." / "The request was withdrawn." covers 80% of the headline's height on tablets (the letters are
  fully hidden), 62% on the 414px phone, 64% on the 390px phone.
- Stays about 3.7 s including the animation, then the headline is back.
- The position over the card is deliberate (`.om-notice`, `Multiplayer.css`); hiding the headline is the side effect.
  Other result-screen notices share the slot (inferred, not measured).
- `dev`: same measurements.

## OL2-3 (minor): split names in the answer review

![OL2-3](ol2-3-review-names-spread.jpg)

**Steps:** finish a Tic-Tac-Toe match, tap See answers.

- A name that wraps gets a 24px line pitch for a 10 to 11px font, so first and last name look like two entries.
- `main`: seen on both phones. On tablets no name wrapped in the `main` run; on `dev` a long name wrapped on tablets
  768 and 1280 and split the same way.
- Likely cause: `.ttt-cell-name` is inline, so it takes its parent's line height (`TicTacToe.css`). The live board uses
  the same component, so it probably has the same (inferred, not measured).

## Not counted as issues

- `tap-target-touch` warnings (45 selector/page pairs): buttons under 44px, for example info 30x30, See answers 32px
  tall, modal close 32x32. All are above the WCAG 2.2 AA minimum of 24px.
- "The host closed the room." under the buttons on a phone: readable.
- The reconnect notice over Exit game: by design.

## Not covered

- **Pair A only, so run on neither of my pairs:** MP-GAME-career-path, MP-GAME-contexto, MP-GAME-fan-favorites,
  MP-GAME-guess-mvps, MP-GAME-name-logo, MP-GAME-series-winner, MP-GAME-starting-five, MP-GAME-tictactoe,
  MP-GAME-who-are-ya, MP-GAME-wordle, MP-TIMEOUT-01.
- Sizes of pairs A and B (desktop 1366 and 1920, phone 360).
- Rooms of three or more players.
- Real iOS Safari and Android Chrome.
- **Harness gap:** no check asserts that the game is in view when a match starts, which is why OL2-1 passed.

## Container problems (not site issues)

- The first run failed 18 of 18 before any test ran: the pinned Playwright expects a different browser build than the
  container has. Worked around outside the repository and run again.
- cdn.nba.com is blocked by the container's network settings.
- No timing-budget failures.
