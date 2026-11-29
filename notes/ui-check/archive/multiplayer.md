# multiplayer.md — archived notes (retain.mjs)

## archived 2026-11-15

- (20261014-1153) MP-GAME-wordle timed out (420 s, shot stays on the lobby): not judged, no repro; check whether the wordle online start stalls before filing.
- (20261014-1153) The tictactoe duel-banner hold (1800 ms in TicTacToe.tsx) is cut short by the context's MATCH_RESULT, which fires the moment the relay settles the board; draws on pairB-D show 0 ms.

## archived 2026-11-29

- (20261025-0128) False positive / environment: `console.error ... net::ERR_HTTP2_PROTOCOL_ERROR` (x20-25) on MP-GAME-series-winner / name-logo / starting-five is the CI runner's network to an external host, not an app defect; dropped.
- (20261025-0128) False positive / environment: MP-GAME-wordle failed because the check stack's Django `GET /trivia/wordle/` returned 500 ("no wordle words available": the CI DB has no 5-letter surnames and no published wordle data). The app-side defect it exposed (intro has no exit on roundDataError, relay resumes into the dead intro) is filed; the 500 itself is not. After it, every later MP test fails at setup with "not on the idle card (screen: intro)": a cascade, not 15 defects. `grep "Round load failed" .ui-check/logs/socket-<port>.log` confirms the cause.
- (20261025-0128) tap-target warnings on phone-390 (om-exit 66x18, om-review 124x32, mp-back 24x24, modal-close 32x32) are warnings only; not filed (no failing criterion can reach them alone).
