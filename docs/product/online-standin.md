# Guest9917: the opponent when nobody is waiting

Read this before changing how the bot plays. All its numbers are in one place: `SETTINGS` in
`multiplayer_server/src/standin.js`. `node multiplayer_server/scripts/tune_standin.js` simulates how often a visitor
wins with them.

## What it does
- A 1v1 search first takes a waiting player: the closest rank first, otherwise anyone, at once. If nobody is waiting,
  Guest9917 takes the seat after one second (`STANDIN_WAIT_MS`; 0.3 s for someone who has just played, at most 15 matches a minute), for accounts and guests, on any game and level. Two
  people who search within that second meet each other.
- It can sit in any number of matches at the same time and says yes to every request (rematch, another game, level, series).
- It is never in a private room and never in standings, statistics or the database. No visitor can take its name and no
  account can register it (`guestIdentity.ts`, `guests.js`, `reserved.json`).
- **Players are told once, in the multiplayer info window and in the Terms (owner, 2026-12-28).** The match shows the name
  only, without a tag.
- **Points against it are ordinary 1v1 points**, with the same limit of 60 paid rounds an hour. Solo play already pays at
  least as much per hour, so the bot opens no new way to farm points.

## How it plays
| Rule | Value | Where it comes from |
|---|---|---|
| The person wins their first match | about 70% | Research (below) on first experiences and close wins |
| Later matches | about 55% | same |
| After two losses in a row | about 70% | same: a run of losses is when players leave |
| After three wins in a row | about 45% | same: too easy is dull too |
| Harder level, more mistakes | right answers +8 / 0 / -15 points on Easy / Medium / Hard | a choice, not measured |
| Time | the median time of our visitors per game, 10 to 30% longer | our own finished games |
| Once the person has finished | it finishes within 2.5 to 6 seconds | so that nobody waits on it |

Its score and time are drawn **before** the round and never depend on how that round goes: it does not let anyone win.
"First match" means the first in the last 15 minutes; the relay keeps results in memory that long and nowhere else.

Measured with the simulation on real score distributions (first match / later / after three wins):
Series Winner 76/61/47, Name the NBA Club 74/63/60, Award Winner 68/60/53, Starting 5 69/53/41, Fan Favorites 74/61/56,
Tic-Tac-Toe 72/57/51 (against a guessed model of a visitor, the least certain one).

**Exception:** Wordle, Career Path, Who Are Ya and LeContexto cannot reach these shares. Most visitors do not solve them, so
most matches end 0-0. A newcomer's first random game is therefore never one of these. When their words or puzzles change,
tune `solved` again.

The research itself was done in the project chat ("Decide app features from player research", 2026-12-28). It covers games
in general; nothing in it was measured on this site. The honest test is how many people play a second match.

## The level of a random game
Only Series Winner and Tic-Tac-Toe have levels, so this concerns 2 of the 10 online games.
- **Of ten games with levels: 6 Easy, 3 Medium, 1 Hard, wherever a level is drawn** (owner, 2026-12-29): the Random game page,
  Play 1v1, a series on "Random", and each round of a private room. `LEVEL_ODDS` stands in `onlineGames.js` (relay) and
  `src/utils/randomLevel.ts` (site); `test/levels.test.js` fails when the two differ. No other rule changes a drawn level.
- Not drawn: Play 1v1 on the home page is always Easy (owner, 2026-12-29), and a level a player picks is kept. The level
  shows in the game's top row while playing.
- Evidence (research thread, 2026-12-28): harder levels go with more people quitting in a study of 95,266 players of a solo
  puzzle game (https://arxiv.org/pdf/2008.12937): a pattern, not proof. Nothing supports the exact numbers.
- After a random game the end screen has Random again and Change game; Random again draws the game and the level, so there is no
  level choice. After Change game, whoever asked has 5 seconds on the VS screen to set the level
  (`LEVEL_PICK_MS`, relay event `setLevel`); the round is dealt when the time is up. Play again keeps the last level and
  starts at once; the picker offers the game being played as "Change level".
- Not measured: whether the win shares above hold on every level. The simulation used mixed boards.

## A series
This is the 1v1 series. A player alone has one too (GAME_DESIGN_CONSTRAINTS Rule 7.3).

3, 5 or 10 games against the same opponent, chosen after any 1v1; the other player has to accept. Every game counts for up
to 100 points, because games pay between 50 and 350 and one LeContexto would otherwise outweigh everything else
(`OUT_OF_100` in `series.js`; false adds up the raw points). Most points wins, then games won, then the faster total time.
Profiles still get each game's ordinary points.

## Switches (relay)
`STANDIN=off` stops it at once; a search with nobody waiting then ends in "No opponent found". See `docs/DEPLOYMENT.md`.
