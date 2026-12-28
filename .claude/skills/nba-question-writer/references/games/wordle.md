# NBA Wordle (`wordle`) — record-based, not written

**Points:** 500 on the first try, 100 less per extra try (online 200, 40 less).

Guess a 5-letter player surname. Solo: one word per Paris day (`pick_daily_wordle`, 23:00 UTC). Online: a
random word.

## Can the writer add questions? No.

The candidates are the surnames of known players (fame band 3 or better, owner 2026-12-22) that fold to
exactly 5 ASCII letters: about 128 (`trivia/wordle_daily.py`). The daily pick is random with a 180-day
no-repeat rule; once every word was used in that window it picks among the 15 used longest ago. There is no curated list
to edit. Tell Stefan at step 0 and stop; choosing words would be a code change.

## Answers

Any 5 letters count as a guess; the solution matches exactly (uppercased). Candidates are deduplicated
whatever their case ("DuVal" and "Duval" are one word).
