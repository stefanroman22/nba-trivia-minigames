# multiplayer.md — archived notes (retain.mjs)

## archived 2026-11-15

- (20261014-1153) MP-GAME-wordle timed out (420 s, shot stays on the lobby): not judged, no repro; check whether the wordle online start stalls before filing.
- (20261014-1153) The tictactoe duel-banner hold (1800 ms in TicTacToe.tsx) is cut short by the context's MATCH_RESULT, which fires the moment the relay settles the board; draws on pairB-D show 0 ms.

## archived 2026-11-29

- (20261025-0128) False positive / environment: `console.error ... net::ERR_HTTP2_PROTOCOL_ERROR` (x20-25) on MP-GAME-series-winner / name-logo / starting-five is the CI runner's network to an external host, not an app defect; dropped.
- (20261025-0128) False positive / environment: MP-GAME-wordle failed because the check stack's Django `GET /trivia/wordle/` returned 500 ("no wordle words available": the CI DB has no 5-letter surnames and no published wordle data). The app-side defect it exposed (intro has no exit on roundDataError, relay resumes into the dead intro) is filed; the 500 itself is not. After it, every later MP test fails at setup with "not on the idle card (screen: intro)": a cascade, not 15 defects. `grep "Round load failed" .ui-check/logs/socket-<port>.log` confirms the cause.
- (20261025-0128) tap-target warnings on phone-390 (om-exit 66x18, om-review 124x32, mp-back 24x24, modal-close 32x32) are warnings only; not filed (no failing criterion can reach them alone).

## archived 2026-12-13

- (20261101-0226) Flaky / not judged: MP-PROP-01 and MP-TIMEOUT-01 both timed out (420 s) on pair A only; the shots stop with the joiner on the last answer's feedback and the host on the waiting screen (every other pair, and MP-GAME-series-winner on pair A, ended fine). Relay log had no errors; no repro, so no finding. If it recurs on pair A in the same place, treat the match not ending after the joiner's last answer as a possible blocker.
- (20261101-0226) False positive: `clipped` on `button.om-exit` (MP-MATCH-01, phone-414 host, "cut by .stage-shell > div:nth-of-type(2)") is AutoHeight's `overflow: hidden` while the stage glides into the playing screen; the crop shows plain "Exit game". Transient, dropped.
- (20261101-0226) Flaky: `resume` ".om-chip-state opponent chip Playing" on MP-RES-01 phone-414 (host) only; the "disconnected / reconnected" notices were seen, the other three pairs saw Reconnecting. The chip label is short-lived (fast reload ~0.6-1.1 s); dropped.
- (20261101-0226) Marginal: `cls` 0.103 on `aside.game-aside` (MP-PROP-01 pairD host, Accept → new match) is 0.003 over budget on one pair; dropped (the footer CLS finding covers the same cause: stage/aside heights moving content below on phones).
- (20261108-0241) Recurred, filed as `match-flow` major: MP-PROP-01 and MP-TIMEOUT-01 time out (420 s) on pair A again, same place (host waiting, joiner stops after its first feedback shot; `onFirstFeedback` is the only per-turn shot, so the joiner's later rounds are unseen). Intermittent: pairs B-D and MP-GAME-series-winner pass. The relay log (`.ui-check/logs/socket-<port>.log`) logs no 1v1 submit lines, so it cannot show it.
- (20261108-0241) Flaky / dropped: `resume` `.om-chip-state` "opponent chip Playing" on MP-RES-01 now on 3 of 4 pairs (B, C, D hosts), pair A passes; the "disconnected / reconnected" notices were seen on all, and the Finished chip uses the same oppStatus path, so the reducer works; likely the 0.5 s Reconnecting window vs `recordTexts`. If it stays on 3 pairs next run, check `SwapText` with `reserveWidth` vs `innerText` in `.om-chip-state`.
- (20261108-0241) False positive: `clipped` on `.om-chip-state` span "Playing" (MP-MATCH-01 pairD host phone-414) is again AutoHeight overflow during the glide into the playing screen; crop reads fine.
- (20261108-0241) Judge shortcut: the notice covering the clock is visible in `shots/MP-GAME-tictactoe/mp@pairA-joiner-rejected.jpg` (phone-390); tap-target on `.om-exit` also shows as touch warnings on every game.

## archived 2026-12-20

- (20261115-0256) Check bug filed (`mp-rank-up-modal`): the pair-A timeouts of MP-PROP-01 / MP-TIMEOUT-01 (also 20261101, 20261108: not a relay stall) are the Rank up! modal over the host's results screen; the call log shows `modal-backdrop ... intercepts pointer events` on Play again for 420 s. Look for that line in `.ui-check/logs/check-*.log` before judging a pair-A timeout as match-flow.
- (20261115-0256) Filed `duel-banner` (.ttt-banner) as one finding for MP-GAME-tictactoe + MP-RESULT-02: the relay settles in the same tick as the final board (turnGames.js endTTT) and the MATCH_RESULT reducer leaves `playing` at once, so the renderer's 1.8 s hold never shows (332 ms joiner/desktop host, 0 ms phone/tablet hosts). Also filed the phone-390 `notice-covers` and the `om-exit` tap-target (fails only where it is within 24 px of another target; warnings elsewhere).
- (20261115-0256) Dropped: `clipped` on `button.om-exit` (MP-PROP-02 phone-360/414 host + phone-390 joiner, MP-MATCH-01 phone-390 joiner) is the AutoHeight glide's overflow: hidden again (third week), not a defect.
- (20261115-0256) Flaky / dropped: MP-RES-01 `resume` chip "Playing" on phone-360 and phone-414 hosts only (pairs A and D passed). `OpponentChip` uses SwapText mode="wait": a reconnect inside the exit animation (~0.15 s) can show Playing again without Reconnecting ever painting. If it keeps recurring, have the spec assert the chip's `is-offline` class (or the notice) instead of its text.

## archived 2026-12-27

- (20261122-0322) Check bugs filed instead of dropping again: `mp-clipped-autoheight-glide` (clipped on `.om-exit` / chip text during the AutoHeight glide, MP-MATCH-01 / MP-PROP-02) and `mp-resume-chip-race` (MP-RES-01 `resume` chip text on 4 hosts; assert `.om-chip.is-offline` instead). Re-filed `duel-banner`, phone-390 `notice-covers` (.om-notice over .ttt-turn/.ttt-clock, shot `MP-GAME-tictactoe/mp@pairA-joiner-rejected.jpg`) and `om-exit` tap-target (MP-GAME-name-logo).
- (20261122-0322) 66 more warnings are the tap-target-touch family (om-exit 66x18, om-review 124x32, mp-back 24x24, modal-close 32x32 on every online game); not filed (warnings, covered by the om-exit tap-target finding's fix note).
