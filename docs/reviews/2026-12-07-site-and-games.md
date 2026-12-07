# Site and games review, 2026-12-07

Four independent reviewers read the site (session, shell, relay, backend, performance, ads readiness) and
every visible game, and reproduced what they could with scripts. This file lists every finding and what
happened to it. "Fixed" means fixed and tested on the branch that carries this file; nothing here was
checked in a real browser or against production, so each fix still needs the play-test named in the
commit that made it. "Card" means a Notion Backlog card (Source `site-review 2026-12-07 …`). "Owner" means
the decision or the data is the owner's and nothing was changed.

Severity is the reviewer's: blocker (wrong points, a game that cannot end, an exploit), major (a player
loses something or is misled), minor.

## Site: session, shell, relay, backend

| Id | Sev | Finding | Status |
|---|---|---|---|
| S-01 | blocker | Online match points had no hourly bound | Fixed: backend pays at most 60 rounds per account per hour; relay zeroes a score that arrives before the game can be finished |
| S-02 | major | A throttled or failing token refresh logged the player out; the refresh limit was shared per IP | Fixed: only 401/403 clear the session; limit counted per account |
| S-03 | major | Two tabs refreshing at once logged both out | Fixed: one refresh at a time across tabs, a tab adopts the token another tab rotated |
| S-04 | major | No error page; one crashing component blanked the app | Fixed: `error.tsx`, `global-error.tsx`, a boundary around every game renderer |
| S-05 | major | Back and footer links did nothing while searching or after a match ended | Fixed |
| S-06 | major | A phone host lost the friend room after 10 s in another app | Fixed: lobby seats are held 5 minutes (relay) |
| S-07 | major | After a relay restart clients stayed in a room that no longer existed | Fixed for a player who acts (relay answers `roomLeft`); a player who only waits still needs the client half. Card |
| S-08 | minor | Leaderboards scanned and sorted the tables on every landing visit | Fixed: indexes, 60 s cache for the guest and weekly boards, a rate limit |
| S-09 | minor | The relay sends profile photos as base64 to every room member | Card |
| S-10 | minor | The 404 page said "new game in the works" | Fixed: separate 404 and coming-soon texts |
| S-11 | minor | The privacy page says photo upload is off; the profile offers it | Owner (legal text). Card |
| S-12 | minor | A throttled score save failed silently | Fixed: the reason is shown |
| S-13 | minor | The planned cookie session cannot work while the API is on another site | Card |
| S-14 | minor | Friend requests reached banned accounts | Fixed |
| S-15 | minor | Username changes were not rate limited | Fixed: 20 an hour |
| S-16 | minor | Server failures answered 400, which the relay read as a bad token | Fixed: 503 |

## Tic-Tac-Toe, Career Path, Who Are Ya, Contexto

| Id | Sev | Finding | Status |
|---|---|---|---|
| A-01 | blocker | Online Contexto dealt the day's solo puzzle | Fixed (relay): online rooms never get a current or coming daily |
| A-02 | blocker | Who Are Ya crashed on a player without a position | Fixed |
| A-03 | major | Who Are Ya: the correct guess could show a red Team chip (tie between two stints) | Fixed in code; reaches players after a republish of `players-names.json`. Owner |
| A-04 | major | Points lost when Close game was pressed within 1.5 s of the last guess | Fixed |
| A-05 | major | Contexto: a reload mid-game uses up the day | Interim: the page asks before leaving. Resume is a card |
| A-06 | major | A game that ended in place still counted as in progress | Fixed |
| A-07 | major | Career Path: typos and repeats cost a guess | Fixed: both are free, with a grey note |
| A-08 | major | Solo Tic-Tac-Toe showed the duel's rules and label | Fixed |
| A-09 | major | Idle chip said "5 rounds" on single-puzzle games | Fixed: a label per game |
| A-10 | major | Keyboard focus landed on Close game at the start | Fixed |
| A-11 | major | Screen readers get no per-guess feedback (the feedback slot is hidden from them) | Card (one shell change; per-game regions added tonight are the interim) |
| A-12 | major | Online Tic-Tac-Toe: the loser never saw the final board | Fixed (relay holds the result 1.8 s, the client's own number) |
| A-13 | minor | Contexto showed "ready" when the names list failed | Fixed |
| A-14 | minor | Solo Tic-Tac-Toe clock started before names loaded | Fixed |
| A-15 | minor | "Gary Payton" was accepted for Gary Payton II | Fixed, client and relay |
| A-16 | minor | Online Tic-Tac-Toe could go on forever | Fixed (relay): draw after 4 idle turns or a dead board |
| A-17 | minor | Online Tic-Tac-Toe showed 30 points per cell; the relay pays 300/180/45 | Fixed: shows the cell count. Visible change, owner to look |
| A-18 | minor | Turn countdown uses the device clock | Card |
| A-19 | minor | "Any moment now" stayed after midnight | Fixed |
| A-20 | minor | Stacked popup timers | Fixed |
| A-21 | minor | Players with no position shown as "G" | Fixed: "—" |
| A-22 | minor | Contexto's unknown-name note was red | Fixed: grey; wording changed, owner to look |
| A-23 | minor | Empty and error states outside the game frame | Fixed |
| A-24 | minor | Tic-Tac-Toe reveal timing differs from the rule | Owner (timing is his). Card |
| A-25 | minor | Tic-Tac-Toe grid roles wrong for screen readers | Fixed |
| A-26 | minor | Who Are Ya chips were colour only | Fixed |
| A-27 | minor | Daily lock not enforced on the server | Not a bug: already enforced; a guard test was added |
| A-28 | minor | Suggestion lists without a limit | Fixed: 8 |

## Fan Favorites, Who Would Win, Connections (hidden), Guess the MVP

| Id | Sev | Finding | Status |
|---|---|---|---|
| B-01 | blocker | Guess the MVP accepted answers during the reveal (extra points, skipped rounds) | Fixed |
| B-02 | major | Guess the MVP credited a run after Close game | Fixed |
| B-03 | blocker (hidden game) | Connections stayed playable during the loss reveal | Fixed |
| B-04 | major | Fan Favorites rejected "Shai Gilgeous Alexander", "Shaquille O Neal" | Fixed: 8 affected answers, now 0 |
| B-05 | major | Hearts and feedback not readable by screen readers | Hearts fixed; feedback is the A-11 card |
| B-06 | minor | Board date one day early west of UTC | Fixed |
| B-07 | major | "5 rounds" on Fan Favorites and Connections | Fixed |
| B-08 | major | Who Would Win vote split could be stuffed | Fixed: one vote per question per request, once per account, 30 an hour per guest IP |
| B-09 | major (hidden game) | Four Connections boards have a second valid solution, two more are doubtful | Owner (game data). Card |
| B-10 | major (hidden game) | Connections ended on a full-screen result | Fixed: ends in place |
| B-11 | minor | Who Would Win lost keyboard focus after Next | Fixed |
| B-12 | minor | Guess the MVP copy said MVP only | Fixed |
| B-13 | minor | Guess the MVP error line grew the frame; double fetch | Fixed |
| B-14 | minor | Fan Favorites suggestions leaked board answers | Fixed |
| B-15 | minor (hidden game) | Connections: a repeated wrong group cost again | Fixed |
| B-16 | minor | Who Would Win split failed on old Safari | Fixed |
| B-17 | minor | Guess logs lost on page close | Fixed |

## Series Winner, Starting Five, Name the Logo, Wordle

| Id | Sev | Finding | Status |
|---|---|---|---|
| C-01 | major | Wordle draws the word from every 5-letter surname, mostly obscure players | Owner (which words exist). Card |
| C-02 | major | A Wordle finished after midnight was dated the next day and blocked that day's game | Fixed: the play carries its day |
| C-03 | major | Wordle: a reload mid-game uses up the day | Interim: the page asks before leaving. Resume is a card |
| C-04 | major | Wordle captured keys typed into the login or feedback form | Fixed |
| C-05 | major | Starting Five: positions do not match the names in 481 of 503 lineups | Owner (game data). Card |
| C-06 | major | A double click on Play could use up the daily game | Fixed |
| C-07 | major | Wordle result was colour only | Fixed |
| C-08 | minor | Idle tab stayed locked after midnight | Fixed |
| C-09 | minor | Starting Five: retyping a found player cost a life | Fixed |
| C-10 | minor | Starting Five inputs live during the loss reveal | Fixed |
| C-11 | minor | Dates one day early west of UTC | Fixed |
| C-12 | minor | Starting Five fetched 5,000 names on every mount | Fixed |
| C-13 | minor | "5 rounds" on Wordle and Starting Five | Fixed |
| C-14 | minor | Series Winner lost keyboard focus after a pick | Fixed |
| C-15 | minor | Series Winner copy said "NBA Finals" for all rounds | Copy fixed; the 4 round-robin rows are a card |
| C-16 | minor | Online Wordle 0-0 went to whoever quit faster | Fixed (relay): a tie |
| C-17, C-18 | minor | Guests behind one IP share the daily-play limit; a second account on a shared browser is locked | Card (minor batch) |
| C-19 | minor | Hidden games were still dealt and credited online | Fixed, relay and backend |

## Performance and ads readiness

| Id | Finding | Status |
|---|---|---|
| P-1 | Every game page ships all 18 game renderers | Fixed in code: each renderer and the online match are separate chunks, fetched when the browser is idle or on first use. Measured on a production build: a game page's first-load script went from 1,259 KB to 1,010 KB uncompressed (about 20% less), the landing page from 1,093 KB to 988 KB. Not seen in a browser: the new CSS order |
| P-2 | Landing sections are invisible until JavaScript runs | Fixed for the engage strip and the feedback band (they were `opacity:0` in the server HTML). The tiles were already visible. Visible change: on a hard load those two sections no longer fade in |
| P-3 | Every modal's code loads on first paint | Fixed: log-in, feedback, report, leaderboard, ladder and rank-up bodies load after first paint. A press in the first moment after a hard load can open its modal late by the fetch time |
| P-4 | No CDN caching on the public leaderboard and photos | Card |
| P-5, P-6, P-8, P-9 | 4 MB player index in localStorage, no preconnect, socket on every page, full-size rail thumbnails | Card |
| Ads | The loader ran on every route; no slot component with reserved space | Groundwork built: the loader mounts only on `/` and game pages, and an `AdSlot` with reserved height is mounted in two places and renders nothing. Ads stay off. Consent message, CSP and the AdSense account are the owner's |

## What the reviewers found sound

Scoring and caps, end-once guards, name matching (after the fixes above), solo and relay Tic-Tac-Toe
legality, Contexto ranking, the daily flow on the server, the shape of the published data, Fan Favorites
end logic over all 40 boards, Who Would Win's one pick per matchup, co-winners in Guess the MVP.

## Limits of this review

- No real browser, no production access, no phone. Layout and motion were read, not seen.
- Hidden games (Bingo, Pack Five, Imposter, Heatmap, NBA Grid, Superdraft) were only skimmed; they break
  the end-of-game rules and need a ui-check pass before they are shown.
- The relay fixes reach production only through a pull request to `main` that the owner merges.
- A second reviewer read the frontend changes after the performance work and found nine problems in it (a
  daily play spent when the game's code failed to load, a modal that could stay closed, a failed chunk
  remembered for the life of the tab, a log-out on any 403). All nine were fixed the same night; the fixes
  were type-checked and built, not opened in a browser.
- Migrations were run on SQLite only. The new indexes are created without `CONCURRENTLY`, so writes to the
  two tables wait for a moment during the deploy's `migrate`.

## Follow-up cards (Backlog)

Filed after the fixes, for what the fixes' own reviews left open: "Backend follow-ups from the 2026-12-07 code
review (batch)", "Online play follow-ups from the 2026-12-07 review (batch)", "Pipeline owner gate: follow-ups from
the independent review", "Next.js 16.4.3 has published advisories" (owner: dependencies) and "Smoke: AC-LOGIN-01
failed on a local stack".
