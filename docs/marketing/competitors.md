# Competitors of Swish Quest

Last checked: 2026-12-07. Machine-readable copy: `docs/marketing/competitors.json` (same facts; the scout diffs it). Proposals built from this list: `docs/marketing/proposals.md`.

## How these facts were gathered (read this first)
The features below were taken from **search results and public articles on 2026-12-07, not from playing each site**. The session that wrote
this list could search the web but could not open the sites (the network refused every competitor host), so no entry is
verified first-hand. Each fact carries the URL of the search result it came from (`source: search` in the JSON). Where a
search gave nothing on a feature, it is not listed: **an unlisted feature means "not seen", never "absent"**. Prices and
rules in app-store listings and 2024 articles may have changed.

- Confidence `medium`: a first-party text (store listing, help page, newsroom, press release) appeared in a result and agreed with other results. `low`: third-party or dated sources only, or the sources disagree. No entry is higher than medium.
- Access in the matrix: `yes` free, `acct` needs a sign-in, `paid` behind a subscription or purchase, `yes?` present but the source does not say who can use it, blank = not seen.
- The Swish Quest column was read from this repository on 2026-12-07, not from the web. `part` = partly. One note: `src/utils/GameUtils.tsx` has seven games with `hidden: true` (among them Connections and NBA Grid), so 11 games are visible today, not 12.

### Hosts a future run needs allowed to verify these first-hand (owner decision)
The scout (and any session) can only open pages on hosts the cloud environment allows. Changing that is the owner's decision. In priority order:

- `poeltl.nbpa.com`: Poeltl: streak, stats, share, practice mode
- `www.immaculategrid.com`: Immaculate Grid: streak, archive, accounts, share, ads
- `www.hoopgrids.com`: HoopGrids: unlimited mode, streak, accounts, ads
- `www.renderfoot.com`: RenderFoot NBA games: accounts, share, ads
- `www.nba.com`: NBA Play: current game list, whether the archive needs an NBA ID
- `support.watch.nba.com`: NBA Play help pages
- `clutchpoints.com`: ClutchPoints Games: rules, ads
- `apps.apple.com`: store listings: Dribble Game, Tiki Taka Toe, Trivia Crack, NYT Games, Sporcle, Puzzmo, GeoGuessr (current prices, purchases)
- `bleacherreport.com`: B/R Streaks: whether it still runs
- `www.nytimes.com`: NYT Games: free-tier ads, current price
- `thenewyorktimeshelpcenter.helpjuice.com`: NYT help centre
- `www.sporcle.com`: Sporcle: NBA quizzes behind Orange, ads
- `contexto.me`: Contexto: hints, archive, ads
- `www.geoguessr.com`: GeoGuessr: today's free tier and price
- `www.puzzmo.com`: Puzzmo: streaks, friends, current tiers
- `www.linkedin.com`: LinkedIn Games: current list
- `blog.duolingo.com`: Duolingo: reminders, leagues
- `newsroom.snap.com`: Snapchat: restore rules
- `www.strava.com`: Strava: kudos, challenges, streaks
- `hoopgoat.com`: HoopGoat and playfootball.games: not found by search at all, so never checked

## Matrix against Swish Quest
Rows are features, columns are products. Read it as "what was seen", not "what exists".

| Feature | Swish Quest | poeltl | immaculate-grid | hoopgrids | renderfoot | nba-play | clutchpoints-games | dribble-game | br-streaks | tiki-taka-toe | nyt-games | sporcle | contexto | geoguessr | puzzmo | linkedin-games | trivia-crack | duolingo | snapchat | strava |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| daily_puzzle | yes | yes | yes | yes | yes | yes | yes | yes | yes | · | yes | yes | yes | yes? | yes | yes | · | · | · | · |
| streak | yes | · | · | · | · | acct | · | · | · | · | acct | · | · | paid | · | acct | · | yes | yes | · |
| streak_protection | part | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | yes | paid | · |
| archive | no | · | · | · | · | yes? | · | · | · | · | paid | paid | · | · | paid | · | · | · | · | · |
| unlimited_mode | part | · | · | · | yes | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| share_result | no | · | · | · | · | · | · | yes | · | · | yes | · | · | · | · | · | · | · | · | · |
| accounts | yes | · | · | · | · | acct | · | · | · | · | yes | · | · | · | · | yes | · | · | · | · |
| leaderboard | yes | · | · | · | · | acct | · | · | · | · | · | · | · | · | paid | acct | · | · | · | paid |
| friends_social | yes | · | · | · | · | · | · | · | · | · | · | · | · | · | · | acct | yes | yes | yes | yes |
| multiplayer_realtime | yes | · | · | · | · | · | · | · | · | yes | · | · | · | yes | · | · | yes | · | · | · |
| difficulty_levels | part | · | · | · | · | yes? | · | · | · | yes | · | · | · | · | · | · | · | · | · | · |
| rarity_score | part | · | yes | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| stats | part | · | · | · | · | acct | · | · | · | · | acct | paid | · | · | · | · | · | · | · | · |
| timed_play | ? | · | · | · | · | yes | · | · | yes | · | · | · | · | · | · | · | · | · | · | · |
| survival_run | ? | · | · | · | · | · | · | · | yes | · | · | · | · | · | · | · | · | · | · | · |
| post_game_analysis | no | · | · | · | · | · | · | · | · | · | paid | · | · | · | · | · | · | · | · | · |
| user_generated | no | · | · | · | · | · | · | · | · | · | · | yes? | · | · | · | · | yes | · | · | · |
| native_app | no | · | · | · | · | · | · | yes | · | yes | yes | yes | · | · | · | · | yes | · | · | · |
| notifications | no | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | yes | yes | · |
| monetisation | none visible | unknown | unknown | unknown | unknown | unknown | unknown | subscription+purchases+ads | unknown | unknown | subscription | ads+subscription | unknown | subscription | subscription | unknown | ads+purchases | unknown | subscription+purchases | subscription |

Feature keys: `daily_puzzle` (a puzzle or set that is the same for every player and changes each day); `streak` (a consecutive-days counter shown to the player); `streak_protection` (freeze, restore or repair of a broken streak); `archive` (past daily puzzles can be played later); `unlimited_mode` (random or practice play beyond the daily puzzle); `share_result` (a spoiler-free result the player can copy or share); `accounts` (an account or sign-in that saves progress or unlocks social features); `leaderboard` (a ranking of players, companies or friends); `friends_social` (friends, friend streaks or friend comparison); `multiplayer_realtime` (live 1v1 or room play against another person); `difficulty_levels` (the player can choose or filter by difficulty); `rarity_score` (a score based on how many other players gave the same answer); `stats` (a personal stats screen (played, wins, distribution, box score)); `timed_play` (a per-question or per-round clock is part of the game); `survival_run` (one life: a wrong answer ends the run); `post_game_analysis` (a tool that reviews the finished game); `user_generated` (players can create their own quizzes or questions); `native_app` (a native mobile app exists); `notifications` (reminders sent to the player (push or in-app warnings)).

## Swish Quest today (the comparison base, from the repository)

Swish Quest, https://swishquest.com. Monetisation: none visible: ad slots are mounted but render nothing while ads are off (src/components/ads/AdSlot.tsx).

- `daily_puzzle`: yes. Wordle and Contexto: one play per Paris day (src/utils/wordleDaily.ts, dailyGame.ts).
- `streak`: yes. signed-in players: streak_days, streak_best on the profile; needs a scoring game a day (backend/users/models.py).
- `streak_protection`: partial. one held freeze covers one missed day (streak_freezes, default 1); no restore, no way to hold more was found.
- `archive`: no. no archive of past daily puzzles found in src/.
- `unlimited_mode`: partial. the non-daily games can be replayed (Play again); Wordle and Contexto are daily-only.
- `share_result`: no. only the hidden SuperDraft has a share action; ticket mkt-share-daily waits for decision D5.
- `accounts`: yes. optional; the landing page says no sign-up is needed to play.
- `leaderboard`: yes. global and weekly boards (backend/users/leaderboard.py).
- `friends_social`: yes. friend requests, friendships, friend rooms.
- `multiplayer_realtime`: yes. online matchmaking and friend rooms on the socket server; Tic-Tac-Toe duel is the flagship.
- `difficulty_levels`: partial. Easy/Medium/Hard on Tic-Tac-Toe only (docs/games/DIFFICULTY_PLAN.md).
- `rarity_score`: partial. built in NBA Grid, which is hidden: true in src/utils/GameUtils.tsx today.
- `stats`: partial. profile shows rank, points and streak; no per-game distribution screen was found.
- `timed_play`: unknown. a session timer exists for tie-breaks; no per-question clock checked.
- `survival_run`: unknown. not checked game by game.
- `post_game_analysis`: no. none found.
- `user_generated`: no. none found; questions are written only through the owner question writer.
- `native_app`: no. web app with a manifest (installable as a PWA); no native app.
- `notifications`: no. no service worker, web push or reminder email found.

## Competitors

### 1. Poeltl
- URL: https://poeltl.nbpa.com · kind: NBA daily · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Daily NBA player guesser in the style of Wordle, relaunched by the players union (NBPA) in February 2024.
- Features seen:
  - `daily_puzzle` (free): eight tries to find the mystery player of the day. [source](https://sportskeeda.com/pop-culture/how-play-poeltl-everything-know-nba-word-guessing-game)
- Also: Each guess is compared on team, conference, division, position, height, age and jersey number, with green for a match and yellow for close. [source](https://sportskeeda.com/pop-culture/how-play-poeltl-everything-know-nba-word-guessing-game)
- Also: An optional silhouette of the player appears after the first guess and sharpens with each guess. [source](https://progameguides.com/wordle/what-is-poeltl-a-guessing-game-for-nba-fans/)
- Also: Owned and relaunched by the NBPA with Jakob Poeltl and Gabe Danon (February 2024). [source](https://nbpa.com/news/nbpa-jakob-poeltl-and-gabe-danon-come-together-to-relaunch-online-guessing-game-poeltl)
- Money: not verified
- Not verified: streak, stats and share result (the search results do not describe them); a practice or unlimited mode (one article hints at one, for a similar game); ads or subscription.

### 2. Immaculate Grid (basketball grid)
- URL: https://immaculategrid.com · kind: NBA daily · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Daily 3x3 grid: fill each square with a player who fits the row and the column. Owned by Sports Reference, which runs a basketball grid next to the baseball one.
- Features seen:
  - `daily_puzzle` (free): a new grid every day, 9:00 AM ET per 2024 coverage. [source](https://www.sportskeeda.com/basketball/immaculate-grid-nba-how-play-rules-format)
  - `rarity_score` (free): each square shows how rare the pick is; the nine squares add up to a rarity score and a lower total is better. [source](https://www.forums.nba-live.com/viewtopic.php?p=2088647)
- Also: Nine guesses; a right or a wrong answer both use one. One wrong answer ends any chance of a perfect grid. [source](https://www.sportskeeda.com/basketball/immaculate-grid-nba-how-play-rules-format)
- Also: In the baseball version (MLB coverage) players chase very low rarity totals, so obscure answers become the game inside the game. [source](https://inkl.com/news/immaculate-grid-has-diehard-mlb-fans-chasing-super-low-rarity-scores-to-find-lesser-known-names)
- Also: Sports Reference runs it; a basketball grid numbered 691 dated June 2025 shows it is ongoing. [source](https://info.sports-reference.com/ig-bbr-all-time-recap-0725)
- Money: not verified
- Not verified: streak, archive, accounts, share format; ads or subscription; current rules (the sources are 2024 coverage).

### 3. HoopGrids
- URL: https://hoopgrids.com · kind: NBA daily · confidence: low · seen: 2026-12-07 (search results, page not opened)
- Daily NBA 3x3 grid game in the same family as Immaculate Grid.
- Features seen:
  - `daily_puzzle` (free): a new grid daily; nine guesses per the Sportskeeda explainer. [source](https://sportskeeda.com/basketball/news-what-nba-immaculate-grid-taking-closer-look-rules-trivia-game)
- Also: A game-portal listing describes it as NBA trivia plus word puzzles on a 3x3 grid with daily challenges. [source](https://www.hahagames.com/game/hoop-grids)
- Money: not verified
- Not verified: an unlimited mode (a search for it only found another site); streak, accounts, share, ads.

### 4. RenderFoot NBA games
- URL: https://www.renderfoot.com/nba · kind: NBA daily · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Independent site with two NBA games, an NBA grid and a player guesser, each with a daily puzzle and an unlimited mode; it also runs football games, among them a tic-tac-toe played with a friend through a link.
- Features seen:
  - `daily_puzzle` (free): a daily board for the NBA grid; the player guesser changes at midnight UTC. [source](https://www.renderfoot.com/games/guess-the-nba-player)
  - `unlimited_mode` (free): after the daily board, switch to a new random grid with the same rules and player pool; both NBA games have it. [source](https://www.renderfoot.com/games/nba-grid)
- Also: Guess the NBA Player: six clues compare the guess with the mystery player, eight guesses. [source](https://www.renderfoot.com/games/guess-the-nba-player)
- Also: The site says the grid draws on rosters back to the 2015-16 season from a licensed NBA data feed. [source](https://www.renderfoot.com/games/nba-grid)
- Also: A football tic-tac-toe page offers online play with a friend: pick a league, send the link, take turns (football, not NBA). [source](https://www.renderfoot.com/games/tic-tac-toe/online?league=liga-mx)
- Money: not verified
- Not verified: streak, accounts, share, leaderboard; ads or subscription.

### 5. NBA Play (NBA.com and the NBA App)
- URL: https://www.nba.com/news/nba-play-how-to-play-and-faqs · kind: NBA daily · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- The league's own hub of daily games, six at the time of the FAQ: Trivia, Hoop Connect, Rank, IQ, Full Court Guess and Player Path.
- Features seen:
  - `daily_puzzle` (free): anyone can play each game once a day; new versions launch each morning (7 am ET per the FAQ, 9 am ET per an awards entry). [source](https://www.nba.com/news/nba-play-how-to-play-and-faqs)
  - `streak` (account): NBA ID members build a streak on any of the six games; the best daily streak shows in the box score. [source](https://www.nba.com/news/nba-play-how-to-play-and-faqs)
  - `archive` (unknown): archived past games can be filtered by game type or by difficulty. [source](https://support.watch.nba.com/hc/en-us/articles/20058275982103-NBA-Play)
  - `difficulty_levels` (unknown): easy, medium, hard and expert, as an archive filter. [source](https://support.watch.nba.com/hc/en-us/articles/20058275982103-NBA-Play)
  - `stats` (account): a "box score" per player, which needs an NBA ID. [source](https://support.watch.nba.com/hc/en-us/articles/20058275982103-NBA-Play)
  - `leaderboard` (account): with an NBA ID a fan can join a leaderboard and compare results. [source](https://support.watch.nba.com/hc/en-us/articles/20058275982103-NBA-Play)
  - `timed_play` (free): NBA Rank: two minutes to fill a ranked list. [source](https://www.nba.com/news/nba-play-how-to-play-and-faqs)
  - `accounts` (account): NBA ID unlocks streaks, box score and leaderboard. [source](https://support.watch.nba.com/hc/en-us/articles/20058275982103-NBA-Play)
- Also: A separate playoff prediction game ran a streak that resets to zero on a wrong pick. [source](https://www.nba.com/news/play-nba-pickem-streak-to-the-finals)
- Also: An awards entry says the games are available exclusively in the NBA App; the FAQ and support pages suggest a web page too. Sources conflict. [source](https://hashtagsports.com/awards/shortlist-2024/nba-play-daily-interactive-games-in-nba-app)
- Money: not verified. not verified; a league product, no ads or price seen in the results
- Not verified: whether the archive needs an NBA ID; the current game list (one support page names NBA Blast instead of Trivia); ads or subscription.

### 6. ClutchPoints Games
- URL: https://clutchpoints.com/play · kind: NBA daily · confidence: low · seen: 2026-12-07 (search results, page not opened)
- A basketball media site's games hub: Sportle (daily NBA player guesser), Clutch Bracket, Over Under, Miss Match, Face Off and Rewind.
- Features seen:
  - `daily_puzzle` (free): Sportle is listed as a daily NBA player guessing game. [source](https://clutchpoints.com/play)
- Money: not verified
- Not verified: rules, streaks, share, accounts, ads for any of the games.

### 7. Dribble Game: Basketball Trivia
- URL: https://apps.apple.com/app/id6446917146 · kind: NBA app · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Basketball trivia mobile app with several modes; free to download with a subscription and one-time purchases.
- Features seen:
  - `daily_puzzle` (free): a daily game identical for every player. [source](https://apps.apple.com/app/id6446917146)
  - `share_result` (free): daily results can be shared. [source](https://apps.apple.com/app/id6446917146)
  - `native_app` (free): iOS app, and an Android app listed as "Dribble Hoops Sports Trivia". [source](https://appgoblin.info/apps/com.dribble_game_mobile)
- Also: Modes named by a tracker: Classic Dribble, Griddy (identify four stars merged into one headshot), Swipeball, Faceball. [source](https://chrome-stats.com/d/id6446917146)
- Also: A store-listing version note says the Freestyle and Speed modes became free. [source](https://apps.apple.com/gt/app/id6446917146?l=es-mx)
- Money: subscription+purchases+ads. the iOS listing shows a monthly Pro subscription (4.99 dollars), a 39.99 one-time unlock, a 24-hour battle pass and token packs; the Android listing is described as ad-supported. Prices may be outdated. [source](https://apps.apple.com/app/id6446917146)
- Not verified: current prices and tier names; streaks, leaderboard, multiplayer.

### 8. Bleacher Report Streaks
- URL: https://bleacherreport.com/articles/10131645-play-streaks-brs-daily-sports-trivia-game · kind: sports trivia · confidence: low · seen: 2026-12-07 (search results, page not opened)
- A daily ten-question survivor trivia game in the B/R app, covering several sports, with themed editions.
- Features seen:
  - `daily_puzzle` (free): ten questions a day, available every day in the B/R app. [source](https://bleacherreport.com/articles/10131645-play-streaks-brs-daily-sports-trivia-game)
  - `survival_run` (free): one life: a wrong answer ends the run; the articles say few players finish perfectly. [source](https://bleacherreport.com/articles/10131645-play-streaks-brs-daily-sports-trivia-game)
  - `timed_play` (free): a short clock per question (20 seconds in the sources). [source](https://nodereport.bleacherreport.com/articles/10131872-play-streaks-brs-daily-sports-trivia-game)
- Also: Some days are themed, for example an NFL-only edition. [source](https://bleacherreport.com/articles/10138896-play-streaks-nfl-edition-brs-daily-trivia-game)
- Money: not verified
- Not verified: the current rules (the articles are from 2024); whether it still runs; streak display, share, ads.

### 9. Tiki Taka Toe
- URL: https://apps.apple.com/gb/app/tiki-taka-toe/id6476237985 · kind: football · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Football (soccer) trivia tic-tac-toe app: name a player who fits the row and column of a square before placing a mark. Not basketball, but the closest match to Swish Quest's Tic-Tac-Toe duel.
- Features seen:
  - `multiplayer_realtime` (free): challenge a friend with a room code, or play a random opponent online; also pass-and-play on one device. [source](https://apps.apple.com/gb/app/tiki-taka-toe/id6476237985)
  - `difficulty_levels` (free): the offline AI opponent has several difficulty levels. [source](https://apps.apple.com/gb/app/tiki-taka-toe/id6476237985)
  - `native_app` (free): iPhone app. [source](https://apps.apple.com/gb/app/tiki-taka-toe/id6476237985)
- Also: Grid categories: teams, countries, trophies, managers, teammates, leagues and a wildcard. A single-player Box2Box mode fills a grid by naming players. [source](https://apps.apple.com/gb/app/tiki-taka-toe/id6476237985)
- Money: not verified. listed as free; purchases and ads not verified
- Not verified: matchmaking details such as timers or ranking; ads or purchases.

### 10. NYT Games (Wordle, Connections, Connections Sports Edition, Strands, Spelling Bee, Crossword)
- URL: https://www.nytimes.com/games · kind: general · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- The largest daily-puzzle product. Most daily games are free to play; the subscription unlocks archives, synced stats and tools. Connections Sports Edition is a daily sports-themed grouping puzzle made with The Athletic.
- Features seen:
  - `daily_puzzle` (free): Wordle, Connections, Connections Sports Edition, Strands and others are playable without a subscription. [source](https://thenewyorktimeshelpcenter.helpjuice.com/360052272251-New-York-Times-Games-Subscription)
  - `streak` (account): Wordle statistics show current and max streak and need the day finished before local midnight; a free account saves progress across devices. [source](https://thenewyorktimeshelpcenter.helpjuice.com/24611727334932-Wordle)
  - `stats` (account): played, win percentage, streaks and a guess distribution for Wordle; subscribers get stats, badges and streaks across devices and games. [source](https://thenewyorktimeshelpcenter.helpjuice.com/360052272251-New-York-Times-Games-Subscription)
  - `archive` (paid): archives of Wordle, Connections and Strands, and the past 14 days of Spelling Bee, for subscribers. [source](https://www.tomsguide.com/gaming/nyt-games-rolling-out-wordle-archive-with-access-to-over-1000-puzzles)
  - `share_result` (free): a Share button copies a spoiler-free summary of the Wordle result. [source](https://thenewyorktimeshelpcenter.helpjuice.com/24611727334932-Wordle)
  - `post_game_analysis` (paid): Wordle Bot and Connections Bot review a finished game for subscribers. [source](https://thenewyorktimeshelpcenter.helpjuice.com/24611727334932-Wordle)
  - `accounts` (free): an account is optional for Wordle; it saves progress. [source](https://thenewyorktimeshelpcenter.helpjuice.com/24611727334932-Wordle)
  - `native_app` (free): iOS and Android app, free to download with in-app purchase. [source](https://apps.apple.com/us/app/id307569751)
- Also: Since 2025, archive play also counts toward Wordle stats, per the help centre. [source](https://thenewyorktimeshelpcenter.helpjuice.com/24611727334932-Wordle)
- Also: A family subscription with separate Wordles per person was launched in September 2025. [source](https://www.niemanlab.org/2025/09/the-new-york-times-launches-a-family-subscription-with-separate-wordles-for-everyone/)
- Money: subscription. Games subscription; the price figures in the sources disagree (about 50 dollars a year in September 2025 coverage, 6 dollars a month in January 2024 coverage). The help centre points to the live price page. [source](https://www.niemanlab.org/2025/09/the-new-york-times-launches-a-family-subscription-with-separate-wordles-for-everyone/)
- Not verified: the current price; ads on the free games.

### 11. Sporcle
- URL: https://www.sporcle.com · kind: general · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Large library of user-made quizzes (many on the NBA) plus daily games; free with ads, with a paid ad-free tier called Sporcle Orange.
- Features seen:
  - `daily_puzzle` (free): free members play daily Sporcle Games with limited access and ads. [source](https://www.sporcle.com/memberships/)
  - `archive` (paid): Orange members get the full archive of Sporcle Games and early access to new ones. [source](https://www.sporcle.com/memberships/)
  - `stats` (paid): advanced stats are listed among Orange benefits. [source](https://apps.apple.com/app/id1572007006)
  - `user_generated` (unknown): quiz creation tools are listed among Orange benefits; the quiz library is large. [source](https://support.sporcle.com/hc/en-us/categories/33888260123277-Sporcle-Orange-and-Florins)
  - `native_app` (free): iOS app with a subscription in the app. [source](https://apps.apple.com/app/id1572007006)
- Also: A badge-level progression for players exists. [source](https://www.sporcle.com/blog/2021/08/introducing-badge-levels/)
- Money: ads+subscription. ads on the free tier (one reviewer says the app shows far more than the website); Orange removes them: 7 days free then 3.99 dollars a month or 43.99 a year on the membership page. [source](https://www.sporcle.com/memberships/)
- Not verified: whether any NBA quiz is locked behind Orange; the current price in other regions.

### 12. Contexto
- URL: https://contexto.me · kind: general · confidence: low · seen: 2026-12-07 (search results, page not opened)
- Daily word game: each guess returns a rank for how close in meaning it is to the hidden word. Several unrelated sites and apps use the name.
- Features seen:
  - `daily_puzzle` (free): the target word changes each day. [source](https://medium.com/@poatek/the-technology-behind-contexto-me-79579cfa9334)
- Also: Which similarity model the original uses is disputed between sources; treat it as unknown. [source](https://macmyths.com/how-contextos-word-similarity-ranking-works/)
- Money: not verified
- Not verified: hints, give-up, archive on contexto.me itself; ads or subscription.

### 13. GeoGuessr
- URL: https://www.geoguessr.com · kind: general · confidence: low · seen: 2026-12-07 (search results, page not opened)
- Location-guessing game; the free tier has shrunk over time and most modes now need a subscription.
- Features seen:
  - `daily_puzzle` (unknown): a Daily Challenge of five locations; sources disagree on whether it is still free. [source](https://geoguessr.freshdesk.com/support/solutions/articles/206000054356-steam-edition-faq)
  - `streak` (paid): keeping the Daily Challenge streak needs a paid plan (Steam FAQ). [source](https://geoguessr.freshdesk.com/support/solutions/articles/206000054356-steam-edition-faq)
  - `multiplayer_realtime` (free): casual duels are free; ranked and party duels need a subscription. [source](https://geoguessr.freshdesk.com/support/solutions/articles/206000054356-steam-edition-faq)
- Also: The App Store listing says the Daily Challenge lets you compare your score with players around the world. [source](https://apps.apple.com/ca/app/geoguessr/id1049876497)
- Money: subscription. PRO plans; the figures disagree between an App Store listing and a competitor's comparison page, so no price is stated here [source](https://geoguessr.com/go-pro-to-continue-playing-geoguessr)
- Not verified: whether the Daily Challenge is free today; leaderboard access by tier; current price.

### 14. Puzzmo
- URL: https://www.puzzmo.com · kind: general · confidence: low · seen: 2026-12-07 (search results, page not opened)
- Daily puzzle site by independent game designers, with a free daily set and a paid Plus tier.
- Features seen:
  - `daily_puzzle` (free): a new set of puzzles every day with no subscription needed. [source](https://www.inverse.com/gaming/puzzmo-mini-crosswords-puzzle-game-secrets-words-wordle)
  - `archive` (paid): playing archived puzzles needs a subscription (2024-era article), with a seven-day trial. [source](https://www.inverse.com/gaming/puzzmo-mini-crosswords-puzzle-game-secrets-words-wordle)
  - `leaderboard` (paid): a 2023 review says paying players can compare scores; sources are dated. [source](https://digitaltrends.com/gaming/puzzmo-announcement-zach-gage-interview)
- Money: subscription. Plus at 3.99 dollars a month or 39.99 a year on the iOS listing [source](https://apps.apple.com/app/id6714482734)
- Not verified: streaks and friends (a search returned nothing); whether the paid features are unchanged since 2023-2024.

### 15. LinkedIn Games
- URL: https://www.linkedin.com/help/linkedin/answer/a6863543 · kind: general · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Daily logic and word puzzles inside LinkedIn (Queens, Crossclimb, Pinpoint at launch in May 2024, more since), built around streaks and a leaderboard of your professional connections.
- Features seen:
  - `daily_puzzle` (free): new puzzles daily at midnight Pacific time; no prizes. [source](https://www.linkedin.com/help/linkedin/answer/a6863543)
  - `streak` (account): consecutive daily wins, shown on the launch page and the results page; sign-in unlocks it. [source](https://www.linkedin.com/help/linkedin/answer/a6863543)
  - `leaderboard` (account): a connections leaderboard per game, and a top-50 ranking of companies and schools by average score. [source](https://www.linkedin.com/help/linkedin/answer/a6863543)
  - `friends_social` (account): the connections leaderboard compares you with people you know. [source](https://www.linkedin.com/help/linkedin/answer/a6863543)
  - `accounts` (free): games can be played without signing in; signing in adds streaks and leaderboards. [source](https://www.linkedin.com/help/linkedin/answer/a6863543)
- Also: Launch coverage frames the games as a way to extend time spent on the network. [source](https://techcrunch.com/2024/05/01/linkedin-launches-gaming-three-logic-puzzles-aiming-to-extend-time-spent-on-its-networking-platform)
- Money: not verified. not verified; engagement feature of a larger product [source](https://techcrunch.com/2024/05/01/linkedin-launches-gaming-three-logic-puzzles-aiming-to-extend-time-spent-on-its-networking-platform)
- Not verified: the current game list (a guide lists eight games, the launch coverage three); archive, share, ads.

### 16. Trivia Crack
- URL: https://apps.apple.com/gb/app/trivia-crack/id651510680 · kind: general · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Mobile general-knowledge trivia with real-time friend duels, a ranking system and a creator for player-made quizzes; monetised with lives, coins and ads.
- Features seen:
  - `multiplayer_realtime` (free): friends in real-time duels, plus solo challenges. [source](https://apps.apple.com/gb/app/trivia-crack/id651510680)
  - `friends_social` (free): play friends; a ranking moves players up or down by points. [source](https://apps.apple.com/gb/app/trivia-crack/id651510680)
  - `user_generated` (free): players create their own trivia episodes (an AI Quiz Creator is named in the listing). [source](https://apps.apple.com/gb/app/trivia-crack/id651510680)
  - `native_app` (free): iOS and Android. [source](https://apps.apple.com/gb/app/trivia-crack/id651510680)
- Also: Players collect characters by winning questions or duels. [source](https://apps.apple.com/gb/app/trivia-crack/id651510680)
- Money: ads+purchases. listings sell lives packs, coins and credits, and a no-ads version or purchase; reviews repeatedly complain about ads [source](https://apps.apple.com/app/id723795263)
- Not verified: current pricing and whether the lives system changed; streaks or daily play.

### 17. Duolingo
- URL: https://www.duolingo.com · kind: non-trivia · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Not trivia. Language learning whose daily streak is the standard example of a retention mechanic.
- Features seen:
  - `streak` (free): consecutive days with at least one completed lesson, shown as a flame. [source](https://blog.duolingo.com/how-duolingo-streak-builds-habit)
  - `streak_protection` (free): a Streak Freeze covers a missed day automatically; up to two can be held; one source prices one at 200 gems. [source](https://stealthoptional.com/apps/how-to-use-streak-freeze-duolingo/)
  - `friends_social` (free): Friend Streaks: share a streak with up to five friends, shown next to your own. [source](https://blog.duolingo.com/ko/friend-streak/)
  - `notifications` (free): a third-party FAQ says the app sends push reminders before the streak expires at local midnight; lower confidence. [source](https://shapes.inc/duolingostreak/faq)
- Also: Duolingo does not repair broken streaks directly, but ran a limited-time restoration for lost streaks of 30 days or more. [source](https://www.pocketgamer.biz/duolingo-is-restoring-lost-streaks-for-a-limited-time-aiming-to-recover-lapsed-users/)
- Money: not verified. not verified from the results (a gem economy is mentioned) [source](https://stealthoptional.com/apps/how-to-use-streak-freeze-duolingo/)
- Not verified: leagues and streak society (a search returned nothing); whether notifications are push or in-app, and their timing.

### 18. Snapchat (Snapstreaks)
- URL: https://www.snapchat.com · kind: non-trivia · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Not trivia. A streak between two friends who exchange snaps each day, with a paid way to restore a lost one.
- Features seen:
  - `streak` (free): a streak starts when two people exchange snaps on consecutive days; a flame and a day count show it. [source](https://beebom.com/what-are-snapchat-streaks)
  - `friends_social` (free): the streak exists between two friends, so each one is the other's reason to return. [source](https://beebom.com/what-are-snapchat-streaks)
  - `streak_protection` (paid): a Restore feature (March 2023): one free restore for non-subscribers, five a month for Snapchat+, extra ones about 0.99 dollars each; the time window differs by source. [source](https://newsroom.snap.com/keep-the-streak-with-restore?lang=el-GR)
  - `notifications` (free): an hourglass icon warns that the streak is about to end. [source](https://beebom.com/what-are-snapchat-streaks)
- Money: subscription+purchases. streak restores are part of the Snapchat+ plan and sold singly [source](https://newsroom.snap.com/keep-the-streak-with-restore?lang=el-GR)
- Not verified: Snap's own help page (the details come from news and how-to sites and disagree).

### 19. Strava
- URL: https://www.strava.com · kind: non-trivia · confidence: medium · seen: 2026-12-07 (search results, page not opened)
- Not trivia. A fitness network whose free tier is social and whose paid tier holds the leaderboards; kept here as the example of what moving a competitive feature behind a paywall looks like.
- Features seen:
  - `leaderboard` (paid): full segment leaderboards moved to the subscription; free users see the top ten. [source](https://www.bikeradar.com/news/strava-leaderboards-routes-subscription/)
  - `friends_social` (free): recording, sharing and the social network stay free. [source](https://www.engadget.com/strava-is-moving-some-free-features-behind-a-subscription-120156844.html)
- Also: Strava said most new development would be for subscribers only. [source](https://www.bikeradar.com/news/strava-leaderboards-routes-subscription/)
- Money: subscription. prices disagree between sources, so none is stated [source](https://www.techradar.com/health-fitness/strava-is-still-the-best-training-app-for-runners-and-cyclists-but-its-getting-expensive)
- Not verified: kudos, challenges, clubs and streaks (a search returned nothing on them); current price.

## What every product here has that Swish Quest does not (as seen)
- A **share result** was seen at NYT Games and the Dribble app (for the other daily products the search results did not say); Swish Quest has none visible. Ticket `mkt-share-daily` exists and waits for decision D5.
- A **personal stats** screen with a guess distribution (NYT Wordle), and a streak that is kept in the product for anyone who plays (NYT and LinkedIn tie it to a free account; Swish Quest's needs a scoring game on an account).
- More than two **daily games**: NBA Play runs six; most NBA daily products run one or two.
- An **unlimited mode** after the daily puzzle (RenderFoot, both NBA games).
- A **rarity score** as the headline hook (Immaculate Grid); Swish Quest has it only in the hidden NBA Grid.
- An **archive** (NYT, Sporcle, Puzzmo and NBA Play have one; three of those four put it behind a paywall).

## What Swish Quest has that few of these show
Real-time **1v1 and friend rooms** (live multiplayer was seen only at Tiki Taka Toe, GeoGuessr, Trivia Crack and a RenderFoot football page), a **friends system plus a global and weekly leaderboard** on one free site, and a **streak with a freeze**. No live multiplayer was seen at any of the NBA daily products (not seen is not proof of absence).
