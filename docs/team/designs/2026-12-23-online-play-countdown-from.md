# Design — Online play: countdown from the server's remaining time; no photos in room messages

Card `t-20261207-online-play-countdown-from-the-server-s` · slug `online-play-countdown-from` · 2026-12-23
Brief: `.team/run/online-play-countdown-from/brief.md` · branch `team/online-play-countdown-from` (from origin/dev)

## 1. Decision summary

Engine: mixed (one `[opus]` step, the relay integration test; everything else `[sonnet]`).

- **Clock.** The relay adds `remainingMs` to every turn state at the moment it sends it (one helper, used by
  the only two functions that emit `turnState`). `deadlineTs` stays on the wire for old clients.
- **Client clock.** The socket handler in `MultiplayerContext.tsx` rewrites `deadlineTs` to
  `receipt time + remainingMs` before the state enters `MpState`. Both renderers already compute
  `deadlineTs - Date.now()`, so they now count down from the server's remaining time on the device's own
  clock, and **no file under `src/Game Renderers/` changes**. A remount mid-turn reads the same stored value.
- **Photos.** `publicUser` sends `photo_version` and no `profile_photo`. Django's `user_payload` gains
  `photo_version`. The client fills `profile_photo` with the existing photo URL
  (`friendPhotoUrl(id, photo_version)`) at the same socket boundary, so every surface (chips, VS intro,
  results, standings, friend lobby, Imposter seats, answer review) keeps reading `profile_photo` and
  **no component changes**.
- **Any deploy order works.** Old relay: no `remainingMs` → state untouched; `profile_photo` present → kept.
  Old client on the new relay: `deadlineTs` as before, default avatars. New relay on old Django (no
  `photo_version` in `/api/me/`): a player with a photo is sent version `1`, which the photo endpoint answers
  with the current bytes, uncached.

## 2. Interfaces

**Relay → client, `turnState`** (envelope `{ code, game, state }` unchanged):

| field | type | meaning |
|---|---|---|
| `state.deadlineTs` | `number \| null` | unchanged: relay-clock epoch ms |
| `state.remainingMs` | `number \| null` | new: `max(0, deadlineTs - Date.now())` on the relay at send; `null` when `deadlineTs` is `null` |

**Relay → client, every player object** built by `publicUser` (`matchFound.you/opponent/opponents`,
`resumeMatch.opponents/opponent/standings`, `matchResult.standings`, lobby `members`):

```js
{ id, masked: false, username, photo_version, rank, points }   // profile_photo removed
```
`photo_version`: integer, `0` = no photo. Unknown player stays `{ id: null, masked: false, username: "Player" }`.

**Django** `users.views.user_payload` (so `/api/me/`, login, register, refresh, photo upload answers):
`"photo_version": user.profile_photo_version` (int, 0 = no photo). `profile_photo` (inline data URL) stays:
the site shows the signed-in user's own photo from it. No model change, no migration, no new endpoint.

**Client, new file `src/utils/onlineWire.ts`** (pure, no imports, so the node test can load it):

```ts
export interface WirePlayer { id?: string | null; profile_photo?: string | null; photo_version?: number }

/** deadlineTs moved onto this device's clock: receipt time + the relay's remainingMs.
 *  No finite remainingMs (old relay, or no clock running) returns `state` itself, unchanged. */
export function rebaseTurnClock<T>(state: T, now: number = Date.now()): T

/** profile_photo filled from id + photo_version through `urlFor`.
 *  A truthy profile_photo (old relay: inline image) returns `p` itself, unchanged. */
export function withPhoto<T extends WirePlayer>(p: T, urlFor: (id: string, version: number) => string | null): T
```

**Client type** `PlayerInfo` (`src/types/types.tsx`): add `photo_version?: number`.

**Reused, not duplicated:** `friendPhotoUrl(id, version)` from `src/hooks/useFriends.ts` builds
`${BACKEND_URL}/users/<id>/photo/?v=<version>` and returns `null` for version 0 or undefined.

No new event, env var, route, table column or prop.

## 3. File plan

| File | Change |
|---|---|
| `backend/users/views.py` | `user_payload`: one key, `photo_version` |
| `backend/users/photos.py` | one docstring sentence in `profile_photo_view` (the relay no longer hands out the image) |
| `backend/users/test_photos.py` | new test: `/me/` and the upload answer carry `photo_version` (0, then 1, then 2) |
| `multiplayer_server/src/index.js` | `publicUser` (lines 244–257 only): `photo_version` instead of `profile_photo`; new `photoVersionOf` above it |
| `multiplayer_server/src/turnGames.js` | new `wireState` helper; `broadcastTurnState` and `resumeFor` (lines 128–147 only) emit `wireState(state)` |
| `multiplayer_server/test/wire.integration.test.js` | **new**: `remainingMs`, 90 s clock skew, no `data:image`, join messages under 2 KB, `photo_version` values |
| `multiplayer_server/package.json` | add the new test file to the `test` script |
| `src/utils/onlineWire.ts` | **new**: `rebaseTurnClock`, `withPhoto`, `WirePlayer` |
| `scripts/test-online-wire.mjs` | **new**: node test of the two helpers (new relay, old relay, 90 s skew) |
| `package.json` | script `test:online-wire` |
| `src/types/types.tsx` | `PlayerInfo.photo_version?: number` |
| `src/context/MultiplayerContext.tsx` | two imports, one module-level `photo` helper, `withLocalGame` maps members, handlers `matchFound`, `turnState`, `matchResult`, `resumeMatch` |
| `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` | Rule MP-2 only: one paragraph on the turn clock and photos |

Not touched, on purpose: `src/Game Renderers/**`, `src/components/**`, `src/utils/turnReview.ts`,
`multiplayer_server/scripts/sim_turngames.js`, `multiplayer_server/test/rooms.integration.test.js`,
`multiplayer_server/test/hardening.integration.test.js`, `multiplayer_server/src/identity.js`, any workflow.

## 4. Risks

1. **Merge with `review/online-play-relay-dead-room`.** That branch changes `index.js` at lines 874–985
   (`identify`/`onIdentified`), `turnGames.js` at lines 55–70, 250, 336–347, 434, 509, 557–568 and the
   exports, `MultiplayerContext.tsx` at 495 (the `identify` emit), `sim_turngames.js`, the two existing
   integration test files and MP-1/3/4/7 plus the Acceptance checks. This plan stays in `index.js` 244–257,
   `turnGames.js` 128–147, `MultiplayerContext.tsx` 22–34, 419 and 553–605, MP-2, and puts every new test in
   a new file. Neither `package.json` is touched by that branch. Step 8 proves it with `git merge-tree`.
   One overlap remains and is not code: both branches append an entry at the end of `docs/team/DECISIONS.md`,
   so whichever lands second resolves that file by keeping both entries.
2. **Transit time.** `remainingMs` is measured at send; the client adds it at receipt, so its clock runs
   late by the network delay (well under a second). The relay's own timer decides the turn; a move sent
   after it fired gets the existing `turnReject`. Accepted: the error it replaces is unbounded.
3. **Device clock stepped mid-turn** (manual change, NTP jump). Both terms use the same device clock, so only
   a step between two states shows, and the next `turnState` corrects it. Not handled further.
4. **Hidden semantics of `deadlineTs`.** In `MpState` it is now device-clock time. Written down in
   `rebaseTurnClock`'s comment and in MP-2, since the renderers are not edited.
5. **Old Django under the new relay.** `photo_version` missing → `photoVersionOf` sends `1` when the cached
   `/me/` user has a `profile_photo`, else `0`. `profile_photo_view` answers a `?v=` that is not the current
   version with the current bytes and `Cache-Control: no-cache`, so a wrong photo is never cached.
6. **Photo URL that 404s** (photo removed or account banned after the relay cached the user). Every `<img>`
   that shows a relay player already falls back on `onError` (`OpponentChip`, `PlayerCard`, the standings row,
   the `FriendPlay` seat, `SeatAvatar`). No change needed.
7. **QA environment** (RETRO 2026-10-28, 2026-11-01, 2026-12-14: game audits and two-player rounds fail in the
   cloud lane for want of round data). The diff touches no renderer and no `src/components/ui/**`, so gate 2
   runs only the `/` smoke plus one flow whose first half (lobby, VS intro) needs no round data. The wire
   behaviour is proven by tests that need no browser.
8. **Old client, new relay:** default avatars for other players until reload. Accepted in the brief.

## 5. Test plan

Gate 1 (unchanged): `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm run build`,
`DATABASE_URL="" python manage.py check && python manage.py test users trivia`.

Not run by any gate; the engine runs each once and reports the result in `build-report.json`:
- `cd multiplayer_server && npm test` (Node 22; `npm ci --prefix multiplayer_server` first if `node_modules` is missing)
- `npm run test:online-wire`

New tests the engine adds:
- `backend/users/test_photos.py` — `photo_version` in the `/me/` payload.
- `multiplayer_server/test/wire.integration.test.js` — cases listed in step 4.
- `scripts/test-online-wire.mjs` — cases listed in step 5.

Done-when → proof:

| Done when | Proof |
|---|---|
| Relay tests cover `remainingMs`; a client 90 s off shows the right countdown | step 4 cases a–d; step 5 case 2 |
| A room join message is under 2 KB | step 4 case e |
| `npm test` passes, no `data:image` in any room, match or turn payload | step 4 case f; step 8 |
| Backend test: `/me/` includes `photo_version` | step 1 |
| Old relay payload: countdown uses `deadlineTs`, `profile_photo` still renders | step 5 cases 3 and 6 |
| 390x844 two-player match: photo `src` is `/users/<public_id>/photo/?v=N`, default avatar without one | QA flow below |

QA assertions (gate 2), copied into the brief:

```json
[
  {
    "flow": "Two-player friend room at 390x844 with the lane's Django, relay and web. Accounts A and B; give A a photo without the upload form (the photo check service is not in the lane): in `manage.py shell`, set A.profile_photo_data = users.photos.normalize_profile_photo(<any PNG bytes>) and A.profile_photo_version = 1, save. B has no photo. Part 1 (needs no round data): A creates a friend room for any visible game, B joins by code. On B's screen the lobby seat image of A (`.fp-seat-av` in A's `.fp-seat`) has a src containing `/users/<A public id>/photo/?v=1` and has loaded (naturalWidth > 0); on A's screen B's seat shows the default avatar (src contains `default`). A starts the match: on B's VS intro, A's player card image (`.om-pc-avatar img`) src contains `/users/<A public id>/photo/?v=1`; on A's VS intro, B's card shows the default avatar. No image src on either screen for the other player starts with `data:image`. Part 2 (only if the lane can deal a round): both finish the round; on B's results, A's card image src contains `/users/<A public id>/photo/?v=1`, and on A's results B's card shows the default avatar. If the lane cannot deal a round (no round data in the sandbox), report Part 2 as not verified: environment, not as a failure."
  }
]
```

## Implementation plan

1. `[sonnet]` **Django: `photo_version` in the user payload.**
   Files: `backend/users/views.py`, `backend/users/photos.py`, `backend/users/test_photos.py`.
   - `user_payload`: after the `"profile_photo"` line add
     `"photo_version": user.profile_photo_version,` with the comment
     `# 0 = no photo. The relay sends this instead of the image; clients build /api/users/<id>/photo/?v=N.`
   - `profile_photo_view` docstring: replace "and a photo is already handed to any online opponent by the
     multiplayer relay" with "and the multiplayer relay gives every online opponent this URL".
   - `UpdateProfilePhotoTests`: add `test_user_payload_carries_photo_version`: a new user's
     `GET reverse("get_user")` has `user["photo_version"] == 0`; after one upload through `self._upload` the
     upload answer and `/me/` both have `1`; after a second upload `/me/` has `2`. Reuse the class's existing
     login and PNG helpers.
   Done: the new test is in the file and reads true against `views.py`; gate 1 runs
   `python manage.py test users trivia`.

2. `[sonnet]` **Relay: `photo_version` instead of the image.**
   File: `multiplayer_server/src/index.js`, lines 244–257 only.
   - Above `publicUser` add:
     ```js
     /** Django from before `photo_version` was in /api/me/ (relay, Django and site deploy separately): the
      *  player has a photo but its version is unknown. 1 is safe: the photo endpoint answers a ?v= that is
      *  not the current version with the current bytes, uncached (backend/users/photos.py). */
     const photoVersionOf = (user) =>
       Number.isInteger(user.photo_version) ? user.photo_version : user.profile_photo ? 1 : 0;
     ```
   - In `publicUser` replace the line `profile_photo: user.profile_photo ?? null,` with
     `photo_version: photoVersionOf(user),   // never the image: clients load /api/users/<id>/photo/?v=N`.
   - Change nothing else in the file (not `identify`, not `onIdentified`, not `players`).
   Done: `grep -n "profile_photo" multiplayer_server/src/index.js` shows only the `photoVersionOf` lines;
   `node --check multiplayer_server/src/index.js` exits 0.

3. `[sonnet]` **Relay: `remainingMs` on every turn state.**
   File: `multiplayer_server/src/turnGames.js`, lines 128–147 only.
   - Above `broadcastTurnState` add:
     ```js
     /** A turn state as it goes on the wire: plus `remainingMs`, the time left on the turn clock measured
      *  on the relay's clock at send. Clients count down from it; `deadlineTs` stays for clients that
      *  predate it. Computed here, per send, so a resume mid-turn gets the time left now. */
     function wireState(state) {
       return { ...state, remainingMs: state.deadlineTs != null ? Math.max(0, state.deadlineTs - Date.now()) : null };
     }
     ```
   - In `broadcastTurnState` and in `resumeFor`, change `{ code: room.code, game: t.game, state }` to
     `{ code: room.code, game: t.game, state: wireState(state) }`. These are the only two `turnState` emits.
   - Do not store `remainingMs` on `room.turn.state`, do not touch any `deadlineTs` assignment, the timers,
     or `module.exports`.
   Done: `grep -c "wireState(state)" multiplayer_server/src/turnGames.js` prints 2;
   `grep -n '"turnState"' multiplayer_server/src/turnGames.js` shows exactly those two lines.

4. `[opus]` **Relay integration test (new file).**
   Files: `multiplayer_server/test/wire.integration.test.js` (new), `multiplayer_server/package.json`.
   - Copy the harness of `test/rooms.integration.test.js` lines 1–130 (fake Django + questions store, relay
     spawn with `ALLOW_HIDDEN_GAMES: "imposter"`, `MIN_FINISH_SCALE: "0"`, `connect`, `next`, `wait`,
     `player`, `createRoom`, `join`) and its `fourMoves` helper (lines 908–916). Do not edit the existing
     test files.
   - Fake `/api/me/` users: `Ann` and `Bob` with `profile_photo: "data:image/jpeg;base64," + "A".repeat(30000)`
     and `photo_version: 3`; `Cat` with the same `profile_photo` and **no** `photo_version` (old Django);
     `Dan`, `Eve`, `Gus`, `Hank`, `Ivy` with neither. No player is used by two tests.
   - Every socket records all it receives: `s.onAny((event, payload) => seen.push({ event, payload }))`.
   - Test 1, Tic-Tac-Toe friend room, Ann hosts, Bob joins, Ann emits `startRoomNow` (`{ code }`):
     a. first `turnState`: `state.remainingMs` is a number, `> 24000` and `<= 25000`; `state.deadlineTs` is
        still a number and `Math.abs(state.deadlineTs - Date.now() - state.remainingMs) < 1000`.
     b. 90 s skew, with the relay's real payload: `const deviceNow = Date.now() - 90000;` the countdown a
        client shows, `Math.ceil((deviceNow + state.remainingMs - deviceNow) / 1000)`, is `25`; the old
        arithmetic `Math.ceil((state.deadlineTs - deviceNow) / 1000)` is `>= 114` (the bug the card names).
     c. after the player whose `turnUid` it is claims a cell (`turnAction`
        `{ code, action: { type: "claim", cell, playerName } }`, as the rooms test sends it), the next
        `turnState` has `remainingMs > 24000` again.
     d. resume: `wait(500)`, then Bob connects a second socket and identifies; its `turnState` (from
        `resumeFor`) has `remainingMs` at least 400 below the value in (c) and `> 0`; its `resumeMatch`
        arrived too. Bob plays the rest of the test on this second socket (it records with `onAny` as well).
     e. sizes: `Buffer.byteLength(JSON.stringify(payload)) < 2048` for Bob's `friendRoomJoined`, Ann's
        `friendLobbyUpdate` and both `matchFound` payloads.
     f. play the duel to its end (`fourMoves`-style claims, then the winning cell) and await `matchResult` on
        both sockets; then `JSON.stringify(seen)` contains no `data:image` and no `"profile_photo"`, and it
        includes at least one each of `friendRoomJoined`, `friendLobbyUpdate`, `matchFound`, `turnState`,
        `resumeMatch`, `matchResult`.
     g. `matchFound.opponent.photo_version === 3` on both sides and `matchResult.standings` rows carry
        `photo_version: 3`.
   - Test 2, lobby versions: Cat hosts a `name-logo` room of 3, Dan and Eve join; in Eve's
     `friendRoomJoined.members`: Cat `photo_version === 1`, Dan and Eve `0`; payload under 2048 bytes.
   - Test 3, Imposter friend room (3 players: Gus hosts, Hank and Ivy join, `startRoomNow`): the first `turnState` each receives has `remainingMs`
     `> 44000` and `<= 45000`, and `deadlineTs` a number.
   - `multiplayer_server/package.json` `test` script: add `test/wire.integration.test.js` after
     `test/defaults.integration.test.js`.
   Done: `cd multiplayer_server && npm test` exits 0 with the three new tests listed as passing.

5. `[sonnet]` **Client helpers and their test.**
   Files: `src/utils/onlineWire.ts` (new), `scripts/test-online-wire.mjs` (new), `package.json`.
   - `onlineWire.ts`, no imports, a header comment saying it is the one place the relay's wire shapes are
     adapted for the screens and that `MultiplayerContext.tsx` is its only caller:
     ```ts
     export interface WirePlayer { id?: string | null; profile_photo?: string | null; photo_version?: number }

     export function rebaseTurnClock<T>(state: T, now: number = Date.now()): T {
       const ms = (state as { remainingMs?: unknown } | null)?.remainingMs;
       if (typeof ms !== "number" || !Number.isFinite(ms)) return state;
       return { ...state, deadlineTs: now + Math.max(0, ms) };
     }

     export function withPhoto<T extends WirePlayer>(p: T, urlFor: (id: string, version: number) => string | null): T {
       if (!p || p.profile_photo) return p;
       return { ...p, profile_photo: p.id ? urlFor(p.id, p.photo_version ?? 0) : null };
     }
     ```
     Comment on `rebaseTurnClock`: after it, `deadlineTs` in `MpState` is device-clock time (receipt +
     server's remaining time), which is what `TicTacToe.tsx` and `ImposterGame.tsx` subtract `Date.now()` from.
   - `scripts/test-online-wire.mjs`, in the style of `scripts/test-daily-countdown.mjs` (`node:test`, import
     from `../src/utils/onlineWire.ts`), with `const secondsLeft = (s, now) => Math.max(0, Math.ceil((s.deadlineTs - now) / 1000))`
     (the renderers' formula) and `const urlFor = (id, v) => (v > 0 ? \`/users/${id}/photo/?v=${v}\` : null)`:
     1. new relay, clocks equal: `{ deadlineTs: T + 25000, remainingMs: 25000 }` rebased at `T` → 25 s.
     2. device clock 90 s behind and 90 s ahead (`now = T - 90000`, `now = T + 90000`): 25 s at receipt,
        15 s at `now + 10000`, 0 at `now + 26000`.
     3. old relay (no `remainingMs`): the same object is returned (`assert.equal(out, state)`) and
        `deadlineTs` is unchanged.
     4. `remainingMs: null` with `deadlineTs: null` (no clock running) and `state === null`: returned as is.
     5. new relay player `{ id: "K7F3QD", photo_version: 3 }` → `profile_photo === "/users/K7F3QD/photo/?v=3"`;
        `photo_version: 0`, missing `photo_version`, and `id: null` → `profile_photo === null`.
     6. old relay player with `profile_photo: "data:image/jpeg;base64,AAAA"` and no `photo_version`: the same
        object is returned.
   - `package.json`: `"test:online-wire": "node --experimental-strip-types scripts/test-online-wire.mjs"`,
     next to `test:daily-countdown`.
   Done: `npm run test:online-wire` exits 0, six tests passing.

6. `[sonnet]` **Client wiring at the socket boundary.**
   Files: `src/types/types.tsx`, `src/context/MultiplayerContext.tsx`.
   - `types.tsx`, `PlayerInfo`: add `/** 0 or absent = no photo; MultiplayerContext turns it into profile_photo (the photo URL). */ photo_version?: number;`
   - `MultiplayerContext.tsx`:
     - imports: `import { friendPhotoUrl } from "../hooks/useFriends";` and
       `import { rebaseTurnClock, withPhoto } from "../utils/onlineWire";`
     - next to `withLocalGame` (line 419):
       `const photo = <T extends PlayerInfo>(p: T): T => withPhoto(p, friendPhotoUrl);`
     - `withLocalGame`: `({ ...l, game: localGame(l.game) as Game, members: l.members.map(photo) })`
       (covers `friendRoomCreated`, `friendRoomJoined`, `friendLobbyUpdate` and the resume lobby).
     - `matchFound`: `opponents: (d.opponents ?? [d.opponent]).map(photo)`.
     - `turnState`: `dispatch({ t: "TURN_STATE", state: rebaseTurnClock(d?.state ?? null) })`.
     - `matchResult`: `standings: d.standings?.map(photo) ?? null`.
     - `resumeMatch`: in the snapshot object add `opponents: snapshot.opponents.map(photo)` and
       `standings: snapshot.standings?.map(photo) ?? null`.
     - Do not touch `identifyNow` or the `identify` effect (lines 480–506), the reducer, or any component.
   Done: `git diff --stat origin/dev -- "src/Game Renderers" src/components` is empty;
   `grep -c "photo)" src/context/MultiplayerContext.tsx` is at least 5; gate 1's `tsc` and build pass.

7. `[sonnet]` **Constraint doc.**
   File: `docs/constraints/MULTIPLAYER_CONSTRAINTS.md`, Rule MP-2 only (lines 72–97).
   After the paragraph ending "(Acceptance check 4)." add one paragraph: the relay sends `remainingMs` with
   every `turnState` (`wireState` in `turnGames.js`) and `photo_version`, never an image, in every player
   object (`publicUser`); `MultiplayerContext.tsx` adapts both once on receipt through
   `src/utils/onlineWire.ts` (`rebaseTurnClock` moves `deadlineTs` onto the device clock, `withPhoto` fills
   `profile_photo` with `friendPhotoUrl`), so a renderer or component never compares a relay timestamp with
   `Date.now()` and never expects image bytes from the relay. Do not edit MP-1, MP-3, MP-4, MP-7 or the
   Acceptance checks.
   Done: `git diff origin/dev -- docs/constraints/MULTIPLAYER_CONSTRAINTS.md` shows one added hunk inside MP-2.

8. `[sonnet]` **Run what the gates do not, check the merge, report.**
   - `cd multiplayer_server && npm test` → exit 0 (run `npm ci --prefix multiplayer_server` first if needed).
   - `npm run test:online-wire` → exit 0.
   - Merge check against the held sibling, nothing written to the tree or the index:
     `git merge-tree --write-tree --name-only "$(git stash create)" origin/review/online-play-relay-dead-room`
     (`git stash create` only makes a commit object of the tracked edits; the new files cannot conflict).
     The conflicted-file list it prints may contain `docs/team/DECISIONS.md` only (both branches append
     there, so the command exits 1 for that file alone). Any path under `multiplayer_server/`,
     `src/context/MultiplayerContext.tsx` or `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` in that list
     means a step strayed outside its line range: move the edit, do not resolve it here.
   - `build-report.json`: `testsAdded` lists the three test files; `did` gives the result of each command
     above; `assumed` records these follow-ups, not fixed here: (1) the relay still downloads and keeps each
     player's inline `profile_photo` from `/api/me/` in memory (`players`, the identity cache), it only stops
     sending it; (2) an old client on the new relay shows default avatars until reload; (3) the countdown
     can run late by the network delay of one message; (4) `scripts/test-online-wire.mjs` and the relay
     `npm test` run in no gate or workflow.
   Done: both commands exit 0 and `build-report.json` exists with the four fields.

## Self-review

- Coverage: brief Scope "relay remainingMs + photo_version" → steps 2, 3; "Django photo_version" → 1;
  "client counts down from remainingMs" → 5, 6; "every online surface loads the photo by URL" → 6 (one
  boundary feeds all of them); old/new compatibility → 2, 5 (cases 3, 6), 6; each Done-when line → §5 table.
- Ambiguity resolved: "count down from remainingMs" is read as "the deadline the renderers use is receipt
  time plus remainingMs", not "the renderers read a new field" (DECISIONS 2026-12-23). "A room join message"
  is read as `friendRoomJoined`, `friendLobbyUpdate` and `matchFound`.
- Scope: no rule, turn length, bar or animation change; nothing from the sibling branch.
