# Design: online play relay — dead room after restart, Imposter finalize once, idle draw pays 0

Card: `t-20261213-online-play-relay-dead-room-after` · slug `online-play-relay-dead-room` · tier hard · risk high
Brief: `.team/run/online-play-relay-dead-room/brief.md` · written 2026-12-23 against `team/online-play-relay-dead-room`
Baseline measured before writing: `cd multiplayer_server && npm test` = 66 tests, 66 pass, about 100 s.

## 1. Decision summary
- **Dead room (S-07).** The client adds its room code to `identify` while it shows a room. The relay hands that
  code to the existing `roomGone(uid, code)` in the one branch of `onIdentified` where it does not seat the caller
  and has nothing else to say. `roomGone` already answers from the caller's own seat and `seatHistory` only
  (DECISIONS 2026-12-12), so a live code and an unused one get the same answer and no new answer logic is written.
- **Imposter.** `finalizeImposter` gets its own latch (`room.turn.finalized`) and `resolveVote` refuses to run
  outside the vote phase. Read of today's callers: each one is already guarded (`awaitingGuess`, the phase check,
  one reveal timer), so no double call was found that a client can cause today; the function itself has no guard,
  which is what the card's test pins down.
- **Idle draw.** A Tic-Tac-Toe draw declared by the four-timeouts rule (`tttTimeout`) scores 0 for both; a draw
  from a full or stuck board keeps 180. The score is `0`, not `null`: the room settles as a 0-0 tie as any round
  does, and Django logs the round with nothing awarded.
- No event is added or renamed, no payload field is removed, no `turnState` field is added, no env var is added.
- Engine: mixed

## 2. Interfaces

**Client to relay, `identify`** (one new optional field):

| Field | Type | When |
|---|---|---|
| `token` | `string` | always (unchanged) |
| `code` | `number` | only when `mp.code != null` and `mp.phase` is `lobby`, `intro`, `playing`, `waiting` or `results`; left out in `idle`, `searching`, `ended` |

An old relay ignores `code` (`({ token } = {})`). An old client sends none, and the new relay then behaves as today.

**Relay, `multiplayer_server/src/index.js`**
- `socket.on("identify", ({ token, code } = {}) => …)` passes `code` on: `onIdentified(verdict.user, code)`.
- `onIdentified(serverUser, code)`: the final `if / else if` chain gains a last `else { roomGone(uid, code); }`.
  Nothing else in the function changes. `code` is never used to look up `rooms`.

What a (re)connecting identify answers, by the caller's own state (rows 1 to 3 are today's behaviour, untouched):

| Caller's own state | Answer | Reads `code`? |
|---|---|---|
| Same socket identifying again (`prev.socketId === socket.id`) | nothing | no |
| Seated in a live room (`prev.roomCode`, still a member) | `resumeMatch` (+ `turnState`) | no |
| `awayRemoved` has the uid, or a stale `prev.roomCode` | `roomLeft { message: AWAY_MESSAGE }`, once | no |
| None of the above, `code` not a positive integer (missing, junk) | nothing | yes |
| None of the above, `seatNote(uid, code) === "away"` | `roomLeft { message: AWAY_MESSAGE }` | yes |
| None of the above, `seatNote(uid, code) === "left"` | nothing (they were told when they left) | yes |
| None of the above, no seat note (relay restarted, or older than `AWAY_NOTICE_MS`) | `roomLeft { message: GONE_MESSAGE }` | yes |

Rows 4 to 7 are `roomGone` as it stands; it is called, not copied or changed.

**Relay, `multiplayer_server/src/turnGames.js`**
- `const TTT_IDLE_DRAW_SCORE = 0;` next to `TTT_DRAW_SCORE`.
- `endTTT(room, helpers, drawScore = TTT_DRAW_SCORE)`: the draw branch assigns `drawScore`.
  `tttTimeout` calls `endTTT(room, helpers, TTT_IDLE_DRAW_SCORE)`; `handleTTT` keeps `endTTT(room, helpers)`.
- `room.turn.finalized: boolean` (Imposter only, private to the relay; `imposterStateFor` does not send it).
- `finalizeImposter(room, helpers)`: first lines
  `const t = room.turn; if (!t || t.game !== "imposter" || t.finalized) return; t.finalized = true;`
- `resolveVote(room, helpers)`: first line `if (room.turn.state.phase !== "vote") return;` (before `clearTimers`).
- `_test` gains `finalizeImposter`, `TTT_DRAW_SCORE`, `TTT_IDLE_DRAW_SCORE`.

**Client, `src/context/MultiplayerContext.tsx`** — `identifyNow`, at the emit (after its awaits, so the state is
the one at send time):
```ts
const s = mpRef.current;
const inRoom = s.code != null && s.phase !== "idle" && s.phase !== "searching" && s.phase !== "ended";
socket.emit("identify", inRoom ? { token, code: s.code } : { token });
```
No reducer change: `ROOM_LEFT` already closes a lobby to idle with the message and ends a match screen.

## 3. File plan
| File | Change |
|---|---|
| `multiplayer_server/src/index.js` | `identify` reads `code`; `onIdentified(serverUser, code)`; one `else { roomGone(uid, code); }`; comments on both |
| `multiplayer_server/src/turnGames.js` | `TTT_IDLE_DRAW_SCORE`, `endTTT` draw score argument, `finalizeImposter` latch, `resolveVote` phase guard, `_test` exports |
| `src/context/MultiplayerContext.tsx` | `identifyNow` sends `code` while in a room |
| `multiplayer_server/test/rooms.integration.test.js` | four new tests (step 2) |
| `multiplayer_server/test/hardening.integration.test.js` | one new test, one existing test extended (step 2) |
| `multiplayer_server/scripts/sim_turngames.js` | idle draw expects 0, played-out draw 180 labelled, new Imposter finalize-once sim (step 5) |
| `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` | MP-1, MP-3, MP-4, MP-7, Acceptance checks 2 and 3 (step 7) |

Scope note: `multiplayer_server/scripts/sim_turngames.js` is not in the brief's In list, but it is part of
`npm test` and asserts 180 for the idle draw today (line 319), so `npm test` cannot pass without changing it. It is
a test file; the engine names it in `assumed`. `multiplayer_server/package.json` is not touched (no new test file).

## 4. Risks
1. **Probing which friend rooms exist.** `identify` now carries a code a stranger can choose. Prevented: the code
   reaches only `roomGone`, which never reads `rooms.get(code)`; a non-seated caller with no history gets
   `roomLeft` for every positive integer. Test T5 compares the full event list for a live code and an unused one.
2. **A live player told their room is gone.** `roomGone` runs only when this process does not seat the caller and
   holds no away record for them, and it is silent for a caller seated anywhere. A seated player always takes the
   resume branch first, whatever code they sent (test T2, with the right code and with a wrong one).
3. **Two `roomLeft` for one reconnect.** The new call is the last `else` of the chain, so the away branch and
   `roomGone` cannot both run (test T3 counts exactly one).
4. **Same socket identifying again** (token refresh, `identifyNow` before a search or a join): the early return
   stays first, so the code is ignored there (test T6). A stale code from an `ended` screen is never sent, and one
   sent in a race is harmless: the reducer ignores `ROOM_LEFT` in `idle` and `searching`.
5. **More than one relay instance.** A reconnect landing on an instance that does not hold the room would now end
   the client's screen. Same assumption as `roomGone` for room events (2026-12-12): rooms are in memory, one
   instance. Not made worse by this card; named so nobody scales the relay without moving rooms to Redis.
6. **Separate deploys.** New client with old relay and old client with new relay both behave as today (section 2).
7. **Idle draw.** `0` goes through `settleMatch` unchanged: `rankRoom` ties every 0, `creditRoom` posts score 0,
   `awarding.award` pays only when `score > 0` (no points, no first-game bonus, no streak day) and logs the round,
   and the relay emits `pointsAwarded` only for `awarded > 0`. Win, loss and played-out draw are untouched: only
   the `tttTimeout` call site passes the new score. One active player cannot be dragged into it: any move resets
   `idleTurns`, so four timeouts in a row means neither player moved for two turns each.
8. **Imposter latch on the wrong round.** `finalized` lives on `room.turn`, which `dealRound` and `backToLobby`
   replace or clear together with the timer, so a new round starts unlatched.
9. **Test time.** The new integration tests wait a few hundred ms each and the sim adds one more 1.9 s board
   hold (the second idle room): `npm test` stays near 100 s.
10. **Next card** (`t-20261207-online-play-countdown-from-the-server-s`: `remainingMs` on turn events,
    `photo_version` in `publicUser`). This design adds no `turnState` field and does not touch `publicUser`,
    `broadcastTurnState`, `resumeFor` or `imposterStateFor`, so that card edits different lines of the same files.

Follow-ups, not built here (the engine copies them into `assumed`):
- `docs/games/MASTER_PLAN.md` row W2-5 still reads "draw 180" without the idle case.
- The results screen shows an idle draw as a 0-0 tie with no line saying why; copy for it would need a new
  `turnState` field and belongs to the parent card's client items.
- `submitScore` is not refused while a turn game is still loading (`room.turn` is null until `turnGames.init`
  resolves). Read in the code, not run. It should be refused for `TURN_GAMES` rooms.

## 5. Test plan
Gate 1 (the brief's commands, plus the relay's own suite, which gate 1 does not run):
- `npm run lint`
- `npx next typegen && npx tsc --noEmit`
- `npm run build`
- `DATABASE_URL="" python manage.py check && python manage.py test users trivia`
- `node --check multiplayer_server/src/index.js && node --check multiplayer_server/src/turnGames.js`
- `cd multiplayer_server && npm test` (run by the engine in step 8: a Done-when line)

Gate 2 (QA assertions, copied into the brief). Smoke only: the provider with the changed `identifyNow` is mounted on
every route. No online flow is listed: a relay restart cannot be driven from the QA script, and the cloud QA
cannot run online play (RETRO 2026-11-01, 2026-11-02); the integration tests are the proof.
```json
[
  { "route": "/", "selector": ".app-shell", "expect": "visible" },
  { "route": "/", "selector": ".games-grid3 .gtile", "expect": "count>=5" }
]
```

New tests the engine adds:

| Id | File | Test |
|---|---|---|
| T1 | `test/rooms.integration.test.js` | identify with a code this relay does not know answers `roomLeft` (/no longer running/), once; junk codes and no code answer nothing |
| T2 | `test/rooms.integration.test.js` | a seated player on a new socket identifying with the room's code gets `resumeMatch` for that code and no `roomLeft`; the same with a wrong code |
| T3 | `test/rooms.integration.test.js` | a guest removed after the lobby grace who identifies with the room's code gets exactly one `roomLeft` (/away too long/) |
| T4 | `test/rooms.integration.test.js` | identify with the code of a room the player left answers nothing |
| T5 | `test/hardening.integration.test.js` | a stranger's identify gets the same events for a live friend-room code and an unused one; the host hears nothing |
| T6 | `test/hardening.integration.test.js` | extend "re-identifying the same socket…": with the room's code it still does not resume, tell the opponent or send `roomLeft` |
| S1 | `scripts/sim_turngames.js` | idle draw (four timeouts in a row, with and without earlier moves) settles 0/0 tie; stuck-board draw settles 180/180 |
| S2 | `scripts/sim_turngames.js` | Imposter: last two votes in one tick, then guess + disconnect + timeout + a direct second finalize in one tick: one `settleMatch`, one final `turnState` per member, scores applied once |

S2's direct second `finalizeImposter` call is the part that fails on today's code (two settles); the rest of S2 and
S1's 180 case pass before and after and guard the behaviour that must not move.

## Implementation plan

1. `[opus]` **`multiplayer_server/src/index.js` — identify takes the code.**
   Change the handler signature to `({ token, code } = {})` and the call to `onIdentified(verdict.user, code)`.
   Change `function onIdentified(serverUser)` to `(serverUser, code)` and append `else { roomGone(uid, code); }`
   after the `else if (away || prev?.roomCode) { … }` block. Do not move the `prev?.socketId === socket.id` early
   return, do not edit `roomGone`'s body. Extend two comments: above the handler ("the client also sends the room
   code its screen shows; it is a hint, answered by roomGone from the caller's own state") and in `roomGone`'s
   comment (add "and an identify that names a room" to the list of callers).
   Done when: `node --check multiplayer_server/src/index.js` exits 0; `git diff` of the file shows only those
   lines; inside the `identify` handler and `onIdentified` there is no `rooms.get(code)`, `rooms.has(code)` or
   `Number(code)` (the only use of `code` is the `roomGone(uid, code)` argument).

2. `[opus]` **`multiplayer_server/test/rooms.integration.test.js`, `multiplayer_server/test/hardening.integration.test.js` — T1 to T6.**
   Use players no earlier test of the file seats in a room (add names to the file's `NAMES` if none is free), so
   `seatHistory` is empty for them. Every "new socket" is `await connect()` followed by
   `emit("identify", { token: tok(name), code })`; do not use the `player()` helper for these (it sends no code).
   - T1: one socket, `code: 999999`: `next(s, "roomLeft")` matches `/no longer running/`, and a listener counting
     `roomLeft` on that socket (registered before the emit) has counted exactly 1 after 400 ms. Then one fresh socket per value of
     `"abc"`, `-1`, `0`, `1.5`, `{}`, `null` and one with no `code`: `arrives(s, "roomLeft", 300)` is false for each.
   - T2: host creates a `name-logo` room of 2, guest joins. Open the guest's second socket with `connect()`
     first, then close the first and identify at once on the second with `code: snap.code` (the file runs with a
     300 ms grace): `resumeMatch` arrives with `code === snap.code` and `phase === "lobby"`,
     `arrives(s2, "roomLeft", 500)` is false. Repeat with a third socket and `code: 999999`: same two asserts.
     Host leaves at the end.
   - T3: copy the setup of "a lobby guest back after the lobby grace is told they left the room"; the returning
     socket identifies with `code: snap.code`; a listener counting `roomLeft` (registered before the emit) has
     counted exactly 1 after 500 ms and its message matches `/away too long/`.
   - T4: a player creates a room, `leaveMatch`, waits 150 ms, then a new socket identifies with that code:
     `arrives(s, "roomLeft", 400)` is false.
   - T5 (hardening file, after "a non-member gets the same answer…"): a host creates a `name-logo` friend room and
     records its own events with `onAny`. A stranger opens two fresh sockets, each recording with `onAny`; the
     first identifies with the live code, the second with `999998`; after 400 ms each,
     `assert.deepEqual(live, unused)`, both equal `[["roomLeft", { message: "This room is no longer running." }]]`,
     and the host's list is empty.
   - T6: in "re-identifying the same socket does not resume or tell the opponent", keep the existing emit and add
     a second one with `code` (the `code` returned by `matchUp`); also `record(eve, "roomLeft")`; all three records
     are empty after the wait.
   Done when: `cd multiplayer_server && node --test test/rooms.integration.test.js test/hardening.integration.test.js`
   passes with 5 more tests than before (T6 extends one), and T1's first assert and T5 fail when step 1's `else`
   line is commented out (check once, then restore).

3. `[sonnet]` **`multiplayer_server/src/turnGames.js` — idle draw pays 0.**
   Add `const TTT_IDLE_DRAW_SCORE = 0;` under `TTT_DRAW_SCORE` with a one-line comment (owner, 2026-12-22: a draw
   nobody played for pays nothing). Give `endTTT` the third parameter `drawScore = TTT_DRAW_SCORE` and use it in
   the `s.draw` branch. In `tttTimeout`, call `endTTT(room, helpers, TTT_IDLE_DRAW_SCORE)`. Leave `handleTTT`'s
   call, the win and loss scores, `TTT_IDLE_TURNS_DRAW` and the state shape alone. Update the comment above
   `TTT_IDLE_TURNS_DRAW` to say the idle draw pays 0.
   Done when: `grep -n "endTTT(" multiplayer_server/src/turnGames.js` shows exactly three lines (definition,
   `tttTimeout` with `TTT_IDLE_DRAW_SCORE`, `handleTTT` without a third argument) and `node --check` exits 0.

4. `[sonnet]` **`multiplayer_server/src/turnGames.js` — Imposter settles once.**
   Add the latch lines of section 2 at the top of `finalizeImposter` (before `clearTimers`) and the phase guard at
   the top of `resolveVote`. Add `finalized: false` to the `room.turn` object in `initImposter`. Add
   `finalizeImposter`, `TTT_DRAW_SCORE`, `TTT_IDLE_DRAW_SCORE` to `_test`. Do not add `finalized` to
   `imposterStateFor`.
   Done when: `node --check` exits 0 and `grep -n "finalized" multiplayer_server/src/turnGames.js` shows the init,
   the guard and the set (two or three lines), none inside `imposterStateFor`.

5. `[sonnet]` **`multiplayer_server/scripts/sim_turngames.js` — S1 and S2.**
   S1, in `simTTTStalemate`: change `idleScored` to `x.score === turnGames._test.TTT_IDLE_DRAW_SCORE && x.outcome === "tie"`
   and also require `idle.scores` values to be strictly `0` (not `null`); reword its log line to "settled 0/0 tie".
   Add a second idle room (new code, two new names) that gets four `_test.onTimeout` calls with no move at all
   and the same asserts. Change `deadScored` to compare with `turnGames._test.TTT_DRAW_SCORE` and say "played-out
   draw pays 180" in its log line. Return the conjunction of all of them.
   S2, new `async function simImposterOnce()` after `simImposter`, with its own room of three and helpers whose
   `settleMatch` and `toUid` are wrapped to count calls (`settles`, and `turnState` emits per uid). Case A: play
   both clue rounds; the imposter votes first for a civilian; then the two civilians vote for the imposter with
   two `handleAction` calls and nothing awaited between them; assert `phase === "reveal"`, `t.caught === true`,
   each civilian's `state.scores` is exactly 1, `settles === 0`. Reset the emit counters, then with nothing
   awaited between them call: `handleAction(guess, the mystery's full name)`, `turnGames.onDisconnect(room, imposter, helpers)`,
   `turnGames._test.onTimeout(room, helpers)`, `turnGames._test.finalizeImposter(room, helpers)`. Assert
   `settles === 1`, exactly one `turnState` per member since the reset, imposter's score exactly 3, civilians
   exactly 1 each, `room.scores` equal to `state.scores`. Case B: a second room; nobody votes for the imposter, so
   it is not caught (name the civilians C1 and C2: the imposter and C2 vote for C1, C1 votes for C2); right after
   the last vote call `_test.finalizeImposter` twice; assert `settles === 1` and the
   imposter's score is exactly 2 (both civilians missed). Read the imposter from `room.turn.imposterUid`; do not
   assume who it is. Add the result line `Imposter finalized once          : PASS|FAIL` and include it in the
   exit condition.
   Done when: `cd multiplayer_server && node scripts/sim_turngames.js` exits 0 and prints every result line as PASS;
   with step 4's latch line commented out it exits 1 on "Imposter finalized once" (check once, then restore).

6. `[sonnet]` **`src/context/MultiplayerContext.tsx` — send the code.**
   In `identifyNow`, replace `socket.emit("identify", { token });` with the three lines of section 2 and extend
   the comment above it: the room code the screen shows goes along so a relay that restarted can say the room is
   gone; still no user object. `mpRef` is already declared above `identifyNow`. No other line of the file changes
   (no reducer case, no handler, no dependency array: `mpRef` is a ref).
   Done when: `grep -n 'emit("identify"' src/context/MultiplayerContext.tsx` shows exactly one line and it is the
   conditional one; `git diff --stat` for the file is under 10 lines. Typecheck and lint are gate 1's.

7. `[sonnet]` **`docs/constraints/MULTIPLAYER_CONSTRAINTS.md` — keep the rules true.**
   - MP-1: `socket.emit("identify", { token })` becomes `{ token, code? }`, plus one sentence: `code` is the room
     the client's screen shows (`lobby` to `results`), a hint and never authority; the relay resumes from its own
     seat record and otherwise answers through `roomGone`.
   - MP-4: in the client-to-server list, `identify` (`{ token, code? }`; …).
   - MP-7: after "tells the others (…)", add: an identify from a new socket whose caller the relay does not seat
     is answered by `roomGone(uid, code)` (`roomLeft` "This room is no longer running." after a restart, the away
     message from seat history, nothing for a room the player left, a junk code or no code); the same socket
     identifying again ignores the code.
   - MP-3: one paragraph after the first: Tic-Tac-Toe online scores are win 300, loss 45, played-out draw (full or
     stuck board) 180, idle draw (`TTT_IDLE_TURNS_DRAW` timeouts in a row) 0 (owner, 2026-12-22); Imposter's
     `finalizeImposter` is idempotent per round (`room.turn.finalized`), so a new caller cannot settle twice.
   - Acceptance check 2: add `Imposter finalized once : PASS` to the observed lines. Acceptance check 3: extend the
     last sentence to "…a room event or an identify…".
   Done when: `grep -n "code?" docs/constraints/MULTIPLAYER_CONSTRAINTS.md` hits MP-1 and MP-4, and
   `grep -n "idle draw" docs/constraints/MULTIPLAYER_CONSTRAINTS.md` hits MP-3.

8. `[sonnet]` **Prove it and report.**
   Run `cd multiplayer_server && npm test`: 0 failures, at least 71 tests (66 today plus T1 to T5; the sim counts
   as one). Write `.team/run/online-play-relay-dead-room/build-report.json` with `touched` (the seven files of
   section 3), `testsAdded` (T1 to T6, S1, S2) and `assumed` holding: the two readings from the brief (idle draw =
   the four-timeouts rule even after earlier moves; "Yes turn 0" = pays 0), the scope note on
   `scripts/sim_turngames.js`, that no double finalize reachable from a client was found (the latch is defensive),
   and the three follow-ups of section 4.
   Done when: the test run's summary shows `# fail 0` and the report file parses as JSON.

Brief's Done-when, mapped: unknown code gets `roomLeft` = T1 (step 2) · Imposter finalizes once = S2 (step 5) ·
idle draw 0, played-out 180 = S1 (step 5) · `npm test` passes = step 8 · resume with a live code, no code as today
= T2, T1 (step 2) · client sends the code only in a room = step 6.
