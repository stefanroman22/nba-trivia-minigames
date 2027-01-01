# Multiplayer Constraints (Socket.IO realtime layer)

**Scope:** the realtime "Play 1v1" / "Play with a friend" stack: the Node/Socket.IO relay
(`multiplayer_server/`), the frontend's socket connection and multiplayer state
(`src/socket.ts`, `src/context/MultiplayerContext.tsx`), and the multiplayer-facing UI
(`src/components/MultiPlayer/*.tsx`). Renderer *content* rules (idle/loading/feedback/end-of-game
shell) are `docs/GAME_DESIGN_CONSTRAINTS.md` territory; the Django round endpoints the relay
fetches from are `docs/constraints/BACKEND_CONSTRAINTS.md` territory. This doc states the
boundary between "single-player" and "multiplayer-ready" and how the realtime layer is built.

**Deployment status:** the relay is **not deployed in production** (`docs/DEPLOYMENT.md`: the old
Railway host is gone). Code in this stack is exercised locally and by the two offline sims only.
Do not treat a green production smoke test as evidence about multiplayer.

**Reference implementations** (read before touching multiplayer code):

| Concern | Reference |
|---|---|
| Relay: rooms, matchmaking, lobbies, proposals, reconnection | `multiplayer_server/src/index.js` |
| Relay: turn-game state machines (tictactoe, imposter) | `multiplayer_server/src/turnGames.js` |
| Relay: pre-generated question dealing (Supabase Storage) | `multiplayer_server/src/questions.js` |
| Relay: game id to Django round URL | `multiplayer_server/src/gameEndpoints.js` |
| Relay: shared answer normaliser (mirrors `src/utils/answerMatch.ts`) | `multiplayer_server/src/answerMatch.js` |
| Offline sims (no network) | `multiplayer_server/scripts/sim_turngames.js`, `multiplayer_server/scripts/sim_round_fanout.js` |
| Client: socket connection | `src/socket.ts` |
| Client: all event wiring + the `phase` state machine | `src/context/MultiplayerContext.tsx` |
| Client: panel, lobby, match stage, results | `src/components/MultiPlayer/MultiplayerPanel.tsx`, `FriendPlay.tsx`, `OnlineMatch.tsx`, `PlayerCard.tsx`, `CodeInput.tsx` |
| Client: how a renderer plugs into online play | `src/Game Renderers/RenderGame.tsx` |
| Client: where the panel / online stage mounts | `src/components/GameArea.tsx` (a match started from the home page's playable game goes on on that game's page) |
| Docs (may drift; code is the arbiter) | `docs/ARCHITECTURE.md` section 3, `docs/DEPLOYMENT.md` |

Everything below is measured from the working tree. Where the code is inconsistent the DOMINANT
pattern is documented and the exception is called out. Known doc drift: `docs/ARCHITECTURE.md`
section 3 still says the relay fetches every round from Django, that friend rooms hold "exactly 2
players", and that production is `nba-multiplayer-production.up.railway.app`. The code says: four
round games plus both turn games are dealt from the questions store (MP-10), Imposter seats 3-4
(MP-9), and nothing is deployed.

Each rule's ❌ is labelled **real** (exists in the repo today, cited) or **hypothetical**.

---

## Rule MP-1: Players are keyed by a stable, server-verified `uid`, never `socket.id`

`multiplayer_server/src/index.js` keys the `players` Map (`uid -> { socketId, user, roomCode }`)
and every room's `members` array by `uid` = the public id that Django's `GET /api/me/` returns for
the socket's access token (`identity.js` `verifyToken`, cached 60 s per token; AUTH-8), because
socket ids change on every reconnect. The client re-announces with
`socket.emit("identify", { token, code? })` on every `connect` and before `findMatch`/
`createFriendRoom`/`joinFriendRoom` (`MultiplayerContext.tsx` `identifyNow`, which refreshes an
expired token first); those three handlers `await socket.identifying` and re-check the token.
`code` is the room the client's screen shows (`lobby` to `results`), a hint and never authority: the
relay resumes from its own seat record and otherwise answers through `roomGone`. The
client sends no `user` object (the relay never read it, and a profile photo stored as a data URL
pushed the packet past the relay's 16 KB `maxHttpBufferSize`, which silently drops the socket: keep
every client event small). A visitor without an account sends `{ guest: { key, name }, code? }` instead and is keyed as
`guest-…` (AUTH-8); sending it again renames them, except while they search or while a game or a series is on. An identify with neither is refused (`identifyError`),
and a banned token is refused and disconnected. `identity.js` is the only `Authorization` user in
`multiplayer_server/src/` (Acceptance check 8). Scores and `game` objects are still client-claimed
(MP-2).

```js
❌ hypothetical: a handler keyed by socket.id (breaks on reconnect)
const scores = new Map(); // socket.id -> score
socket.on("submitScore", ({ score }) => scores.set(socket.id, score));

✅ multiplayer_server/src/index.js: every handler resolves uid first, then checks membership
socket.on("submitScore", ({ code, score, elapsedMs } = {}) => {
  const room = rooms.get(code);
  const uid = uidOf(socket);
  if (!room || !uid || !room.members.includes(uid)) return;
  ...
```

## Rule MP-2: State ownership: the relay owns rooms, deals, turn state and ranking; the client owns only its own score and its renderer's in-round state

Relay-authoritative: room membership/phase, the dealt round (`dealRound()` deals once and emits
the same `gameData` to every member), all turn-game state (`turnGames.js` validates each
`turnAction`, mutates `room.turn.state`, re-broadcasts via `broadcastTurnState`), standings
(`rankRoom`, MP-8), proposals, lobby snapshots. Client-authoritative (and trusted unverified):
each member's final `score`/`elapsedMs` for round games (`submitScore`), and the `game` object
sent with `findMatch`/`createFriendRoom`/`changeFriendGame`/`proposeSwitch`. The client mirrors
server state in `MpState` and never derives a room fact locally. The relay emits
`turnReject` (`{ message }`) for illegal turn moves (`turnHelpers.reject` in `index.js`); the
client's `turnReject` handler in `MultiplayerContext.tsx` dispatches a transient `warn` `NOTICE`,
shown by `Notifications.tsx` (MP-18).

The relay sends `remainingMs` with every `turnState` (`wireState` in `turnGames.js`) and
`photo_version`, never an image, in every player object (`publicUser`). `MultiplayerContext.tsx`
adapts both once on receipt through `src/utils/onlineWire.ts`: `rebaseTurnClock` moves `deadlineTs`
onto the device clock and `withPhoto` fills `profile_photo` with `friendPhotoUrl`. So a renderer or
component never compares a relay timestamp with `Date.now()` and never expects image bytes from the
relay.

```tsx
❌ hypothetical: a renderer mutating turn state locally as if final
setBoard((b) => applyMove(b, move)); // no server round-trip, diverges from the other player

✅ multiplayer_server/src/turnGames.js: validate, apply, rebroadcast
function handleTTT(room, uid, action, helpers) {
  if (uid !== s.turnUid) return helpers.reject(uid, "It isn't your turn.");
  ...
  s.board[cell] = { ownerUid: uid, playerName: displayName };
  ...
  broadcastTurnState(room, helpers);
```

## Rule MP-3: Two engines gated by `TURN_GAMES`: everyone-plays-then-submits is the default

`TURN_GAMES = new Set(["tictactoe", "imposter"])` (`index.js`) makes `dealRound()` call
`turnGames.init()` (server-driven state machine, `turnState` broadcasts) instead of fetching one
shared round. A new turn game must be added to `TURN_GAMES` **and** to every public dispatch in
`turnGames.js` (`roomConfigFor`, `init`, `handleAction`, `onDisconnect`, `resumeFor`, per its
header comment) **and** get a renderer that takes `turn`/`onTurnAction` from `RenderGame.tsx`.
Adding it to only one side makes `dealRound` fall through to `fetchRound`.

Tic-Tac-Toe online scores are win 300, loss 45, played-out draw (full or stuck board) 180, and
idle draw (`TTT_IDLE_TURNS_DRAW` timeouts in a row) 0 (owner, 2026-12-22). `state.starterUid` plays X.

The duel is played in the open (relay feature `duelMoves`; the page sends `select` only then). `turnAction
{ type: "select", cell: 0-8 | null, steal }` answers the sender nothing, ever, and changes no turn, clock or idle count; the
other player gets `turnPick { code, cell | null }`. A wrong name sends the other player `turnMiss { code, cell }`, never the name
(the sender has its `turnReject`). A `turnState` clears the pick. The stand-in does the same: square, answer, or a miss and a pass.
A square picked to steal shows on both boards: a full orange ring on mine, a dashed white one on the owner's (owner, 2026-12-31).
On the opponent's turn the squares, the field, submit and Steal are `disabled`, not only refused; typed text goes with the turn.

Imposter's `finalizeImposter` is idempotent per round (`room.turn.finalized`), so a new caller cannot settle twice.

```js
❌ hypothetical: "wordduel" logic added to turnGames.js init() but not to TURN_GAMES
// dealRound() then calls fetchRound("wordduel") and throws "No endpoint configured..."

✅ the existing pair, kept in sync (index.js + turnGames.js)
const TURN_GAMES = new Set(["tictactoe", "imposter"]);
if (room.gameId === "tictactoe") return initTTT(room, helpers);
if (room.gameId === "imposter") return initImposter(room, helpers);
```

## Rule MP-4: Event names are camelCase; client emits are action verbs, server emits pair a success event with a feature-scoped error event

Client to server: `identify` (`{ token, code? }` or `{ guest: { key, name, points? }, code? }`; answers `identified { id, username, nameError? }`, refusal is `identifyError { code, message }`), `findMatch`, `cancelFind`, `createFriendRoom`, `joinFriendRoom`,
`changeFriendGame`, `startRoomNow`, `setRoomSize`, `stopMatch`, `restartRoom`, `turnAction`,
`submitScore`, `reportProgress`, `proposeAgain`, `proposeSwitch`, `respondProposal`,
`cancelProposal`, `leaveMatch`. Server to client pairs are
feature-scoped, not a mechanical `<stem>Error`: `matchFound`/`matchError`, `roundData`/
`roundDataError`, `friendRoomCreated`+`friendRoomJoined`/`friendError`+`friendJoinError`,
`turnState`/`turnReject` (plus `turnPick`, `turnMiss`, MP-3); friend rooms also announce `matchStopped`, `memberLeft` and `memberJoined` (someone took a seat between two games); multi-step flows share a stem (`proposalPending|Received|Progress|
Declined|Cancelled|Timeout`). Payload conventions (dominant): every room-scoped emit is
`{ code, ... }` with `code` a **number** (client sends `codeRef.current`; server `rooms` Map is
keyed by integer); any `Game` sent over the wire goes through `serializeGame()` in
`MultiplayerContext.tsx` (functions like `fetchData` are not serializable). Exception: server
handlers are inconsistent about coercing `code` (`changeFriendGame`/`startRoomNow`/`turnAction`
use `Number(code)`; `submitScore`/`reportProgress`/proposals/`leaveMatch` use `rooms.get(code)`
raw), so always send a number. Every client emit has a server handler; a new emit must add one (Acceptance check 5).

```ts
❌ hypothetical: an emit with no relay handler (the old `leaveMultiplayer` / `setUserInfo` were removed)
socket.emit("leaveMultiplayer");            // relay handles "leaveMatch"
socket.emit("setUserInfo", null);           // no such handler in index.js

✅ src/context/MultiplayerContext.tsx: real event, numeric code, serialized game
socket.emit("leaveMatch", { code: codeRef.current });
socket.emit("proposeSwitch", { code: codeRef.current, game: serializeGame(game) });
```

## Rule MP-5: `MpState.phase` is the single client-side source of truth and only the reducer sets it

`MultiplayerContext.tsx`'s `Phase` union (`idle | searching | lobby | intro | playing | waiting |
results | ended`) drives every screen (`GameArea.tsx`'s `online`/`inLobby`, `OnlineMatch.tsx`'s
stage switch, `FriendPlay.tsx`'s `inMatch`/`lobby`, `MultiplayerPanel.tsx`). It changes only in
`reducer()`, dispatched from socket handlers and the provider's own callbacks. Components may keep
UI-only state (`FriendPlay`'s `mode`, `MultiplayerPanel`'s `friendMode`; game switching is the `gamePicker` modal,
not a `picking` state) but no parallel "am I in a match".

```tsx
❌ hypothetical: a component tracking its own room flag
const [inRoom, setInRoom] = useState(false);
socket.on("friendRoomCreated", () => setInRoom(true));

✅ src/components/GameArea.tsx: derive from the one state machine
const inLobby = mp.phase === "lobby";
const online = mp.phase !== "idle" && !inLobby;
```

## Rule MP-6: `room.members[0]` is the host; host-gated actions check that index live

There is no `hostUid` field on a room. `lobbySnapshot()` derives `hostUid: room.members[0]`,
`snapshotFor()` derives `role`, and `changeFriendGame`/`startRoomNow` guard inline with
`room.members[0] !== uid`. `FriendPlay.tsx` compares `lobby.hostUid` to the user's public id
(username fallback) instead of a stored flag. A leaving guest is removed; a leaving host closes
the room; either way the host never changes mid-room. Every control that leaves a room asks first
through `useRoomGuard().confirmLeave` (`src/utils/roomLeave.ts`): the nav logo, Games link,
Close game, Leave series, Leave room and Close room on the match screens, page links (`goPage`: Profile, Admin, the profile menu), the other games in the rail and Play with a friend alike. The
question says what ends (match, series, room). A search, "Match ended" and the result of a single 1v1 end nothing, so they
just leave. **Nothing moves before the answer** (Stefan, 2026-12-30): the player stays on the screen, sees the question, and only
after Leave has it faded out does the page change. `navHistory.guardPage` (set in `MultiplayerContext`) covers what doesn't go through
`useRoomGuard`: Back, every `navigate()` link and a plain `<a>`. The question that comes after the move is only the fallback for what
a browser doesn't let us stop (a jump several pages back). Logging in or out and an invite link opened while seated elsewhere ask too. A solo game never asks (Stefan,
2026-12-29): starting a search or a room, or going anywhere else, saves its points (`GameArea.settleRun`).

A guest leaving (or dropping past the grace) is removed by `removeMember()`; the host never
changes. A leaving host closes the room. Friend rooms are host-driven: `startRoomNow`,
`setRoomSize`, `changeFriendGame`, `stopMatch`, `restartRoom` all guard `room.members[0] !== uid`;
the propose/accept handshake is 1v1-only (`propose` returns for `room.type === "friend"`).
`restartRoom` works in every phase but the lobby: after a round, or mid-round (intro/playing/waiting),
where it drops the live round with no scoring (`dealRound`'s new `dealGen`, cleared turn timer and reset
scores; `SWITCH_STALE_MS` ignores a score for the dropped round still in flight) and sends guests
`matchRestart { game, message: "The host switched to <game>." }`. It keeps the `RESTART_MIN_MS` throttle,
the cast check (`min`/`max` vs seated, `friendError`) and the capacity re-clamp. Friend rooms never add
points to profiles: `creditRoom` returns for `room.type === "friend"` (no `/trivia/multiplayer-result/`
POST, no `pointsAwarded`); only random 1v1 rooms are credited.

```js
❌ hypothetical: a separately stored host that can drift from members[]
room.hostUid = uid; // set at creation, never reconciled

✅ multiplayer_server/src/index.js
if (!uid || room.members[0] !== uid || !game?.id) return;
```

## Rule MP-7: Reconnection is a uid-keyed grace timer; resume replays the live-state helpers

`disconnect` (only when the dropping socket is still the player's active socket) starts
`room.graceTimers[uid]`: `GRACE_MS` (30 s) in a live match, `LOBBY_GRACE_MS` (5 min) in a lobby (a
phone host who switches apps to share the code is offline until they come back; 10 s closed the room).
On the next `identify` with the same uid the relay clears the timer, rejoins the Socket.IO room,
emits `resumeMatch` built by `snapshotFor(room, uid)` (which reuses `rankRoom` and derives
per-player `playing` vs `waiting`), re-pushes `turnState` via `turnGames.resumeFor` for turn games,
and tells the others (`opponentReconnected` / `friendLobbyUpdate`). An identify from a new socket
whose caller the relay does not seat is answered by `roomGone(uid, code)` (`roomLeft` "This room is
no longer running." after a restart, the away message from seat history, nothing for a room the
player left, a junk code or no code); the same socket identifying again ignores the code. Turn games
auto-pass a dropped player's step (`turnGames.onDisconnect`). Client side, `RESUME` in the reducer
rebuilds `MpState` from the snapshot. Limits as implemented: resume restores the room's round and scores, not the
renderer's in-round progress (the renderer remounts on the same `gameData`; turn games have no
`gameData`, so they enter intro-to-play and resume from `turnState`, which `TURN_STATE`/
`INTRO_ELAPSED` and `OnlineMatch.tsx` treat as the round-ready signal); the client re-emits
`identify` only if a user is in Redux; `FriendPlay`/`OnlineMatch` show reconnecting state from
`oppStatus`. The sim proves resume re-serves the same round (Acceptance check 2).

```js
❌ hypothetical: grace keyed by socket.id (only survives a resume by luck)
room.graceTimers[socket.id] = setTimeout(() => destroyRoom(room, "timeout"), GRACE_MS);

✅ multiplayer_server/src/index.js disconnect handler
room.graceTimers[uid] = setTimeout(() => {
  ...
  destroyRoom(room, `${uid} grace timeout`);
  players.delete(uid);
}, GRACE_MS);
```

## Rule MP-8: All ranking and tie-break logic lives in `rankRoom()`

Score DESC, then elapsed time ASC (null counts as slowest); a tie needs equal score **and** time, except
that time never ranks a score of 0 (every 0 ties: a 0-0 used to go to whoever gave up first).
`submitScore` counts a positive score as 0 when it arrives sooner after `roundData` than the game's
fastest honest finish (`MIN_FINISH_MS` in `index.js`, one table, each entry explained there).
`settleMatch()` (live `matchResult`, including the `standings` array) and `snapshotFor()` (resume
`standings`) both call `rankRoom(room)`, per its own comment. Client results views consume
`standings`/`outcome`. Turn games feed `room.scores` and call `helpers.settleMatch(room)` so they
share the path. Exception: the reducer's `RESUME` recomputes `outcome` from `yourScore` vs
`opponentScore` (first opponent only), which is correct for 1v1 but not for 3+ rooms; prefer
`standings` there.

```js
❌ hypothetical: a results view re-sorting scores itself (ignores the time tiebreak)
Object.entries(room.scores).sort((a, b) => b[1] - a[1])[0];

✅ multiplayer_server/src/index.js
.sort((a, b) => b.score - a.score || timeKey(a.uid) - timeKey(b.uid))
```

## Rule MP-9: Friend-room player bounds come from `turnGames.roomConfigFor(gameId)`

Friend-room player bounds come from `turnGames.roomConfigFor(gameId) -> { min, max }`: default
`{2, 4}`, `tictactoe {2, 2}`, `imposter {3, 4}`, `MAX_ROOM_SIZE = 4`. The host picks `capacity`
within them (`createFriendRoom { size }`, `setRoomSize`); `clampRoomSize(gameId, size, seated)`
never goes below seated players. Nothing auto-starts: `startRoomNow` needs `members.length >= min`
and everyone online. `changeFriendGame`/`restartRoom` refuse a game whose `max` is below the seated
count.

```js
✅ multiplayer_server/src/turnGames.js: add a row, let makeRoom()/changeFriendGame read it
const ROOM_CONFIGS = { tictactoe: { min: 2, max: 2 }, imposter: { min: 3, max: 4 } };
```

## Rule MP-10: Every online game id resolves through exactly one of three deal paths, and a miss throws

`fetchRound(gameId)` in `index.js`: (1) `TURN_GAMES` never reach it (`turnGames.init`); (2)
`QUESTION_GAMES = new Set(["career-path", "who-are-ya", "contexto", "superdraft"])` returns
`[await questions.deal(gameId)]` (`multiplayer_server/src/questions.js`, no Django call: from
the manifest-v3 data host via `gameData.fetchQuestion` when its manifest publishes the game,
else the Supabase-Storage questions store, logged once); (3) everything else looks up
`gameEndpoints[gameId]` in `multiplayer_server/src/gameEndpoints.js` and throws
`No endpoint configured for game id: ...` if absent. Within (3), the five pool games
(`gameData.ROUND_GAMES`: series-winner, name-logo, guess-mvps, starting-five, fan-favorites) are
first dealt from the published manifest-v3 files (`multiplayer_server/src/gameData.js`,
`DATA_PUBLIC_BASE`); their `gameEndpoints.js` entries stay as the fallback. A game must appear in exactly one path, with
an id identical to `src/utils/GameUtils.tsx`'s `Game.id`. A game that moves to the questions store
(as career-path/who-are-ya/contexto/superdraft did) must be **removed** from `gameEndpoints.js`
and added to `QUESTION_GAMES`, with a matching entry in `src/utils/questions.ts`'s `PICKERS` if it
needs a non-random pick (server `PICKERS` in `questions.js` mirrors it). See `BACKEND_CONSTRAINTS.md`
BE-2 for the Django-side slug registration.

```js
❌ hypothetical: a new questions-store game added to GameUtils.tsx only
// { id: "new-game", fetchData: () => fetchQuestion("new-game") } but not in QUESTION_GAMES
// -> fetchRound looks in gameEndpoints -> "No endpoint configured for game id: new-game"

✅ multiplayer_server/src/index.js
if (QUESTION_GAMES.has(gameId)) return [await questions.deal(gameId)];
const endpoint = gameEndpoints[gameId];
if (!endpoint) throw new Error(`No endpoint configured for game id: ${gameId}`);
```

## Rule MP-11: Three network boundaries plus the questions store, each with its own env var; never hardcode a non-localhost URL

| Boundary | Var | Default | Read in |
|---|---|---|---|
| Browser to relay | `VITE_SOCKET_URL` | `http://localhost:4000` | `src/socket.ts` (`process.env`, inlined by `next.config.ts` `env`) |
| Relay listen port | `PORT` | `4000` (binds `0.0.0.0`) | `multiplayer_server/src/index.js` |
| Relay to Django | `API_BASE_URL` | `http://localhost:8000` | `multiplayer_server/src/gameEndpoints.js` (only; `turnGames.js` no longer fetches Django) |
| Relay to questions store (hidden games + fallback for the published question games) | `QUESTIONS_PUBLIC_BASE` | `""` | `multiplayer_server/src/questions.js` |
| Relay to game-data host (manifest v3: five pool games + published question games; unset = Django endpoints / questions store) | `DATA_PUBLIC_BASE` | `""` | `multiplayer_server/src/gameData.js` (also via `questions.js`) |
| Browser to game-data host (same host; unset or failing = bundled `/data` / questions store) | `VITE_DATA_BASE` | `""` | `src/utils/gameData.ts` via `src/utils/pool.ts` and `src/utils/questions.ts`, inlined via `next.config.ts` |
| Browser to questions store (fallback) | `VITE_QUESTIONS_BASE` | `""` | `src/utils/questions.ts`, inlined via `next.config.ts` |
| Relay CORS allowlist | `CORS_ORIGINS` | `http://localhost:5173,https://nba-trivia-minigames.online` | `index.js` (Next dev runs on 3000, so set it for local dev) |

`VITE_*` names are kept on purpose post-Next-migration; a new browser var must be added to
`next.config.ts` `env` or it is `undefined`. `scripts/dev-env.mjs` writes `VITE_SOCKET_URL` for
local dev (no remote socket exists). `multiplayer_server/.env.example` documents `API_BASE_URL`,
`CORS_ORIGINS`, `PORT`, `REDIS_URL`, `QUESTIONS_PUBLIC_BASE`; the relay needs the last one to
deal any question game, so set it wherever the relay runs.

```ts
❌ hypothetical: production socket URL as a second literal in source
const SOCKET_URL = process.env.VITE_SOCKET_URL || "https://nba-multiplayer-production.up.railway.app";

✅ src/socket.ts: localhost dev fallback only
const SOCKET_URL = process.env.VITE_SOCKET_URL || "http://localhost:4000";
```

## Rule MP-12: SP-first, MP-ready: every game works single-player with no socket server, and only four renderers take multiplayer props

**Gameplay:** single-player (`GameArea.tsx`) loads data with `game.fetchData()` (static pools or
`fetchQuestion` from the questions store) and calls `renderGame()`; online (`OnlineMatch.tsx`)
calls the same `renderGame()` with `mp.gameData`, `turn`, `onTurnAction`, `multiplayer: true`, and
`onGameEnd` wired to `submitScore(score, Date.now() - startRef.current)`. No renderer's
`gameData`/`onGameEnd` path may depend on `socket` or the relay. `RenderGame.tsx` (18 `case`
branches, 17 games plus `"coming-soon"`) forwards `multiplayer` to exactly four: `ConnectionsGame`
(hides Shuffle), `TicTacToe` and `ImposterGame` (server-authoritative turns, MP-2/MP-3), and
`SuperDraft` (hides the re-roll, picks the objective, MP-14). Five renderers (`BingoGame`,
`CareerPath`, `NbaGrid`, `PackFive`, `WhoAreYa`) declare a `multiplayer?: boolean` that
`RenderGame.tsx` never passes: dead scaffolding, not a template. `Contexto` needs none (same
question both modes).

**Transport caveat:** `MultiplayerProvider` is mounted for every route in `src/app/providers.tsx`;
`src/socket.ts` calls `io(...)` at module load (autoConnect default) but only in the browser
(`typeof window === "undefined"` yields `null`, so touch `socket` only in effects/handlers); the
identify effect emits on every `connect` for any logged-in user. So a signed-in solo player still opens a
socket (a guest's opens only on an online press, or to resume a room); "works single-player" means the game keeps working with the relay down. Multiplayer entry
points fail soft: `guardOnline()` refuses without a user or `socket.connected` and raises a
notice, never a throw.

```tsx
❌ real: src/Game Renderers/BingoGame.tsx (also CareerPath, NbaGrid, PackFive, WhoAreYa)
multiplayer?: boolean; // declared, never passed by RenderGame.tsx

✅ src/Game Renderers/RenderGame.tsx: an SP/MP-agnostic game takes no MP props
case "bingo":
  return <BingoGame gameInfo={gameData as BingoCard[]} onGameEnd={onGameEnd} />;
```

## Rule MP-13: Renderers never import the socket; the one renderer reading `useMultiplayer()` uses it for roster display only

No file under `src/Game Renderers/` imports `../socket`. `ImposterGame.tsx` alone imports
`useMultiplayer`/`playerKey`, reading `mp.opponents` to map uids in `turn` state to name/avatar
(`seatByUid`); every game-state decision comes from the `turn` prop. Socket plumbing lives in
`MultiplayerContext.tsx` only: it is the sole file under `src/` that imports `../socket`
(`OnlineMatch.tsx`/`FriendPlay.tsx` go through `useMultiplayer()`); do not add another importer.

```tsx
❌ hypothetical: a renderer emitting directly
import socket from "../socket";
socket.emit("turnAction", { code, action: { type: "clue", text } });

✅ src/Game Renderers/ImposterGame.tsx: actions go through the prop OnlineMatch wired to the context
onTurnAction?.({ type: "clue", text });
```

## Rule MP-14: A room deals one question; anything a renderer derives beyond the payload must be a pure function of it

`questions.deal(gameId)` picks one question (weighted for career-path, `pickContextoOnline` for
contexto, first item for imposter, random otherwise) and `dealRound` emits that same object to every member;
resume re-serves `room.gameData`. `multiplayer_server/scripts/sim_round_fanout.js` proves it for
superdraft and contexto (one deal per room, identical payloads, identical after resume, zero
Django fetches) and that a round-game -> turn-game switch resumes with `gameData: null` and a
re-pushed `turnState` (`dealRound` clears the previous round's payload). Renderers must therefore
not roll per-client dice in a room. SuperDraft's online
objective is `OBJECTIVES[hashStr(question.qid) % OBJECTIVES.length]` (`objectiveForQid`), using the
same FNV-1a as `multiplayer_server/src/gameData.js`'s `hashStr` (used by `questions.js`) and
`src/utils/gameData.ts` (re-exported by `src/utils/questions.ts`); solo
uses `dailyObjective()`. Contexto online is never a daily: `gameData.pickContextoOnline` deals a day
at least three days old at random (else one more than 30 days out), never today's (UTC or Paris), a
recent one, a coming one, or the FNV fallback of an unscheduled day around today. Dealing today's
daily let anyone who had solved it win every 1v1 on the first guess. `pickDaily` stays the site's twin.

```tsx
❌ hypothetical: each client rolling its own objective in a room
const objective = OBJECTIVES[Math.floor(Math.random() * OBJECTIVES.length)];

✅ src/Game Renderers/SuperDraft.tsx
() => (multiplayer && question ? objectiveForQid(question.qid) : dailyObjective()),
```

## Rule MP-15: Game pickers list `visibleGames`, never raw `games`

`src/utils/GameUtils.tsx` flags games `hidden: true` (currently heatmap, connections, nba-grid,
bingo, pack-five, superdraft, imposter) and exports `visibleGames = games.filter((g) => !g.hidden)`.
Game switching goes through one picker: the `gamePicker` modal
(`src/components/modals/GamePickerModal.tsx`), opened via
`useModal().open("gamePicker", { currentId, seated, onPick })` by the lobby's "Change game"
(`FriendPlay.tsx`), the results "Change game" and the friend-room host's in-match "Change game" next to
"Stop match" (`OnlineMatch.tsx`). It lists `visibleGames`
minus `NOT_ONLINE` (`src/utils/roomSizes.ts`: `"coming-soon"`, `"who-would-win"`), and disables
the current game and any game whose cast (`roomBounds(id).max`) is below the seated count. The
`GameArea.tsx` rail/strip also import `visibleGames`. `games` stays correct for route resolution
(`MiniGame.tsx` finds the game by `urlPath` so deep links to hidden games still resolve). The relay
refuses hidden ids too (`HIDDEN_GAMES` in `index.js`, checked in `cleanGame`: "That game can't be played
online."), so hiding or showing a game edits both lists; `ALLOW_HIDDEN_GAMES` lets a dev/test relay deal one.

```tsx
❌ hypothetical: a new picker importing the full list
import { games } from "../../utils/GameUtils";

✅ src/components/modals/GamePickerModal.tsx
import { visibleGames } from "../../utils/GameUtils";
const games = visibleGames.filter((g) => !NOT_ONLINE.has(g.id));
```

## Rule MP-16: A round's answers reach the client only as the renderer's own end snapshot, and show only after you finished

Every renderer hands back a read-only answer snapshot with its final score:
`onGameEnd(score, { review })`, typed by the `AnswerReview` union in `src/types/review.ts` (plain
data: names, labels, ids, flags; one case per online game). `OnlineMatch` passes it to
`submitScore(score, elapsedMs, review)`; the `SUBMITTED` reducer stores it as `mp.review` in the same
step that moves the player from playing to waiting, and `MATCH_RESTART` / `MATCH_FOUND` /
`FRIEND_LOBBY` / `RESET` clear it, so the store only ever holds the latest round's review, and only
from your own submit on. Turn games are the one exception to "playing to waiting": the relay settles
them without waiting for a submit (Tic-Tac-Toe after `TTT_END_HOLD_MS`, the same time the renderer
holds its final board: 2.5 s for a win, 1.8 s for a draw; Imposter at once), so `matchResult` can unmount TicTacToe / ImposterGame before
their delayed end call fires. `MATCH_RESULT` then builds the review from the final `mp.turnState` with the
same pure builders the renderers use (`src/utils/turnReview.ts`: `tttReview`, `imposterReview`). "See answers" (`.om-review`) renders only when `mp.review` is set, on the
waiting, results and ended screens, and opens the `answerReview` modal, which reads `mp.review` live;
`ModalHost` closes it the moment the store drops the review (a restart or switch). The review stays
client-side: never emit it to the relay, never build it before the round ends, and never add a
"See answers" to the playing stage. A live opponent may still be playing the same questions; a
review shown mid-round would leak them. Single-player ignores `review`. A new online game adds an
`AnswerReview` case, builds it at its one `onGameEnd` call, and adds a view in
`src/components/review/` (`RoundReviews` for round lists, `BoardReviews` to redraw its own board).

```tsx
❌ hypothetical: answers derived from the dealt round while the player is still in it
{mp.phase === "playing" && <button onClick={() => open("answerReview")}>See answers</button>}

✅ src/components/MultiPlayer/OnlineMatch.tsx: the snapshot arrives with the score, the button follows it
onGameEnd: (score, opts) => submitScore(score, Date.now() - startRef.current, opts?.review),
const reviewPill = mp.review ? <button className="om-pill om-review" onClick={() => open("answerReview")}>See answers</button> : null;
```

## Rule MP-17: A new online stage is brought into view, and so is the room card; the player's own input always wins

Below 1200px the Multiplayer card sits under the game, so opening a room scrolls the page down to it and
the match then starts in the stage above. Each moment has one owner, so the page moves once, in one direction:
the round's own board belongs to the shared game parts (`src/utils/bringIntoView.ts`, called by `GameFrame`,
`SubmitGuessPopup` and `AutocompleteInput`), exactly as in a solo game (GAME_DESIGN_CONSTRAINTS Rule 4.9). Everything
else in online play belongs to `src/components/MultiPlayer/useInView.ts`.

- **Stage** (`useStageInView`, called once by `OnlineMatch.tsx`): each new screen (`phase` + game id:
  searching, intro, waiting, results, ended, and the first mount after a reload or reconnect)
  rests where every game's card rests (Rule 4.9, `restingY`): the page at its very top when the card fits from there, else the
  card's top 8px under the header. A match whose rounds all fit never moves the page. Not `playing`:
  `GameFrame` applies the same rule once the board is in. The timer, the opponents and the way out count as part of the card.
- **Card** (`useCardInView`, called once by `MultiplayerPanel.tsx`; from 1200px up, where it is sticky beside the
  stage, it acts only when the card's top is hidden under the nav, and shows it from its top): when the code entry opens, the whole card is shown with up to 10px of room; a
  card that doesn't fit gets its top under the nav.
- **One at a time:** a new steer ends the one that is running, so two never pull against each other.
- **Measured from layout** (the `offsetTop` chain, plus what an `AutoHeight` box still has to glide), never
  from a rect of a box that is mid-animation, and checked again for about a second while the screen settles.
- **The player wins:** the first wheel, touch, press or key ends it at once, a running glide included. A
  text field that has focus stays visible. Reduced motion scrolls instantly (`behavior: "instant"`): every
  scroll names its behavior, since `"auto"` would follow the page's `scroll-behavior`, which stays unset (UI-25).
- **The open room has to fit** under the nav: two columns from 640px to 1199px (at most about 310px high
  with four players), low seats (38px) and tighter gaps on short phones (`max-width: 639px` and
  `max-height: 620px`). Something new in the lobby must keep four players within 504px at 320x568 and
  326px at 844x390. "Hide" sits in the card's head row, so it takes no row of its own.

```tsx
❌ real, before: MultiplayerPanel measured the card while it still had the menu's height
cardRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" }); // Start game ends up below the screen

✅ src/components/MultiPlayer/OnlineMatch.tsx
useStageInView(omRef, inMatch ? `${mp.phase}:${mp.game?.id ?? ""}` : null, mp.phase === "playing"); // simplified
```

## Rule MP-18: Every passing message slides in from the top of the screen, over the page

`Notifications.tsx` (mounted once in `providers.tsx`) shows every `mp.notice`, blocked-press hints, "+N pts" and the result of an
action that belongs to no field (`utils/notify.ts`), on every page and in every phase (Stefan, 2026-12-30: "not inside the game UI, as an
overlay at top everywhere in any case"). It never moves or scrolls the page and takes taps only on its own card. One at a time: the next
one swaps its text in the same card. Errors are `role="alert"` and stay until their X; the rest are `role="status"` and clear
themselves (3.2 s; "+N pts" 1.7 s). A friend's challenge has the same place and look, with a message under it. It lies over the header and
open windows, under SweetAlert's questions. Inline stay: errors at an input, "couldn't load" states, a game's own answer feedback.

The Multiplayer card follows the match in one `SwapText` each. Friend room: "Private match in progress.",
then "Match finished. The room is still open." (results) or "Match ended.". Its Play 1v1 button: "In a match",
"Match finished", "Match ended", always blocked (Play with a friend beside it is not: it asks to leave first); a press says `GAME_IN_PROGRESS`, or `LEAVE_MATCH_FIRST` once
the match is over (`src/constants/messages.ts`).

```tsx
❌ a message inside the match card or the setup
<p className="om-notice">{mp.notice.text}</p>

✅ from anywhere outside the online state
notify("error", "Could not send the request.");
```

## Rule MP-19: Equal actions look equal (`.om-pill`), and every online control has a 44px tap area on touch

- The after-play screens end in one `.om-pills` row of identical pills, no icon on any: on the results
  they stand under Play again (MP-22): Change game, Play series, See answers, Back to lobby (friend host), then the way out (Close room / Leave room / Close game).
  Waiting for others: See answers over the way out (the host: Change game, Stop match). Never all on one row (owner, 2026-12-30). `om-review`, `om-link` and `om-exit` stay as names of the
  action, without a look of their own on a pill. "Match ended": Find new match, under it See answers and Close game.
- Every `.om-btn` inside `.om`, the challenge notice and the leave question is a pill as wide as its words, 38px tall.
- Player names (up to 20 letters, no spaces) go through `PlayerName` and wrap where their words meet, never an ellipsis;
  the cards of a `.om-matchup` share its grid rows, so they stay equally tall with their parts level.
- While a round is on (intro, playing) the way out is the quiet underlined `.om-exit` link, never a pill.
- `@media (pointer: coarse)`: every control in the Multiplayer card and the match screens reaches 44x44 without
  looking different, through an `::after` (or `.om-exit`'s own box). Areas never overlap: a new control or a
  smaller gap needs its neighbours' reach checked with `elementFromPoint` (stepper 8px and small buttons 3px
  beyond their box, pills 6px above and below).

```css
❌ hypothetical: a one-off look for one of the three
.om-link { color: var(--brand); }

✅ src/styles/Multiplayer.css
.om-pill { height: 32px; border: 1px solid var(--line2); border-radius: 999px; … }
@media (pointer: coarse) { .om-pill::after { inset: -7px -1px; } }
```

---

## Rule MP-20: The bot is an ordinary member without a socket, and a series lives on the relay

- Guest9917 (`standin.js`) acts through the same functions as a player's events. No special case in the client: the page never
  learns that an opponent is the bot, and nothing about it goes to Django. Its numbers live in `SETTINGS` only.
- Its score and time are drawn before the round, never from how the person is doing in it.
- Series totals, winner and next game come from the relay (`viewFor`); the client shows them and counts nothing itself.
- A new online game needs a line in `onlineGames.js` (`test/levels.test.js` fails otherwise) and in `SETTINGS.games`.
- Every intro is one layout (Stefan, 2026-12-30): the players' cards, then the game with its level above the name, then the bar
  that runs out until the round starts. A new matchup shows the players alone first; the game and its bar come `PLAYERS_FIRST_MS`
  (1.1 s) into the 3.2 s (`VS_INTRO_MS`, `INTRO_MS` in `standin.js`), in room kept from the start, and until then the page's title is
  "Play online" (owner, 2026-12-31). Only a random game and the first game of a series wait like that,
  and their name rolls in (`GameReel`): box and bar build themselves from the middle (`REEL_BUILD_MS` 0.4 s) and stand still, the
  names roll (`REEL_ROLL_MS` 1.2 s), and only when one stays do level and title come and does the full bar start to run (owner,
  2027-01-01). That intro is 4.6 s: `GAME_REEL_MS` 1.4 s more, the same as `RANDOM_REEL_MS` in `standin.js`. The next game under a series' standings rolls in once too, not after a reload; an intro with a level to
  choose shows it at once, and so does every game known beforehand (home Play 1v1, a game's page, Pick a game, Change game, a
  planned room, a challenge): it is named from the search on, title included (owner, 2026-12-31).
- A match card reads name, total points ("740 pts"), You / Opponent (owner, 2026-12-31). A guest's total comes from their own tab
  (`guestPoints.ts`), sent with `identify` and, with relay feature `guestPoints`, as the event `guestPoints { points }`. The relay
  keeps a whole number from 0 to 99999 (`cleanPoints`) and only shows it: never for credit, matching or signup. Unknown, the
  stand-in included, reads "Guest"; never a made-up number.
- Games 2 and on of a series have no intro: the standings stay up until the round's data is in, then the board (owner, 2026-12-31).
- Between two games of a series: every player's name and points, and only the very next game. The list of games comes at the end.
- In a series every score on a result or waiting screen is out of 100, like the standings (`counts` in a standings row,
  `seriesMax` with the round). The end is titled "Series"; the way out of a running one is "Leave series" (rooms: Stop series).
- A series on random levels has no level twice while another is left (`randomLevel(rand, used)`, the same on the site).
- Tests and checks that need a lonely search to stay lonely start the relay with `STANDIN=off`.

---

## Rule MP-21: A challenge is an invitation to an ordinary 1v1, and a page that listens never takes the seat

- `/online` (`OnlineSetup.tsx`) starts every kind of online play: a random game, a picked one or a series, against anyone or a
  friend. A series search (`findMatch` with `series`) only meets another one as long, else the bot.
- `challengeFriend` asks a friend who is on the site; accepted, `createMatchRoom` seats both in a "match" room, so points (each
  player's own score, 60 paid rounds an hour), play again and series work as after any 1v1. Private rooms still pay nothing.
- Only friends (asked from Django at each challenge), one open challenge per sender, 60 s, 20 per 10 minutes and 4 nobody took
  to the same friend. Entering any room ends both players' open challenges, so none can appear during a match.
- Signed-in pages hold a socket everywhere. Outside `seatWanted()` they identify with `watch: true`: they hear challenges
  (`pagesOf(uid)`) but never replace the active page. Accepting identifies in full first.
- Closing a match ends it at once (Stefan, 2026-12-30). `leaveMatch` can be lost with a phone's connection, so every `identify`
  names the match this page last closed (`left`): the relay ends that seat before it would resume it, and the page ignores a
  `resumeMatch` for it. The next search is always a new match, and the bot takes it with another random game.
- A challenge to a picked game carries its level.
- A hidden page that only listens disconnects after a minute. An open challenge is sent again to whoever comes back.
- Every search, match and room is on `/online` (Stefan, 2026-12-30). A game's page has "Play online", which opens
  `/online?game=<id>&level=<level>` with that game filled in; Generate code and Enter code go there with the room. The home page's
  Play 1v1 opens it on Guess the Series Winner, Easy, already searching. Afterwards the choices show what was played (`askPlayed`).
- A match that has to change page goes there behind one loading screen (`MatchVeil`, driven by `movingTo`):
  at least 0.9 s, gone when the new page has faded in, and after 8 s whatever happens.
- A game server without the `challenge` feature gets no listening pages, and says it is being updated when asked.

## Rule MP-22: A room stays open between games, and its plan says what comes next

- `room.next` is the plan (`{ any, series, level }`, cleaned by `cleanPlan`): a random game, a series of 3, 5 or 10, or the
  room's game on a level (`null`: a random one). The host sets it with `createFriendRoom`, `changeFriendGame` and `restartRoom`;
  `startRoomNow` draws from it. `lobbySnapshot` sends it, so every seat reads what is next.
- One step at a time (Stefan, 2026-12-30). `/online` has rooms in a part of their own under the stage (`RoomEntry`): Create room
  or Join room, and Join room gives way to the code alone. A new room plays a random game. Its host sees only Send link until a
  friend is in, then what is played with Change, and Start; the choices open on Change and close on Done (`RoomLobby`).
- After an online game Play again (Random again) is the big button, with the same game, level or series. Directly under it, always
  in view, stand the other options (`.om-options`) in two rows at every width, desktop too: Change game and Play series, then,
  quieter, See answers, Back to lobby and the way out. No "More options" button or label (owner, 2026-12-31).
- A room is `open`: up to 4 seats, fitted to the game (`fitRoom`), no size to choose.
- Joining works in the lobby and in `results` when no series runs. Whoever comes in then waits in the lobby and meets the
  others at the next game; mid-game the code still answers "That match has already started.".
- A series seats 2 to 4 players and counts each player's score; three or more get one table (`viewFor(...).table`).
- The page offers this only to a game server with the `rooms` feature (`canRoom`): deploy the site first, then the server.

---

## Rule MP-23: The finished board stays 2 s before any score screen (owner, 2026-12-31)

- `BOARD_HOLD_MS` (`src/utils/onlineWire.ts`) counts from the moment a game reports its answers all shown (`BoardHoldContext`), so a
  reveal a game already waits for is not added on top. The board shows every answer (Wordle: the word) and your points, no input.
- The score and the time go to the relay at once. What the relay sends meanwhile (result, rematch, opponent left, stop) waits for the
  end of the hold; a new round, a closed room and leaving win at once. A reload skips the hold.
- Career Path's toggle (answer, whole career) works on the finished board: each press keeps it 4 s more (`TURNED_READ_MS`), except in a
  series, where the relay keeps the pace. The career can be swiped; the rest of that board stays locked.
- The clock stops in its place with your last answer; no points beside it. After the 2 s comes your score screen while the others
  play. When the last one finishes there, "Finished" stands `FINISHED_SHOWN_MS` (1.5 s) before the result; if they were done
  already, the board goes straight to the result (owner, 2026-12-31).
- A won Tic-Tac-Toe board draws a line through the three (`wonLines` in `tttBoard.ts`, 0.5 s, after the last X or O) and stays
  2.7 s, so the line stands about 1.5 s. A draw has none. The page does not scroll away from it. "See answers" keeps the line.
- While that decided board stands there is nothing to press (owner, 2027-01-01): field, clock, Steal, the players and the way out fade in
  their place (`.ttt-act.is-over`, `.is-decided`), the banner takes the field's place, the card keeps its height. Leaving the page then asks
  nothing; what the relay still sends is dropped (`inMatch`), and a guest's points are added as they leave.
- Fair duels (owner, 2027-01-01; `turnGames.js`): who moves first is drawn in a room's first duel, after that the loser of the duel before
  starts (after a draw, whoever did not start it; `room.tttNextStarter`). A dropped player keeps the turn: only the 25 s clock passes it,
  and the state names whose clock ran out (`timedOutUid`, "Time's up. Your turn passed."). Leaving a running 1v1 duel, or staying away
  past the grace, loses it (`forfeit`): 300 to the player who stayed, 0 to the leaver, `matchResult { forfeit }` before `opponentLeft`.
  A friend room pays nothing and returns to its lobby, as before.
- A duel the opponent left (`forfeitUid`) skips the hold: the result is there at once, "Your opponent left, so you win." A duel nobody
  played (`idle`, `noResult`) says "No result", never a draw.
- `SERIES_HOLD_MS` on the relay (11 s) holds the board, the result and the standings: change them together.

---

## Acceptance checks

Run from the repo root (`nba-minigames/`) unless noted. "Observed" values were captured against
the working tree when this doc was written.

**1. Relay sources parse (all rules).**
```bash
cd multiplayer_server && for f in src/index.js src/turnGames.js src/questions.js src/gameEndpoints.js src/answerMatch.js; do node --check $f && echo "ok $f"; done
```
Observed: all five exit 0.

**2. Both sims pass (MP-2, MP-3, MP-7, MP-14).**
```bash
cd multiplayer_server && node scripts/sim_turngames.js && node scripts/sim_round_fanout.js
```
Observed: `sim_turngames.js` ends with `Tic-Tac-Toe reached a win : PASS`, `Id-lookup validation (all 3) : PASS`,
`Imposter reached reveal : PASS`, `Imposter finalized once : PASS`; `sim_round_fanout.js` ends `All round fan-out checks passed.` (exit 0).

**3. Every server-emitted event has a client handler (MP-4).**
```bash
grep -ohE '(toUid\([^,]+, |socket\.emit\()"[a-zA-Z]+"' multiplayer_server/src/index.js multiplayer_server/src/turnGames.js | grep -oE '"[a-zA-Z]+"' | sort -u
grep -n "helpers.toUid(uid, \"turnState\"" multiplayer_server/src/turnGames.js
```
Observed: 33 distinct names from `index.js` (including `turnReject`, sent via `turnHelpers.reject`,
and `roomLeft`, sent to a player the relay removed while they were away) plus `turnState` from
`turnGames.js` = 34 server events. The client `on` map in `MultiplayerContext.tsx` registers 34
handlers, including `turnReject` and `roomLeft`. Any diff adding a server emit must add the matching
key in that `on` map.
The answer to a non-member, to a room event or an identify, never depends on whether the code it names is a live room; it is computed from the caller's own seat history (`seatHistory`).

**4. `turnReject` has a client listener (MP-2).**
```bash
grep -rn "turnReject" src
```
Observed: the `turnReject:` handler line in `MultiplayerContext.tsx` (dispatches a `warn` `NOTICE`).

**5. Client emits map to real server handlers (MP-4).**
```bash
grep -rhoE 'socket\.emit\("[a-zA-Z]+"' src | sort -u
grep -oE 'socket\.on\("[a-zA-Z]+"' multiplayer_server/src/index.js | sort -u
```
Observed: every emitted name has a handler. No new diff may add an emit without one.

**6. Engine sets and sizing live in one place each (MP-3, MP-9, MP-10).**
```bash
grep -n "TURN_GAMES = new Set\|QUESTION_GAMES = new Set" multiplayer_server/src/index.js
grep -n "ROOM_CONFIGS = " multiplayer_server/src/turnGames.js
```
Observed: `63:const TURN_GAMES = new Set(["tictactoe", "imposter"]);`,
`164:const QUESTION_GAMES = new Set(["career-path", "who-are-ya", "contexto", "superdraft"]);`,
`63:const ROOM_CONFIGS = { tictactoe: { min: 2, max: 2 }, imposter: { min: 3, max: 4 } };`. No id may be in both
`QUESTION_GAMES` and `gameEndpoints.js`:
```bash
node -e 'const g=Object.keys(require("./multiplayer_server/src/gameEndpoints"));for(const q of ["career-path","who-are-ya","contexto","superdraft","tictactoe","imposter"])if(g.includes(q))console.log("DUP",q)'
```
Observed: no output.

**7. Only four renderers are wired for multiplayer; five declare a dead prop (MP-12).**
```bash
grep -c 'multiplayer={multiplayer}' "src/Game Renderers/RenderGame.tsx"
grep -rl 'multiplayer?: boolean' "src/Game Renderers" | grep -v -E "RenderGame|ConnectionsGame|TicTacToe|ImposterGame|SuperDraft"
```
Observed: `4`; then exactly `BingoGame.tsx`, `CareerPath.tsx`, `NbaGrid.tsx`, `PackFive.tsx`, `WhoAreYa.tsx`.

**8. Token verification lives only in `identity.js` (MP-1).**
```bash
grep -rlE "Authorization" multiplayer_server/src
```
Observed: `multiplayer_server/src/identity.js` only; `cd multiplayer_server && npm test` passes.

**9. Renderers do not import the socket; `useMultiplayer` only in ImposterGame (MP-13).**
```bash
grep -rl 'from "\.\./socket"' "src/Game Renderers"
grep -rl "useMultiplayer" "src/Game Renderers"
```
Observed: first no output; second `src/Game Renderers/ImposterGame.tsx` only.

**10. Pickers use `visibleGames` (MP-15).**
```bash
grep -n "GameUtils" src/components/modals/GamePickerModal.tsx src/components/MultiPlayer/*.tsx
```
Observed: one line, `GamePickerModal.tsx` importing `{ visibleGames }`; `FriendPlay.tsx` and
`OnlineMatch.tsx` import no game list (they open the `gamePicker` modal). Any picker importing bare
`games` fails.

**11. No hardcoded non-localhost socket URL in source (MP-11).**
```bash
grep -rn "up.railway.app\|https\?://[a-z0-9.-]*\(railway\|onrender\|fly\)" src multiplayer_server/src
```
Observed: no output. Every new browser env var appears in `next.config.ts` `env`:
```bash
grep -n "VITE_SOCKET_URL\|VITE_QUESTIONS_BASE" next.config.ts
```

**12. Provider stays global and socket stays SSR-safe (MP-12).**
```bash
grep -n "MultiplayerProvider" src/app/providers.tsx
grep -n 'typeof window === "undefined"' src/socket.ts
```
Observed: provider wraps `ModalProvider` at the app root; `socket.ts` returns `null` on the server.

**13. SuperDraft online objective stays a function of qid (MP-14).**
```bash
grep -n "objectiveForQid\|hashStr" "src/Game Renderers/SuperDraft.tsx" src/utils/gameData.ts multiplayer_server/src/gameData.js
```
Observed: `objectiveForQid(qid)` uses `hashStr(qid) % OBJECTIVES.length` in `SuperDraft.tsx`.

**14. Each moment of online play scrolls from one place (MP-17).**
```bash
grep -rlnE "scrollIntoView|scrollTo\(|scrollBy\(" src/components/MultiPlayer src/components/ui src/utils
```
Expected: `useInView.ts` (online play) and `bringIntoView.ts` (the game itself, Rule 4.9), plus `navHistory.ts` and
`ScrolllToSection.tsx` (page navigation). In the browser at 390x664, open a friend room: the
whole card is visible under the nav. Start the match: the page rests as Rule 4.9 says (at its top, or the card's top 8px under
the header; the answer row at the bottom only at 844x390), for host and guest. Scroll
while the page is gliding: it stops and stays where you put it.

**15. No notices inside the match, one pill style (MP-18, MP-19).**
```bash
grep -rnE "om-notice|om-points|[^i]mp-hint" src
```
Expected: no output. In the browser, decline a rematch: the notice comes from the top of the screen, and the headline
and buttons do not move. On the results every `.om-pills > button` has the same height, font size and colour.
