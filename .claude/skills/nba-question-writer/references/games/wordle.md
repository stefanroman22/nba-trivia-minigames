# NBA Wordle (`wordle`) — a list of well-known names

**Points:** 500 on the first try, 100 less per extra try (online 200, 40 less).

Guess the last name of a well-known player, 5 or 6 letters. Solo: one word per Paris day
(`pick_daily_wordle`, 23:00 UTC). Online: a random word. Both deal from the same list.

## The list

`backend/trivia/data_static/wordle_names.json`, one row per word: `word` (upper case, A to Z only), `name` (the
player it stands for, shown at the end), `person_id` and `clue`. Adding or removing a name is a change to this file
only; Stefan approves the names. A casual fan must know the player: when in doubt, leave it out.

- One word, one player. Several players share a surname (Thomas, Williams): take the best-known one.
- `clue`: the team the player played most games for, and the years there ("76ers, since 2020"), 32 characters at most
  so it stays on one line. Check it against Wikipedia or basketball-reference, not from memory.
- `WORD_LENGTHS`, `NO_REPEAT_DAYS` (90) and `CLUE_AFTER_MISSES` (3) are in `backend/trivia/wordle_daily.py`.
- Fewer than about 90 names means words come back sooner: the pick then takes one of those used longest ago.
- Run `python manage.py test trivia.tests.test_wordle_words` after a change.

## Answers

Any letters count as a guess; the solution matches exactly. Accents and apostrophes are left out of the word
(Dončić is DONCIC) and kept in the name.
