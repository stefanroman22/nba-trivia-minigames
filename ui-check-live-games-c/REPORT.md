# UI check of the live version: games part C (who-are-ya, contexto, who-would-win)

Run `20261225-1134`, 2026-12-25. Code: `main` @ `8099a09`, production build on a local stack with a local database.
`dev` compared at `04b1a28`. Nothing was fixed, no tickets were made, no app code changed.

## Result

16 check ids ran as 72 check-and-screen-size runs: **72 passed, 0 failed**. 96 more were skipped by design (listed below).
The judge confirmed 3 layout issues by looking at the screens; none of them blocks a game.
The scripted checks did not flag any of the three.

| Finding | Severity | Game | Screens | Picture | Fixed on dev? |
|---|---|---|---|---|---|
| UIC-20261225-1134-003 (widened) | minor | Who Are Ya | phone-360, phone-390, phone-414, tablet-1280, desktop-1366 | 002-who-are-ya-below-fold.jpg | no |
| UIC-20261225-1134-001 | minor | Who Would Win | phone-390, desktop-1366 | 001-who-would-win-counting-votes.jpg | no |
| UIC-20261225-1134-002 | polish | Who Are Ya | phone-360, phone-390, phone-414 | 003-who-are-ya-chip-wrap.jpg | no |

"No" means `dev` does not touch `WhoAreYa.css/.tsx` or `WhoWouldWin.css/.tsx`, and no shared change on `dev` that I read affects these elements.

### 003: Who Are Ya does not fit short screens
Measured right after Play, without scrolling (bottom edge / screen height, in px):

| Screen | Guess box | Close game link |
|---|---|---|
| phone-390 (390x664) | 693 / 664, cut off | 740 |
| phone-360 (360x720) | 724 / 720 | 771 |
| phone-414 (414x715) | 722 / 715 | 769 |
| desktop-1366 (1366x657) | 650 / 657, fits | 698 |
| tablet-1280 (1280x720) | 685 / 720, fits | 733 |

After the game ends at 1366x657, Play again / Share result / Close game are cut by the bottom edge.
Tapping the visible sliver of the box should scroll it into view (not tested with a real phone keyboard), so this is not a blocker.

The written rule passes: RULE 1.1 tests 390x844, where the link ends at 841. That is a phone's screen size, not what its
browser shows (about 664), so the rule says "fits" while the guess box is off screen. RULE 1.2 also allows the page to scroll.
Fixing this is a product call. The judge only reported the laptop case, as polish; the phone numbers and the "minor" are mine.

### 001: Who Would Win, "Counting votes..." is not centred
On screens under 700 px tall the vote line sits against the left edge of the card while everything else is centred.
It shows while the vote split loads. The "No split yet" text uses the same element (read from the CSS, not seen).
Cause: `src/styles/WhoWouldWin.css`, the `max-height: 700px` block makes `.www-split` a row with no `justify-content`.

### 002: Who Are Ya, a clue chip drops alone to a second line
At 360 px wide NO. and DRAFT wrap; at 390 and 414 px DRAFT wraps alone. Left-aligned. At 768 px all seven fit.

## Seen but not filed (warnings)
- Touch targets under 44x44 px on phones and tablets, in all three games: Close game (18 px tall, 24 px hit area),
  Report a problem (24 px), the info button (30 px), the end buttons (38 px), Who Are Ya's Hide photo (30 px).
  They meet the WCAG 2.5.8 minimum of 24 px and are mostly shared by every game, so merge with what other sessions report.
- On phones LeContexto's Close game link is just below the screen during play (697 of 664 px on phone-390, 1 to 4 px on
  phone-360/414). The guess box is visible.

## Caused by the test container, not the site
- `cdn.nba.com` and `upload.wikimedia.org` are blocked here, so every player photo showed the silhouette.
- The harness wants Chromium build 1234; the container has 1243. I ran it on 1243. A first run (`20261225-1133`) failed
  only because the browser could not start; its results are discarded.

## Not covered
- **Player photos**: whether they load, look right, and whether Who Are Ya's blur and reveal work.
- Skipped by design: no timer in any of the three; no give-up or daily lock in Who Are Ya and Who Would Win;
  LeContexto has no loss by wrong answers. `GM-SHARE-ALL-contexto` does not exist (`GM-contexto-share` covers it).
- Wrong, partial, give-up, daily lock and speed checks ran on phone-390, tablet-768 and desktop-1366 only.
- Online play of these games, and `GM-SHELL-01`, belong to other sessions or suites.
- No real iPhone/Android or Safari: phones are emulated in Chromium.
- No other visible game on `main` is missing from the split between sessions.
