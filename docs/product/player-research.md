# Player research

What is known about how players behave, and the product questions answered from it. Kept by the `feature-advisor` agent
(`.claude/agents/feature-advisor.md`). The repository is public: no Swish Quest player numbers here.

An answer here is advice. It becomes a decision when Stefan says so; the `Stefan` line of an entry records that.

## Sources checked

Each was opened, not only seen in a search result. "Pattern" means the study shows that two things go together, not
that one causes the other.

### Winning, losing and playing on
- **[Chen et al., EOMM](https://arxiv.org/pdf/1702.06820)** (Electronic Arts, 36.9 million 1v1 matches, 1.68 million
  players, 2016; pattern). Share of players who stopped for a week, by their last three results: about 2.6% after a win
  that followed losses or draws, 2.6 to 2.7% after three draws, 3.7% after three wins, 4.6 to 4.9% after a loss, 5.1%
  after three losses. The paper does not say outright that the last letter is the latest match; the figures only make
  sense that way. Says nothing about first matches.
- **[Match experiences affect interest](https://doaj.org/article/2c3b45519be74b72972980c47ee096d9)** (Heliyon 2024,
  Everybody's Marble, a casual board game, 6 million matches, 262,000 players; pattern, abstract only). Weaker opponents
  lower the chance that someone quits, more than equal ones do. Stronger opponents and large skill gaps raise it.
- **[IZA paper 16877](https://docs.iza.org/dp16877.pdf)** (League of Legends, 2.9 million matches; pattern). About 59%
  start another match within an hour; a win adds only 0.88 percentage points. Suspense helps. Winners play on most when
  they began as slight favourites, about 57%.
- **[Call It a Day](https://www.ifo.de/DocDL/cesifo1_wp8603.pdf)** (chess.com, 13,027 players, 35.5 million games;
  pattern). People differ: about 60% tend to stop after a loss and 25% after a win (the paper's conclusion gives about
  one third for the second group).
- **[Matchmaking Strategies for Maximizing Player Engagement](https://www.informs.org/News-Room/INFORMS-Releases/News-Releases/Smarter-Matchmaking-Not-Just-Equal-Skill-Could-Keep-Millions-More-Gamers-Playing-Study-Finds)**
  (Management Science 2026, model on 5.4 million Lichess matches; press release). Avoiding losing streaks gives 4 to 6%
  more play than equal matching. A model, not a live test.
- **[Personalized Game Design](https://business.columbia.edu/sites/default/files-efs/citation_file_upload/ascarza_netzer_runge_2023-12-04.pdf)**
  (Ascarza, Netzer, Runge; about 330,000 players of a mobile puzzle game; field experiment). Easier boards for people who
  played little raised next-day return by 2.7 percentage points and 14-day return by 2.0. Players past level 20, so not
  newcomers.
- **[Enjoying the possibility of defeat](https://bps.org.uk/research-digest/why-risk-losing-more-fun-easy-win)**
  (Abuhamdeh et al., lab experiments with students; read as a summary). Enjoyment was highest when slightly ahead. Offered
  one more game, 69% took the one they had won narrowly over the one they had won easily.

### Bots
- **[Game AI Not Fun?](https://arxiv.org/pdf/2607.24749)** (meta-analysis, 9 studies in the main result). People enjoy an
  opponent more when they believe it is human (g = 0.63, medium to large). Few and mixed studies.
- **Marvel Rivals**: [PC Gamer](https://www.pcgamer.com/games/third-person-shooter/evidence-mounts-that-marvel-rivals-stealthily-places-losing-players-in-bot-matches-and-i-know-because-im-the-loser),
  [OpenCritic](https://opencritic.com/news/25821/marvel-rivals-players-are-furious-over-deceitful-attempts-to-make-bot-matches-more-realistic).
  Players worked out the unannounced bots from names, levels and play style, and called it deceitful. Press, not a study;
  it does not show how many left.

### Time and coming back
- **[GameAnalytics 2026](https://gamedevreports.substack.com/p/gameanalytics-mobile-and-pc-game)** (mobile games, all
  genres; read as a summary). The median game keeps just under 4% of new players after 7 days and under 1% after 30.
- **[First session length](https://www.pocketgamer.biz/sponsored-how-first-session-length-impacts-gamer-performance-in-f2p/)**
  (deltaDNA, 275 games, 2015 to 2016; sponsored, pattern). Games with a first session over 9 minutes had 31% next-day
  return against 20%. The author says the cause may run the other way.

### Difficulty, daily puzzles and the next game
- **[Wordle 218](https://nerdschalk.com/average-wordle-score-and-stats-what-are-they-and-how-to-find-some/)** (269,929
  results shared on Twitter, January 2022). 99% solved it. People share good results more, so the real share is lower.
- **[Wordle 1426](https://pcgamer.com/games/puzzle/todays-wordle-is-the-5th-toughest-ever-ending-streaks-for-50-percent-of-players)**
  (about two million games). 49.8% solved it, and that made it the fifth hardest ever.
- **[Predicting Game Difficulty and Churn](https://arxiv.org/pdf/2008.12937)** (Angry Birds Dream Blast, 95,266 players,
  168 levels; pattern). Harder levels go with more people quitting without finishing them (correlation -0.59).
- **[Contexto's hints](https://beebom.com/puzzle/how-to-play-contexto)** (article). The original gives a hint word on
  request, closer than your best guess.
- **[NYT Games](https://digiday.com/media/the-next-level-for-us-the-new-york-times-eyes-longer-play-sessions-for-games-in-subscription-drive)**
  (its head of games, interview). The more of its games a subscriber plays, the better they tend to stay. No figure given,
  and keen players may simply play more games.
- **[On or Off Track](https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions)**
  (seven studies; summary only). Showing an unbroken streak raises later activity; a broken one lowers it, less so when it
  can be repaired.

## Questions answered

### 2026-12-28 When someone's first online opponent is a bot, should the bot win, lose or draw?
- **Recommendation**: the person should win, narrowly, about 7 times in 10. Get there with a bot that is a little weaker
  than the usual visitor in that game, never with a fixed result. Confidence: medium that a win beats a loss, low on the
  exact share.
- **Why**: a loss goes with more quitting and a win after a struggle with the least (EOMM); weaker opponents keep casual
  players (Heliyon); narrow wins beat easy ones (Abuhamdeh). No source studied a first match, so that step is reasoned.
- **Case against**: the effect of one win can be tiny (0.88 points in League of Legends), and a sizeable minority stops
  after winning. An instant start and a good "Play again" may matter more.
- **How it should behave**: skill set before the match and never changed during it. First match: person wins about 70%.
  Later: about 55%. Back to 70% after two losses in a row, about 45% after three wins in a row. All four numbers are
  guesses. In games most visitors fail, the bot must fail too. The bot is a little slower than the person on equal scores,
  because time breaks ties.
- **What would change it**: watching five new people play a first match, or 100 first matches where winners do not start
  another match more often than losers.
- **Stefan**, 2026-12-28: build these guidelines.

### 2026-12-28 Where are the gaps in what the app has today?
- **Recommendation**: repair the daily games and connect the games to each other before adding new ones. In this order:
  1. The daily Wordle uses names a fan can know, with a clue after the third miss. Confidence: high.
  2. A daily offers one next game when it ends. Confidence: medium.
  3. A hint in LeContexto after about 15 guesses. Confidence: medium.
  4. A room invite is a link, not only a code. Confidence: medium.
  5. A shared result opens the same round. Confidence: low to medium.
- **Why**: the Wordle word is drawn from every five-letter surname in the player table, most of them unknown to fans, while
  a Wordle half the players solve is already among the hardest ever. A finished daily offers only Share and Close. A
  room invite is a six-digit code to type.
- **Case against**: there are few players, so none of this can be proven by numbers here, and more visitors would help more
  than any of it.
- **How it should behave**: Wordle takes five-letter names in the KNOWN band of `backend/trivia/questions/fame.py` (76
  today), and `NO_REPEAT_DAYS` comes down to about 60, or the pool runs dry. The 15 guesses and the third miss are guesses.
- **Not now**: a third daily before the first two can be won; more ranks, badges or boards. No sign that the three-minute
  clock in Tic-Tac-Toe drives people away.
- **What would change it**: visitors who solve the new Wordle leave as often as those who failed the old one.
- **Limits**: visitor games include our own logged-out tests and bunch on a few days, so they support this weakly.
- **Stefan**, 2026-12-28: build all five. The Wordle clue goes online too.
