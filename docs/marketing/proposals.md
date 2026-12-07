# Feature proposals from the competitor list

Written 2026-12-07 by the marketing team from `docs/marketing/competitors.md`. Kept current by the `marketing-scout`
agent (every two weeks). The owner agent (`stefan`) decides each one in its daily step; nothing is filed without that
decision. Flow and format: `docs/marketing/README.md` ("Competitor tracking and proposals").

How far to trust this: the competitor facts come from search results, not from playing the sites (see the top of
`competitors.md`), and the team has no player numbers in this file (they are private). So the "expected effect" lines
are reasoning from what competitors do and from the repository, not measurements. Where a proposal depends on a
number the digest has (how many daily players are guests, how many have friends), it says so.

## Top three for the owner agent (the scout rewrites this block each run)
1. P-01 Daily streak that shows for guests too, with an "at risk" cue
2. P-02 A third daily game built from live questions
3. P-03 Daily friends board

Already ticketed, so not proposals again: spoiler-free share on the daily games (`mkt-share-daily`) and on every game
(`mkt-share-all-games`), both waiting for owner decision D5. Every competitor with a daily puzzle and a result in the
sources has some form of it, and the team's first-batch research ranks it first; the quickest gain for the owner is
answering D5.

## How a decision is recorded
The owner agent decides on the board, not in this file (a pipeline run does not commit docs): every decided proposal
has one ticket with `--source "marketing proposal <P-id>"`. The scout copies the outcome into the `Decision` line on its
next run (`node scripts/board.mjs find-cards --source-fp "marketing proposal <P-id>"`):
- `open`: not decided yet (no ticket on the board).
- `ticket <id>`: the ticket is in `To Do` or further.
- `question <id>`: unsure; the ticket waits in `Backlog` with `needsOwner` and one inbox question was sent.
- `no: <one line of reason>`: the ticket's title starts with `[declined]`; the reason is its comment. Not proposed
  again unless the evidence changed, and the scout says so when it does.

Fields: Gate = `pipeline` (the build pipeline can do it once the owner agent is sure) or `owner` (needs the owner first:
money, legal text, accounts or sign-in, question data, a product direction he has not chosen). Size: small (one ticket,
one area), medium (one or two tickets, frontend and backend), large (several tickets).

---

## P-01 Daily streak that shows for guests too, with an "at risk" cue
- Decision: open
- Rank: 1 · Size: small to medium · Gate: pipeline (see Not worth doing if) · Confidence the effect is real: medium
- The player gets: after finishing a daily game, a day counter ("N days in a row"), kept on the device for a guest and on
  the account for a signed-in player; and on the home page, before Paris midnight, a plain cue that today's daily is
  still open and the streak would break.
- Who has it: NYT Games (Wordle stats with current and max streak, saved across devices with a free account), LinkedIn
  Games (streak, sign-in needed), NBA Play (streak with an NBA ID), Duolingo and Snapchat (streak with a warning before it ends).
- Expected effect, returning players: every daily product in the list that showed a retention mechanic shows a streak, and
  the cue is the cheapest known reason to open the site tomorrow. Swish Quest's streak exists only for a signed-in player
  who scored a game (`backend/users/models.py`); the landing page promises "no sign-up", so a guest, probably most
  visitors, sees none. That is my reasoning, not a measurement: the lead can check the guest share of daily plays in the digest.
- Not worth doing if: nearly all daily plays already come from signed-in players; or the privacy page treats any
  local-storage counter as something that needs new policy text (then it is an owner question, not a ticket; the app
  already keeps a difficulty choice in `localStorage`, `sq:difficulty:<id>`, so check how that is described first).
- Proof idea for the ticket: a ui-check scenario that finishes the daily as a guest, reloads, and reads the counter.

## P-02 A third daily game built from live questions
- Decision: open
- Rank: 2 · Size: medium · Gate: owner-leaning (question data) · Confidence the effect is real: medium
- The player gets: another once-a-day puzzle (for example a daily Career Path or Who Are Ya, chosen by Paris date from
  the questions already live) so that a returning player has more than a word game to finish.
- Who has it: NBA Play (six daily games), Poeltl and RenderFoot (a daily player guesser), Immaculate Grid and
  HoopGrids (a daily grid), ClutchPoints (several).
- Expected effect, returning players and new players via search: the NBA products seen offer one to six dailies; Swish Quest
  has two, and both are word games. A player-guessing daily is the format the NBA products lead with, and
  `docs/games/MASTER_PLAN.md` already rates the attribute-feedback guesser as the second most wanted format. The
  existing daily infrastructure (`src/utils/dailyGame.ts`, server-gated one play per Paris day) lowers the size.
- Not worth doing if: the two current dailies do not bring people back (nothing to build on); the selection needs new
  questions (those are written only through the owner's question writer, so the ticket would be refused); or the NBA
  players' union product (Poeltl) is judged too strong to meet head-on, in which case a different daily format is better than a copy of its rules.

## P-03 Daily friends board
- Decision: open
- Rank: 3 · Size: medium · Gate: owner-leaning (what friends may see of each other) · Confidence the effect is real: medium-low
- The player gets: on the friends view, who has played today's daily and how they did, and a shared "days in a row
  everyone played" count for a pair or a small group.
- Who has it: Duolingo (friend streaks with up to five friends), Snapchat (a streak is between two friends), LinkedIn Games
  (a connections leaderboard per game), Strava (a free social layer).
- Expected effect, returning players, plus invites: the strongest retention loops in the non-trivia products are social
  (somebody is waiting on you). Swish Quest already has friend requests, friendships and friend rooms
  (`backend/users/friends.py`), so the graph exists; only the daily layer is missing. Evidence is from products with
  far larger networks, so I rate the effect medium-low.
- Not worth doing if: few players have a friend on the site (check the friend count in the digest); or showing a
  friend's result needs a permission or privacy choice the owner has not made.

## P-04 A random round after the daily is finished (Wordle and Contexto)
- Decision: open
- Rank: 4 · Size: small to medium · Gate: pipeline, with one constraint (no points) · Confidence the effect is real: medium-low
- The player gets: when today's Wordle or Contexto is done, a button for another round from a random answer, so the
  session does not end after one game.
- Who has it: RenderFoot (both NBA games have an unlimited mode after the daily).
- Expected effect, new players via search and longer sessions: `docs/games/MASTER_PLAN.md` notes an "unlimited" clone
  economy around the NBA player guesser, so people look for it. It also answers the question the daily answers with
  "come back tomorrow" for a player who wants more now.
- Not worth doing if: it can reveal tomorrow's answer; it dilutes the one-a-day scarcity that daily games grow on
  (the team's research on the Wordle story); or it earns points, which would let a player farm the leaderboard. The ticket
  must say rounds after the daily earn no points and draw only from answers that are not scheduled.

## P-05 One more chance after a missed day
- Decision: open
- Rank: 5 · Size: small · Gate: owner (it changes how progression works) · Confidence the effect is real: low
- The player gets: a way to hold a second streak freeze (earned by playing, not bought), or one repair within a day of a break.
- Who has it: Duolingo (up to two freezes held, applied automatically), Snapchat (a restore, free once, paid after that).
- Expected effect, returning players: a broken streak is the moment a player leaves; both products spend effort there.
  Swish Quest holds one freeze by default. The sources conflict on details, and I have no data on how long our streaks run.
- Not worth doing if: most streaks end before a first freeze would matter; or the repair is sold (money: owner decision,
  and Snapchat's paid restore is not a model to copy at this traffic).

## P-06 Bring back the 3x3 grid with a rarity score
- Decision: open
- Rank: 6 · Size: unknown (the game is built but hidden) · Gate: owner · Confidence the effect is real: low
- The player gets: the NBA Grid game visible again, with each square showing how common the pick was and a total.
- Who has it: Immaculate Grid (the rarity total is its hook), HoopGrids and RenderFoot (daily grids).
- Expected effect, new players via search and sharing: the grid is the best-known format in the list, and
  `docs/games/MASTER_PLAN.md` ranks it the top market demand. But at least three NBA products already run a daily
  grid, so Swish Quest would be fourth, and the repository does not say why the game is hidden.
- Not worth doing if: the reason it is hidden is a quality or data problem; or a daily grid would need many new boards
  (question data, owner only). The honest form of this proposal is one question to the owner: why is NBA Grid hidden, and is it coming back?

## P-07 A short archive of recent dailies
- Decision: open
- Rank: 7 · Size: medium · Gate: pipeline for free access; owner for any paid access · Confidence the effect is real: low
- The player gets: the last few days of Wordle and Contexto playable, so a missed day is not lost for good.
- Who has it: NYT Games (archives for subscribers; Spelling Bee only the past 14 days), Sporcle, Puzzmo and NBA Play (an archive; NYT, Sporcle and Puzzmo put it behind a paywall).
- Expected effect, returning players: it softens a missed day. But the products that sell it use it as the paid reason,
  and one source in the research stresses that one puzzle a day is a deliberate scarcity.
- Not worth doing if: there are only two dailies (do P-02 first); it replaces the streak's meaning; or it is paywalled (money, and no traffic to sell to).

## P-08 Nudge to install the site on the home screen after a finished daily
- Decision: open
- Rank: 8 · Size: small · Gate: pipeline · Confidence the effect is real: low
- The player gets: after finishing a daily, a one-line offer to add the site to the home screen (the manifest already exists).
- Who has it: the products with a native app (Dribble Game, NYT Games, Trivia Crack, Sporcle, NBA Play per one source) get a home-screen icon by default.
- Expected effect, returning players: an icon is a reminder every day. How well install nudges work across browsers is not verified here.
- Not worth doing if: install is a manual step on the player's main browser, which would make the nudge noise; the ticket should check that first.

## P-09 A one-life daily run
- Decision: open
- Rank: 9 · Size: medium · Gate: owner (question data) · Confidence the effect is real: low
- The player gets: ten multiple-choice questions a day, a short clock each, the run ends at the first mistake, and the result
  is "how far I got".
- Who has it: Bleacher Report Streaks (2024 articles; whether it still runs is not verified).
- Expected effect, new players via sharing: a result as a single number is easy to share and to beat. The source is old and thin.
- Not worth doing if: the questions would be new (question writer only); the timer length is an owner "feel" decision; or the source product has ended.

## P-10 A reminder when the streak is about to break
- Decision: open
- Rank: 10 · Size: medium to large · Gate: owner (consent, new data, legal text) · Confidence the effect is real: low for the web
- The player gets: an optional reminder in the evening of a day the streak is still open.
- Who has it: Duolingo (reminders about the streak), Snapchat (an in-app hourglass warning).
- Expected effect, returning players: these are the textbook retention mechanic in the apps, but both are native apps with
  an installed base; for a website, web push or email reminders need consent and a privacy-policy change, which are the
  owner's. The cheap version is P-01's in-app cue.
- Not worth doing if: P-01 has not shown that the cue alone moves return visits.

---

## Looked at and not proposed
- **A subscription or paid tier** (NYT Games, Sporcle, Puzzmo, GeoGuessr, Dribble Game all sell one, mostly for archives,
  stats, ad removal or competitive modes): money is the owner's, and there is no traffic yet that would pay. Revisit with the ads plan (D7).
- **Putting the leaderboard behind a paywall** (Strava did, leaving the free user the top ten): it would remove a reason to return from a site whose leaderboard is a free hook.
- **A native app** (Dribble Game, Tiki Taka Toe, NBA Play per one source): large, costs store fees, and the web app has no install friction. P-08 is the small version.
- **Player-made quizzes** (Sporcle, Trivia Crack): needs moderation and breaks the rule that questions come only from the owner's question writer.
- **A post-game bot that reviews a finished game** (NYT Wordle Bot, subscribers only): high effort for a feature the source itself sells.
