# Guess the Series Winner (`series-winner`, pool `playoff`) — record-based, not written

**Points:** 10 easy, 20 medium, 40 hard per right answer, 200 at most.

One round = one completed playoff series; the player clicks the team that won.

## Can the writer add questions? No.

The pool is every completed series from the NBA's playoff game log: 908 (80 seasons, 1946-47 to
2025-26; First Round 380, Conf. Semis 288, Conf. Finals 160, Finals 80). The four 1953-54 round-robin
meetings are excluded (owner, 2026-12-22) and `validate_pool` rejects them. About 15
a season arrive with the data refresh. Play-in games and unfinished series are dropped. Tell Stefan this at
step 0 and stop.

## Answers

A click on one of the two team names, compared with `winner`; team names are the season's own. No known
way a correct pick is rejected.
