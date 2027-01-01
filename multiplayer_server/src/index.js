// multiplayer_server/src/index.js
//
// Realtime match server for the NBA minigames: random 1v1 matchmaking and
// private "play with a friend" rooms (share-code lobbies for 2-4 players, the host
// picks the size). Rooms are N-player throughout — matchmaking rooms hold 2 members,
// friend rooms hold what the host chose, within the game's bounds (turnGames.roomConfigFor).
//
// Design notes
// ------------
// Players are keyed by a STABLE identity (`uid`, the account's permanent public
// id as Django's /api/me/ reports it for the socket's access token — see
// identity.js; never the client's own claim; a guest's is derived from the secret
// key their browser holds, see guests.js) rather than by socket.id, because
// socket ids change on every reconnect. Keying by uid is what makes the robustness features possible:
//
//   • Reconnect / resume  — a dropped player keeps their seat for GRACE_MS; when
//     a socket re-identifies with the same uid we re-join it to the room and push
//     a full `resumeMatch` snapshot so the client lands exactly where it left off.
//   • Disconnect grace    — the opponent is told "disconnected, reconnecting…"
//     and only after GRACE_MS (or an explicit leave) does the match cancel.
//   • Play-again / switch  — unified "proposal" handshake: one side proposes,
//     everyone else must accept before a new round starts. Switching games does
//     NOT require re-queuing — the players stay in their room.
//   • Friend rooms        — the host creates a lobby and gets a 6-digit code;
//     friends join with the code and the host starts the room from the lobby
//     (see startRoomNow). The host can change the game in the lobby, after a
//     round or in the middle of one (restartRoom), stop the match or close the
//     room. Friend rooms never add points to profiles (creditRoom).
//
// Scale notes (millions of concurrent rooms)
// ------------------------------------------
// Every hot path is O(1): rooms are hash-map lookups by code, codes come from a
// bounded crypto-random allocator (no scans, uniform over the 900k code space),
// lobbies self-expire (LOBBY_TTL_MS) so abandoned codes recycle, and join
// attempts are rate-limited per socket so codes can't be brute-forced. The
// 6-digit space caps ACTIVE rooms at ~900k; past that the allocator reports
// "busy" — widening the code is a one-line change. To scale horizontally, move
// `players`/`rooms` into Redis hashes and enable the Redis adapter below
// (setupRedisAdapter) so any instance can serve any room.
//
// Every client action funnels through here with explicit success/err events so
// the UI can always show the player what happened.

const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");
const cors = require("cors");
const gameEndpoints = require("./gameEndpoints");
const turnGames = require("./turnGames");
const questions = require("./questions");
const gameData = require("./gameData");
const identity = require("./identity");
const guests = require("./guests");
const standin = require("./standin");
const series = require("./series");
const friends = require("./friends");
const { ONLINE_GAMES, gameOf, hasLevels, cleanLevel, randomGame, randomLevel, roundMax } = require("./onlineGames");

// Which browser origins may use this server. Production must name them explicitly and
// should never list localhost: that is what keeps a developer's local site off the
// deployed (usage-billed) server — it gets pointed at a local one instead (scripts/dev-env.mjs).
const IS_PRODUCTION = process.env.NODE_ENV === "production";
if (IS_PRODUCTION && !process.env.CORS_ORIGINS) {
  console.error("CORS_ORIGINS must be set in production (comma-separated site origins).");
  process.exit(1);
}
const CORS_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const MATCH_TIMEOUT_MS = 30000;    // how long to wait in the matchmaking queue when no stand-in may sit down
// Nobody waiting: Guest9917 takes the seat (standin.js) after this short wait, long enough for a real player who
// pressed the button in the same moment. STANDIN=off turns it off without a deploy.
const STANDIN_ON = process.env.STANDIN !== "off";
const STANDIN_WAIT_MS = Number(process.env.STANDIN_WAIT_MS) || 1000;
// Someone who has just played gets the next match sooner (owner, 2026-12-30).
const STANDIN_AGAIN_WAIT_MS = Math.min(STANDIN_WAIT_MS, 300);
// Each seat costs a round's data: limits per player, per address and in all. Past one, the search waits as before.
const STANDIN_WINDOW_MS = 60000;
const STANDIN_MAX_PER_PLAYER = 15;
const STANDIN_MAX_PER_ADDRESS = 40;
const STANDIN_MAX_LIVE = 1000;
// Between two games of a series: the board with its answers (2 s, BOARD_HOLD_MS in src/utils/onlineWire.ts), the result, then the
// standings with the next game (SeriesBoard.tsx).
// Who asked for another game can set its level this long before it is dealt (games with levels only).
const LEVEL_PICK_MS = Number(process.env.LEVEL_PICK_MS) || 5000;
const SERIES_HOLD_MS = Number(process.env.SERIES_HOLD_MS) || 11000;
const GRACE_MS = Number(process.env.GRACE_MS) || 30000; // reconnect window before a dropped player forfeits
const PROPOSAL_TIMEOUT_MS = 30000; // how long a play-again / switch request stays open

// Turn-based games run their own server-authoritative state machine (see
// turnGames.js) instead of the "everyone plays a round, submit a score" flow.
const TURN_GAMES = new Set(["tictactoe", "imposter"]);

// A challenge to a friend (challengeFriend): how long it stays open, and how many a player may send, in all and to
// the same friend, so nobody can keep popping up on someone's screen.
const CHALLENGE_MS = Number(process.env.CHALLENGE_MS) || 60000;
const CHALLENGE_WINDOW_MS = 10 * 60000;
const CHALLENGE_MAX = 20;
const CHALLENGE_MAX_PER_FRIEND = 4;

const LOBBY_TTL_MS = 15 * 60000;   // unfilled lobbies self-destruct after this long
// Reconnect window for a player who drops while in a lobby. Minutes, not seconds: a phone host who
// switches apps to send the code is disconnected until they come back, and 10 s closed their room.
const LOBBY_GRACE_MS = Number(process.env.LOBBY_GRACE_MS) || 5 * 60000;
const JOIN_WINDOW_MS = 10000;      // join-attempt rate limit window…
const JOIN_MAX_TRIES = 8;          // …and how many tries a socket gets per window (anti brute-force)
const CODE_ALLOC_TRIES = 8;        // bounded retries against the 900k active-code space
// Guests cost nothing to make, so they are also limited per network address. Generous: a school or a
// mobile carrier puts many people behind one address.
const GUEST_JOIN_MAX_TRIES = 24;   // room codes tried per address per JOIN_WINDOW_MS
const GUEST_LIVE_PER_ADDRESS = Number(process.env.GUEST_LIVE_PER_ADDRESS) || 60; // guests online at once per address…
const GUEST_LIVE_MAX = 5000;       // …and in total (memory)
const GUEST_NAME_WINDOW_MS = 10 * 60000; // name checks (each a Django call) per address: window…
const GUEST_NAME_MAX_TRIES = 60;   // …and how many
const IDENTIFY_WINDOW_MS = 10000;  // identify rate limit window…
const IDENTIFY_MAX_TRIES = 6;      // …each identify with a new token costs a Django round trip
const EVENT_WINDOW_MS = 1000;      // per-socket flood guard: at most EVENT_MAX events…
const EVENT_MAX = 30;              // …per window; real clients send a handful per minute
const IDENTIFY_HOLD_MS = 5000;     // longest a new socket's events wait for its first identify
const ANON_IDLE_MS = 20000;        // a socket that never sends identify is dropped after this
const RESTART_MIN_MS = 3000;       // a room can't restart (re-deal, re-fetch) again sooner than this
const SWITCH_STALE_MS = 2000;      // after a mid-round switch, a score this soon is the dropped round's (the client's intro alone is 3.2 s)
const AWAY_NOTICE_MS = 15 * 60000; // how long a player removed while away (grace ran out) is told so on return
const AWAY_MESSAGE = "You were away too long and left the room.";
const MAX_SCORE = 500;             // every game's maxPoints (solo Wordle's 500 is the largest)
const INTRO_ALLOWANCE_MS = 8400;   // the VS intro (3.2 s, 4.6 s for a random game), latency, and the 1.8 s a score can follow the clock that stopped with the last answer

// Fastest honest finish per round game, in ms after the round reached the players (roundData). A
// positive score that arrives sooner is recorded as 0 (submitScore): no human finishes that fast,
// and a client claiming 500 the instant a round is dealt was farming points. Each entry is only
// what the renderer itself enforces after the last answer (its reveal/hold timers, read from
// src/Game Renderers/*.tsx) plus a physical floor per answer; the client's 3.2 s VS intro, reading
// time and network are NOT counted, so a fast honest player has seconds of margin. Answers:
// FINISH_CLICK_MS = a click (human reaction time), FINISH_TYPE_MS = a name or word typed and sent
// (a few keys at ~80 ms + reaction). A game not listed gets one click.
const FINISH_CLICK_MS = 250;
const FINISH_TYPE_MS = 500;
const MIN_FINISH_MS = {
  "series-winner": 5 * (FINISH_CLICK_MS + 1800),   // 5 picks, each held 1800 ms before the next (PlayOffSeries)
  "name-logo": 5 * (FINISH_TYPE_MS + 1500),        // 5 typed answers, 1500 ms after a right one (1800 wrong) (NameLogo)
  "guess-mvps": 5 * (FINISH_TYPE_MS + 1500),       // same as name-logo (GuessMvps)
  "starting-five": 4 * FINISH_TYPE_MS + 300 + 4 * 260 + 300, // fastest scoring end: 1 hit + 3 misses, 4 cards revealed (StartingFive)
  "fan-favorites": 3 * FINISH_TYPE_MS + 700,       // clear a 3-answer board, then 700 ms (boards hold 6-17) (FanFavorites)
  wordle: FINISH_TYPE_MS + 1750 + 500,             // first-guess win, the row flip (1750) + loader (500) (Wordle)
  "career-path": FINISH_TYPE_MS,                   // first guess right; the end is synchronous (CareerPath)
  "who-are-ya": FINISH_TYPE_MS + 1500,             // first guess right, 1500 ms before the end (WhoAreYa)
  contexto: FINISH_TYPE_MS + 1500,                 // first guess right, 1500 ms before the end (Contexto)
};
// Tests only (a relay driven at machine speed): scales every floor; leave unset anywhere real.
const MIN_FINISH_SCALE = process.env.MIN_FINISH_SCALE ? Math.max(0, Number(process.env.MIN_FINISH_SCALE) || 0) : 1;
if (MIN_FINISH_SCALE !== 1) console.warn(`MIN_FINISH_SCALE=${MIN_FINISH_SCALE}: score time floors scaled (tests only)`);
const minFinishMs = (gameId) => (MIN_FINISH_MS[gameId] ?? FINISH_CLICK_MS) * MIN_FINISH_SCALE;

// Matchmaking: nobody waits for a "fair" opponent who may never come (few players online). A new
// searcher is paired at once with a waiting player within RANK_REACH rank levels if there is one
// (closest points first), otherwise straight away with whoever is closest in rank and has waited longest.
const RANK_LADDER = ["Rookie", "Role Player", "Sixth Man", "Starter", "All-Star", "All-NBA", "MVP", "Hall of Famer", "GOAT"]; // backend users.models RANK_CHOICES, lowest first
const RANK_REACH = 1;              // "close" = the same level or one either side
const MATCH_SWEEP_MS = 3000;       // safety net: pairs anyone left waiting (e.g. after a reconnect)

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: CORS_ORIGINS, methods: ["GET", "POST"] }));
app.get("/health", (_req, res) =>
  res.json({ ok: true, rooms: rooms.size, players: players.size, sockets: io.engine.clientsCount, uptimeS: Math.round(process.uptime()) }),
);

// Can this server deal every online game right now? /health says only that it is up: with DATA_PUBLIC_BASE missing
// it was, while four games could not start (test site, 2026-12-30). scripts/team/relay-deploy.mjs asks after a deploy.
// One answer a minute, whoever asks.
const GAMES_CHECK_TTL_MS = 60_000;
let gamesCheck = null; // { at, answer: Promise<{ ok, failed }> }
async function checkGames() {
  const failed = [];
  await Promise.all(ONLINE_GAMES.map(async ({ id }) => {
    try {
      const dealt = id === "tictactoe" ? (await Promise.all([questions.deal(id), questions.loadNames()]))[1] : await fetchRound(id);
      if (!dealt?.length) throw new Error("empty round");
    } catch (err) {
      console.error(`Games check: ${id} can't be dealt:`, err.message);
      failed.push(id);
    }
  }));
  return { ok: failed.length === 0, failed: failed.sort() };
}
app.get("/health/games", async (_req, res) => {
  if (!gamesCheck || Date.now() - gamesCheck.at > GAMES_CHECK_TTL_MS) gamesCheck = { at: Date.now(), answer: checkGames() };
  const answer = await gamesCheck.answer;
  res.status(answer.ok ? 200 : 503).json(answer);
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CORS_ORIGINS, methods: ["GET", "POST"] },
  // Client events are a few hundred bytes; the 1 MB default let one client push huge payloads.
  maxHttpBufferSize: 16 * 1024,
  // Notice a dead connection within ~20 s (default up to 45 s) before the reconnect grace starts.
  pingInterval: 10000,
  pingTimeout: 10000,
  // CORS headers only bind browsers' reads; this refuses the connection itself when a
  // browser presents an origin that isn't allowed (websocket upgrades ignore CORS).
  // Requests with no Origin (non-browser clients) still need a valid token to do anything.
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    callback(null, !origin || CORS_ORIGINS.includes(origin));
  },
});

// uid -> { socketId, user, roomCode, address, caps } (Guest9917's seats too: no socket, standin: true)
const players = new Map();
// roomCode -> Room (see makeRoom)
const rooms = new Map();
// Open challenges between friends: id -> { id, from, to, game, series, until, timer } (game null = a random one).
const challenges = new Map();
// Everyone looking for a 1v1, longest first: [{ uid, user, game, series, since }], game null = any game will do, unless
// they came for a series ({ games, level }).
const waiting = [];
// uid -> when a grace timeout removed them from their room (their player record is gone by then), so
// the next identify can tell the client it left instead of leaving it on a dead screen.
const awayRemoved = new Map();
// uid -> Map(room code -> { at, away }): the rooms this player sat in and left (by leaving, the room
// closing, or the grace window running out: away) within AWAY_NOTICE_MS. roomGone and submitScore
// answer a non-member from this record only, never from whether the code is a live room, so the
// answer can't tell a stranger which friend-room codes exist (see roomGone in the connection handler).
const seatHistory = new Map();
const GONE_MESSAGE = "This room is no longer running.";
/** Record that `uid` no longer sits in room `code`; an `away` note is never downgraded to a plain leave. */
function noteLeft(uid, code, away) {
  if (!uid || !code) return;
  let notes = seatHistory.get(uid);
  if (!notes) seatHistory.set(uid, (notes = new Map()));
  const prev = notes.get(code);
  notes.set(code, { at: Date.now(), away: Boolean(away || prev?.away) });
}
/** "away" | "left" | null: what this player's own seat history says about room `code`. */
function seatNote(uid, code) {
  const note = seatHistory.get(uid)?.get(code);
  if (!note || Date.now() - note.at > AWAY_NOTICE_MS) return null;
  return note.away ? "away" : "left";
}

// =========================
//  Helpers
// =========================
/**
 * Hand out an unused 6-digit code. Uniform crypto randomness (unguessable) with
 * bounded retries keeps allocation O(1) at any occupancy; returns null only when
 * the active-code space is effectively exhausted so the caller can say "busy".
 */
function allocateRoomCode() {
  for (let i = 0; i < CODE_ALLOC_TRIES; i++) {
    const code = crypto.randomInt(100000, 1000000);
    if (!rooms.has(code)) return code;
  }
  return null;
}

/** Stable identity of a connected, identified socket. A socket that a newer one replaced (second
 *  tab, reconnect) no longer acts for that player: null for it and for guests. */
const uidOf = (socket) => (socket.uid && players.get(socket.uid)?.socketId === socket.id ? socket.uid : null);

function makeRoom(code, gameId, game, members, type = "match", size = 2) {
  return {
    code,
    type,                                    // "match" (random 1v1) | "friend" (code lobby)
    gameId,
    game,                                    // full Game object (carries pointsPerCorrect, name…)
    capacity: type === "friend" ? clampRoomSize(gameId, size, members.length) : 2,
    members: [...members],                   // members[0] is the host
    scores: Object.fromEntries(members.map((m) => [m, null])), // final scores, null until submitted
    times: Object.fromEntries(members.map((m) => [m, null])),  // final elapsed ms per member, null until submitted
    gameData: null,                          // current round payload (array)
    phase: type === "friend" ? "lobby" : "intro", // lobby | intro | playing | waiting | results
    proposal: null,                          // { type:"again"|"switch", fromUid, gameId, game, accepted:Set, timeout }
    graceTimers: {},                         // uid -> setTimeout handle
    lobbyTimer: null,                        // TTL handle while a friend lobby waits for the host to start
    turn: null,                              // turnGames per-room state (turn-based games only)
    turnTimer: null,                         // turnGames per-turn/phase timeout handle
    level: null,                             // easy | medium | hard, for the games that have levels; null in a lobby
    randomFor: [],                           // the uids this game was drawn for (they asked for a random one)
    series: null,                            // series.js state while (and after) a series is played
    seriesTimer: null,                       // the next game of the series
    open: false,                             // friend room: seats for as many as what it plays allows (no size picked)
    next: NO_PLAN,                           // friend room: what the host has it play (cleanPlan)
    played: [],                              // friend room: who was dealt the last round (the others joined after it)
    recent: [],                              // friend room: its last games, so a random one is another
    credited: new Set(),                     // uids already credited for this round (dealRound renews it)
  };
}

/** What a friend room plays: a random game, a series, or (neither) the game it names on `level` (null: a random one). */
const NO_PLAN = { any: false, series: null, level: null };
function cleanPlan({ any, level, series: run } = {}) {
  const wanted = cleanSeries(run);
  return { any: any === true && !wanted, series: wanted, level: cleanLevel(level) };
}
/** How many can play it: a random game or a series draws only games that seat everyone. */
const castOf = (room) => (room.next.any || room.next.series ? turnGames.roomConfigFor(null) : turnGames.roomConfigFor(room.gameId));
/** The room's size after what it plays changed, never below who is seated. */
function fitRoom(room) {
  const { min, max } = castOf(room);
  return Math.min(max, Math.max(min, room.members.length, room.open ? max : room.capacity));
}
/** The online games that seat everyone in the room. */
const fitting = (room) => ONLINE_GAMES.filter((g) => turnGames.roomConfigFor(g.id).max >= room.members.length);
/** In the room, but not in the round its results show: they came in after it and see the lobby until the next one. */
const newcomersOf = (room) => (room.type === "friend" && room.phase === "results" ? room.members.filter((m) => !room.played.includes(m)) : []);
function tellNewcomers(room) {
  const fresh = newcomersOf(room);
  if (fresh.length === 0) return;
  const snap = lobbySnapshot(room);
  fresh.forEach((m) => toUid(m, "friendLobbyUpdate", snap));
}

/** A friend room's player count within its game's bounds, never below who is already seated. */
function clampRoomSize(gameId, size, seated) {
  const { min, max } = turnGames.roomConfigFor(gameId);
  const n = Number.isInteger(Number(size)) ? Number(size) : min;
  return Math.min(max, Math.max(min, seated, n));
}

function othersOf(room, uid) {
  return room.members.filter((m) => m !== uid);
}

function socketIdOf(uid) {
  return players.get(uid)?.socketId || null;
}

/** Is this seat taken by someone who can play right now? The stand-in always is. */
const isOnline = (uid) => Boolean(players.get(uid)?.standin || socketIdOf(uid));

const peopleIn = (room) => room.members.filter((m) => !players.get(m)?.standin);

/** The level the room's game is played on: null for a game without levels. */
const levelOfRoom = (room) => (hasLevels(room.gameId) ? room.level : null);

/** Emit to a player by uid (no-op if they're currently offline). */
function toUid(uid, event, payload) {
  const p = players.get(uid);
  if (p?.standin) {
    // Never inside the caller's own step: a move made while a state is still going out would arrive before it.
    setImmediate(() => standin.on(rooms.get(p.roomCode), uid, event, payload, standinRelay));
    return;
  }
  const sid = socketIdOf(uid);
  if (sid) io.to(sid).emit(event, payload);
}

/** Django from before `photo_version` was in /api/me/ (relay, Django and site deploy separately): the
 *  player has a photo but its version is unknown. 1 is safe: the photo endpoint answers a ?v= that is
 *  not the current version with the current bytes, uncached (backend/users/photos.py). */
const photoVersionOf = (user) =>
  Number.isInteger(user.photo_version) ? user.photo_version : user.profile_photo ? 1 : 0;

/** Wire view of a player. Every player shows their real name, photo and permanent id to everyone,
 *  strangers in a random match included (owner decision 2026-10-19 ended the teen masking);
 *  `masked` stays on the wire, true only for a guest, for clients that still read it. */
const publicUser = (user) => {
  if (!user) return { id: null, masked: false, username: "Player" };
  return {
    id: user.id ?? null,       // permanent public id (#K7F3QD), or a guest's uid (guests.js)
    ...(user.guest ? { guest: true } : {}),
    masked: Boolean(user.guest), // a client from before guest play then shows no "#guest-…" on the match cards
    username: user.username,
    photo_version: photoVersionOf(user),   // never the image: clients load /api/users/<id>/photo/?v=N
    rank: user.rank,
    points: user.guest ? user.shownPoints ?? null : user.points, // a guest's is their own word (guests.cleanPoints): only shown
  };
};

/** The uid as `viewerUid` may see it: the uid, or null for a player the relay doesn't know. */
const publicIdOf = (uid, viewerUid = null) => {
  const user = players.get(uid)?.user;
  if (!user) return uid === viewerUid ? uid : null;   // unknown player: fail closed
  return uid;
};

/** Display name for "X left" style messages. */
const nameOf = (uid) => {
  const user = players.get(uid)?.user;
  if (!user) return "A player";
  return user.username || "A player";
};

// Games dealt from the pre-generated questions (questions.js: the manifest-v3 data
// host when it publishes the game, else the Supabase questions store) instead of
// the Django backend (tictactoe/imposter are TURN_GAMES and never reach fetchRound).
const QUESTION_GAMES = new Set(["career-path", "who-are-ya", "contexto", "superdraft"]);

// Every game id the relay can deal. A client's `game` object is rebuilt from its id (unknown ids
// are refused) and its fields are type-checked, because the room broadcasts it to the opponent:
// a forged urlPath used to navigate the opponent's browser off-site.
const KNOWN_GAMES = new Set([...Object.keys(gameEndpoints), ...QUESTION_GAMES, ...TURN_GAMES]);
// Games the site hides (src/utils/GameUtils.tsx `hidden: true`): no picker offers them, but a deep
// link to a hidden game's page still opened its online panel, so the relay refuses them too. Keep
// in step with GameUtils.tsx when a game is hidden or shown. ALLOW_HIDDEN_GAMES (comma-separated
// ids) lets a local dev or test relay deal one anyway; leave it unset anywhere real.
const HIDDEN_GAMES = new Set(["heatmap", "connections", "nba-grid", "bingo", "pack-five", "superdraft", "imposter"]);
for (const id of (process.env.ALLOW_HIDDEN_GAMES || "").split(",").map((s) => s.trim())) HIDDEN_GAMES.delete(id);

function cleanGame(game) {
  const id = typeof game?.id === "string" ? game.id : "";
  if (!KNOWN_GAMES.has(id) || HIDDEN_GAMES.has(id)) return null;
  const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  const num = (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_SCORE) : 0;
  };
  return {
    id,
    name: text(game.name, 60) || id,
    tag: text(game.tag, 30),
    urlPath: `/${id}`,                      // every game's page is /<id> (src/utils/GameUtils.tsx)
    pointsPerCorrect: num(game.pointsPerCorrect),
    maxPoints: num(game.maxPoints),
  };
}

// Fetch a fresh round of game data for a game id — either one pre-generated
// question from the questions store, a round of a pool game from the published
// manifest-v3 files (gameData.js; null = use its backend endpoint instead), or a
// round from the Django backend.
async function fetchRound(gameId, level) {
  if (QUESTION_GAMES.has(gameId)) return [await questions.deal(gameId)];
  const published = await gameData.dealOrNull(gameId, level);
  if (published) return published;
  if (!level || gameId !== "series-winner") return fetchEndpoint(gameId);
  // The endpoint knows no levels: take the ones we need from a few rounds, and fill up with others if short.
  const rows = (await Promise.all(Array.from({ length: 6 }, () => fetchEndpoint(gameId)))).flat();
  const unique = [...new Map(rows.map((row) => [row?.match_id, row])).values()];
  const onLevel = gameData.seriesOnLevel(unique, level);
  return [...onLevel, ...unique.filter((row) => !onLevel.includes(row))].slice(0, 5);
}

async function fetchEndpoint(gameId) {
  const endpoint = gameEndpoints[gameId];
  if (!endpoint) throw new Error(`No endpoint configured for game id: ${gameId}`);
  // Without a timeout a hung backend leaves the room on "Loading the game…" forever.
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Failed to fetch data: ${response.statusText}`);
  const body = await response.json();
  // Django wraps the array as { series: [...] }; static/raw arrays are also accepted.
  return Array.isArray(body) ? body : body.series ?? body.pool ?? [];
}

/** Drop the previous round: cancel any turn timer and clear stale turn state from a previous game (e.g. after a
 *  play-again/switch off a turn game), and its payload so a resume mid-switch can't snapshot it (turn games have
 *  no gameData). The new round has no scores yet, from this moment: a leave before it is dealt must not see the
 *  previous round's scores and settle (and credit) that round again. */
function clearRound(room) {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.turn = null;
  room.gameData = null;
  room.roundAt = null;
  room.scores = Object.fromEntries(room.members.map((m) => [m, null]));
  room.times = Object.fromEntries(room.members.map((m) => [m, null]));
}

/** Load a round and broadcast it to both members; resolves the room into "playing". */
async function dealRound(room) {
  clearRound(room);
  room.dealtAt = Date.now();
  if (room.type === "match") peopleIn(room).forEach((uid) => standin.noteGame(uid, room.gameId));
  // This deal's generation: backToLobby/destroyRoom (and any newer deal) bump it, so a round
  // that finishes loading after the room moved on can tell it is stale.
  const gen = (room.dealGen = (room.dealGen || 0) + 1);
  room.credited = new Set(); // uids already credited for this round (see creditRoom)
  // Turn-based games don't fetch a shared round — they boot a server-authoritative
  // state machine that broadcasts turnState instead of roundData.
  if (TURN_GAMES.has(room.gameId)) {
    // A deal the room moved on from (back to the lobby, destroyed, a newer deal) must not touch
    // room.turn, arm a timer or broadcast: init checks this before it sets anything up.
    const isCurrent = () => room.dealGen === gen && room.phase === "playing";
    try {
      await turnGames.init(room, turnHelpers, isCurrent); // sets phase "playing" up front, turn state once loaded
      if (!isCurrent()) return;
    } catch (err) {
      if (room.dealGen !== gen) return; // a deal the room already abandoned has nothing to report
      console.error(`Turn game init failed for room ${room.code}:`, err.message);
      abandonDeal(room, "Couldn't start the game. Please try again.");
    }
    return;
  }
  try {
    const gameData = await fetchRound(room.gameId, levelOfRoom(room));
    if (room.dealGen !== gen || room.phase !== "intro") return; // the room moved on (left the intro, stopped, destroyed) while the round loaded
    if (!gameData || gameData.length === 0) throw new Error("empty round");
    room.gameData = gameData;
    room.scores = Object.fromEntries(room.members.map((m) => [m, null]));
    room.times = Object.fromEntries(room.members.map((m) => [m, null]));
    room.phase = "playing";
    room.roundAt = Date.now(); // the score time floor (MIN_FINISH_MS) counts from here
    room.members.forEach((uid) => toUid(uid, "roundData", { gameData, game: room.game, level: levelOfRoom(room), seriesMax: seriesMaxOf(room) }));
  } catch (err) {
    if (room.dealGen !== gen) return; // a deal the room already abandoned has nothing to report
    console.error(`Round load failed for room ${room.code}:`, err.message);
    abandonDeal(room, "Couldn't load the game. Please try again.");
  }
}

/** A round that failed to load: tell everyone (roundDataError), then never leave the room on an intro
 *  with no round, which a resume would restore forever. A friend room goes back to its lobby (the host
 *  can start again); a 1v1 match ends (nothing was played, so nothing is credited) and the players
 *  leave from the intro's error with Exit game. */
function abandonDeal(room, message) {
  // In a series another game takes its place, once.
  if (room.series && !room.series.done && series.swapCurrent(room.series)) return playSeriesGame(room);
  room.members.forEach((uid) => toUid(uid, "roundDataError", { message }));
  if (room.type === "friend") backToLobby(room, message);
  else destroyRoom(room, "round load failed");
}

/**
 * Rank a room's members for the final scoreboard: score DESC, then elapsed
 * time ASC (a null time counts as slowest). "tie" only when score AND time
 * both match (or both times are null), or the score is 0 (time never ranks a 0);
 * slower equal-scorers get "loss". Rows
 * carry elapsedMs so clients can show how a tie was broken. Shared by
 * settleMatch AND snapshotFor so live results and resumes can never disagree.
 * Rows are internal ({ uid, score, elapsedMs, outcome }); standingsFor() builds
 * the wire rows for one recipient.
 */
function rankRoom(room) {
  // Time only separates players who scored: at 0 nobody achieved anything, and ranking by time made
  // whoever gave up first the winner of a 0-0 (Wordle: both out of guesses). Every 0 ties.
  const timeKey = (e) => (e.score <= 0 ? 0 : room.times[e.uid] == null ? Infinity : room.times[e.uid]);
  const late = newcomersOf(room);
  const ranked = room.members
    .filter((m) => !late.includes(m))
    .map((uid) => ({ uid, score: room.scores[uid] ?? 0, elapsedMs: room.times[uid] ?? null }))
    .sort((a, b) => b.score - a.score || timeKey(a) - timeKey(b));
  const best = ranked[0];
  const sameAsBest = (e) => e.score === best.score && timeKey(e) === timeKey(best);
  const winners = ranked.filter(sameAsBest);
  return ranked.map((e) => ({
    uid: e.uid,
    score: e.score,
    elapsedMs: e.elapsedMs,
    outcome: !sameAsBest(e) ? "loss" : winners.length > 1 ? "tie" : "win",
  }));
}

/** rankRoom's standings as `viewerUid` may see them (the wire shape of matchResult/resumeMatch). */
function standingsFor(room, viewerUid) {
  return rankRoom(room).map((r) => ({
    ...publicUser(players.get(r.uid)?.user, viewerUid),
    id: publicIdOf(r.uid, viewerUid),
    score: r.score,
    elapsedMs: r.elapsedMs,
    outcome: r.outcome,
    ...(room.series && { counts: room.series.results.at(-1)?.points[r.uid] ?? 0 }), // out of 100, as the standings add it up
  }));
}

// Random 1v1 matches add each player's score to their profile, like a solo game. Private friend
// rooms never do (friends could farm points against each other): they play for the scoreboard only.
// Only the relay can credit: Django's /trivia/multiplayer-result/ requires MULTIPLAYER_SHARED_SECRET,
// and the scores are this room's own (already clamped in submitScore / set by turnGames). Each player
// is credited once per round. Unset secret (local dev): online play awards nothing. Each player's
// receipt row (awarded, points, rank, rank_up, progress, streak, …) is forwarded as-is in pointsAwarded.
// A guest has no account to credit. An account playing a guest on its own network is not credited either:
// a private window is all it takes to be your own opponent (it is told why: pointsWithheld).
const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:8000";
const RELAY_KEY = process.env.MULTIPLAYER_SHARED_SECRET || "";

function creditRoom(room) {
  if (!RELAY_KEY || room.type === "friend") return null;
  const done = room.members.filter((uid) => room.scores[uid] != null && !room.credited.has(uid) && !guests.isGuestUid(uid));
  done.forEach((uid) => room.credited.add(uid));
  const addressOf = (uid) => players.get(uid)?.address;
  const uids = done.filter((uid) => {
    const own = othersOf(room, uid).some((m) => guests.isGuestUid(m) && addressOf(m) && addressOf(m) === addressOf(uid));
    if (own && room.scores[uid] > 0) toUid(uid, "pointsWithheld", { message: "No points this time: your opponent is a guest on your own network." });
    return !own;
  });
  if (uids.length === 0) return null;
  const results = uids
    .map((uid) => ({ public_id: uid, score: room.scores[uid], duration_ms: room.times[uid] ?? 0 }));
  return fetch(`${API_BASE_URL}/trivia/multiplayer-result/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Relay-Key": RELAY_KEY },
    body: JSON.stringify({ game: room.gameId, mode: "match", results, difficulty: levelOfRoom(room) ?? undefined }),
    signal: AbortSignal.timeout(8000),
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      for (const r of body.results || []) {
        const user = players.get(r.public_id)?.user;
        if (user && Number.isFinite(r.points)) user.points = r.points; // the next game's card shows the new total
        if (r.awarded > 0) toUid(r.public_id, "pointsAwarded", r);
      }
    })
    .catch((err) => console.error(`Crediting room ${room.code} failed:`, err.message));
}

/** Compute and send the final result to every player (any room size). */
function settleMatch(room) {
  if (room.turn) room.turn.settling = false; // a turn game's held result (turnGames endTTT) is out now
  room.phase = "results";
  creditRoom(room);
  // Shared scoreboard, best score first — the client renders this for 3-player rooms.
  const ranked = rankRoom(room);
  if (room.type === "match") ranked.filter((row) => !players.get(row.uid)?.standin).forEach((row) => standin.noteResult(row.uid, row.outcome));
  if (room.series && !room.series.done) {
    series.record(room.series, ranked, roundMax(room.gameId, room.gameData));
    if (!room.series.done) {
      room.series.nextAt = Date.now() + SERIES_HOLD_MS;
      room.seriesTimer = setTimeout(() => {
        room.series.at += 1;
        playSeriesGame(room);
      }, SERIES_HOLD_MS);
    }
  }
  ranked.forEach((row) => {
    const bestOther = Math.max(...ranked.filter((o) => o.uid !== row.uid).map((o) => o.score));
    toUid(row.uid, "matchResult", {
      yourScore: row.score,
      opponentScore: bestOther, // legacy 1v1 shape (the single opponent's score)
      outcome: row.outcome,
      standings: standingsFor(room, row.uid),
      series: seriesView(room, row.uid),
      // Tic-Tac-Toe: a duel nobody played (no result, no points), or one the opponent left.
      ...(room.turn?.state?.idle && { noResult: true }),
      ...(room.turn?.state?.forfeitUid && { forfeit: true }),
    });
  });
}

/** The most the round on screen pays in a series, so a page can show a score out of 100 before the result (null outside one). */
const seriesMaxOf = (room) => (series.OUT_OF_100 && room.series && !room.series.done && room.gameData ? roundMax(room.gameId, room.gameData) : null);

/** The series as `uid` may see it (null outside one). */
function seriesView(room, uid) {
  if (!room.series) return null;
  const between = room.phase === "results" && !room.series.done;
  return series.viewFor(room.series, uid, othersOf(room, uid), between ? Math.max(0, room.series.nextAt - Date.now()) : null,
    (id) => ({ id: publicIdOf(id, uid), username: nameOf(id) }));
}

/** Deal the series' current game. */
function playSeriesGame(room) {
  const next = room.series.plan[room.series.at];
  if (next.level) room.level = next.level;
  restartRound(room, cleanGame(gameOf(next.id)), `series ${room.series.at + 1}/${room.series.plan.length}`);
}

/** A player's score for the round being played; the last one in settles it. */
function recordScore(room, uid, score, elapsedMs) {
  if ((room.phase !== "playing" && room.phase !== "waiting") || room.turn || room.scores[uid] != null) return;
  room.scores[uid] = score;
  room.times[uid] = elapsedMs;
  if (room.members.every((m) => room.scores[m] != null)) return settleMatch(room);
  room.phase = "waiting";
  toUid(uid, "waitingForOpponent", {});
  // let the still-playing sides show "finished"
  othersOf(room, uid).forEach((m) => toUid(m, "opponentFinished", { id: publicIdOf(uid, m), username: nameOf(uid) }));
}

// Plumbing lent to turnGames.js so it can drive turn-based rooms without
// reaching into this module's private maps. (Defined after its dependencies.)
const turnHelpers = {
  toUid,
  reject: (uid, message) => toUid(uid, "turnReject", { message }),
  settleMatch,
  nameOf,
  isOnline,
};

// What the stand-in can do in its room (standin.js on()): the same steps a player's events lead to.
const standinRelay = {
  recordScore,
  accept: (room, uid) => registerAccept(room, uid),
  legalMoves: turnGames.legalMoves,
  play: (room, uid, move) => turnGames.handleAction(room, uid, move, turnHelpers),
  pick: (room, uid, cell, steal) => turnGames.handleAction(room, uid, { type: "select", cell, steal }, turnHelpers),
  miss: (room, uid, cell) => turnGames.tellMiss(room, uid, cell, turnHelpers),
  pass: (room) => turnGames.passTurn(room, turnHelpers),
  floorMs: (gameId) => minFinishMs(gameId),
};

/** A decided turn game holds its result while the final board shows (turnGames endTTT); this settles
 *  it at once, for paths that end or replace the round before the hold is over. */
function settleHeld(room) {
  if (!room.turn?.settling || room.phase === "results") return;
  turnGames.clearTimers(room);
  settleMatch(room);
}

/** Tear a room down completely and free all members. */
function destroyRoom(room, reason) {
  if (!room) return;
  // Someone left mid-round: whoever already finished still gets their points.
  if (room.phase === "playing" || room.phase === "waiting") creditRoom(room);
  if (room.proposal?.timeout) clearTimeout(room.proposal.timeout);
  if (room.lobbyTimer) clearTimeout(room.lobbyTimer);
  if (room.turnTimer) clearTimeout(room.turnTimer); // turn-game per-turn/phase timer
  if (room.seriesTimer) clearTimeout(room.seriesTimer);
  closeLevelPick(room);
  standin.clearTimers(room);
  room.dealGen = (room.dealGen || 0) + 1; // invalidates any deal still loading
  Object.values(room.graceTimers).forEach((t) => clearTimeout(t));
  room.members.forEach((uid) => {
    const p = players.get(uid);
    if (p?.standin) return void players.delete(uid);
    if (p && p.roomCode === room.code) p.roomCode = null;
    const sid = socketIdOf(uid);
    if (sid) io.sockets.sockets.get(sid)?.leave(room.code);
    noteLeft(uid, room.code, false);
  });
  rooms.delete(room.code);
  console.log(`Room ${room.code} destroyed (${reason})`);
}

/** Stop the series, wherever it is. */
function endSeries(room) {
  if (room.seriesTimer) clearTimeout(room.seriesTimer);
  room.seriesTimer = null;
  room.series = null;
}

/** Everyone back to the lobby: the room lives on with its code and seats, the round is dropped
 *  (a friend room credits nothing). `exceptUid` gets the snapshot but not the message. */
function backToLobby(room, message, exceptUid = null) {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.turn = null;
  room.gameData = null;
  room.dealGen = (room.dealGen || 0) + 1; // invalidates any deal still loading
  clearProposal(room);
  closeLevelPick(room);
  endSeries(room);
  room.scores = Object.fromEntries(room.members.map((m) => [m, null]));
  room.times = Object.fromEntries(room.members.map((m) => [m, null]));
  room.phase = "lobby";
  // Someone joined after a game that is too small for everyone: a random one that isn't.
  if (room.members.length > castOf(room).max) room.next = { ...NO_PLAN, any: true };
  room.capacity = fitRoom(room);
  armLobbyTimer(room);
  const snap = lobbySnapshot(room);
  room.members.forEach((m) => {
    if (m !== exceptUid) toUid(m, "matchStopped", { message });
    toUid(m, "friendLobbyUpdate", snap);
  });
}

/** Deal a fresh round of `gameObj` to the whole room (play again / switch). Shared by the 1v1
 *  proposal handshake (registerAccept) and the friend-room host's restartRoom. `notice` (a host
 *  switching mid-round) goes to everyone but members[0]. `pickBy` may set the level for LEVEL_PICK_MS, when the
 *  game has levels; it is dealt after that. dealRound drops whatever round was live. */
function restartRound(room, gameObj, why, { notice = null, pickBy = null } = {}) {
  clearProposal(room);
  standin.clearTimers(room);
  if (room.seriesTimer) clearTimeout(room.seriesTimer);
  room.seriesTimer = null;
  if (room.series?.done) room.series = null; // over and shown: this is a new game
  room.restartedAt = Date.now();
  room.gameId = gameObj.id;
  room.game = gameObj;
  const late = newcomersOf(room);
  room.phase = "intro";
  noteRound(room);
  closeLevelPick(room);
  if (pickBy && hasLevels(room.gameId)) {
    clearRound(room);
    room.dealGen = (room.dealGen || 0) + 1; // a deal still loading is for the round before this one
    room.pick = {
      by: pickBy, until: Date.now() + LEVEL_PICK_MS,
      timer: setTimeout(() => { closeLevelPick(room); dealRound(room); }, LEVEL_PICK_MS),
    };
  }
  // Who came in after the last round meets the others first.
  late.forEach((u) => toUid(u, "matchFound", friendMatchFor(room, u)));
  room.members.forEach((u, i) => !late.includes(u) && toUid(u, "matchRestart", {
    game: gameObj, level: levelOfRoom(room), levelPick: pickView(room, u), random: room.randomFor.includes(u), series: seriesView(room, u), ...(notice && i > 0 ? { message: notice } : {}),
    opponents: othersOf(room, u).map((m) => publicUser(players.get(m)?.user, u)), // their totals have moved since
  }));
  if (!room.pick) dealRound(room);
  console.log(`Room ${room.code} restart (${why} -> ${gameObj.id})`);
}

function closeLevelPick(room) {
  if (room.pick) clearTimeout(room.pick.timer);
  room.pick = null;
}
/** The open level choice as `uid` sees it. */
const pickView = (room, uid) => (room.pick
  ? { mine: room.pick.by === uid, inMs: Math.max(0, room.pick.until - Date.now()) } : null);

/** A player is gone (left, or didn't reconnect). 1v1 rooms and a leaving HOST end the room for
 *  everyone; a guest leaving a friend room frees the seat: the lobby carries on, a round carries on
 *  if two or more remain (and it isn't a turn game), otherwise everyone returns to the lobby. */
function removeMember(room, uid, why) {
  // A decided turn game still showing its final board: its result goes out first, as it would have
  // if the player had left from the results (and a 1v1's credits with it).
  settleHeld(room);
  // Leaving a running 1v1 duel loses it (owner, 2027-01-01): the player who stayed gets the win and its
  // result before the room closes. Not in a friend room (no points there; it returns to its lobby).
  const forfeited = room.type === "match" && room.phase === "playing" && !!room.turn && turnGames.forfeit(room, uid, turnHelpers);
  const name = nameOf(uid);
  const shownId = new Map(othersOf(room, uid).map((m) => [m, publicIdOf(uid, m)]));
  if (room.type !== "friend" || room.members[0] === uid) {
    if (room.phase === "lobby") {
      othersOf(room, uid).forEach((m) => toUid(m, "friendRoomCancelled", { message: "The host closed the room." }));
    } else {
      // A friend room's host leaving (or timing out) closes the room in every phase.
      const message = room.type === "friend" ? "The host closed the room."
        : room.members.length > 2 ? `${name} left, so the match ended.`
          : forfeited ? "Your opponent left, so you win." : "Your opponent left the match.";
      othersOf(room, uid).forEach((m) => toUid(m, "opponentLeft", { message, ...(forfeited && { forfeit: true }) }));
    }
    destroyRoom(room, why);
    return;
  }
  if (room.graceTimers[uid]) {
    clearTimeout(room.graceTimers[uid]);
    delete room.graceTimers[uid];
  }
  room.members =room.members.filter((m) => m !== uid);
  noteLeft(uid, room.code, false);
  delete room.scores[uid];
  delete room.times[uid];
  const p = players.get(uid);
  if (p && p.roomCode === room.code) p.roomCode = null;
  const sid = socketIdOf(uid);
  if (sid) io.sockets.sockets.get(sid)?.leave(room.code);
  if (room.phase === "lobby") {
    const snap = lobbySnapshot(room);
    room.members.forEach((m) => toUid(m, "friendLobbyUpdate", snap));
    return;
  }
  // A turn game can't continue a seat short, even while it is still loading (room.turn is null then).
  if (room.members.length < 2 || TURN_GAMES.has(room.gameId)) {
    backToLobby(room, `${name} left, so the match ended.`);
    return;
  }
  clearProposal(room);
  const late = newcomersOf(room);
  tellNewcomers(room);
  room.members.filter((m) => !late.includes(m)).forEach((m) => toUid(m, "memberLeft", { id: shownId.get(m) ?? null, username: name, message: `${name} left the match.` }));
  // Their missing score no longer holds up the settle (only a round being played: not one still loading).
  const live = room.phase === "playing" || room.phase === "waiting";
  if (live && room.members.every((m) => room.scores[m] != null)) settleMatch(room);
}

function clearProposal(room) {
  if (room.proposal?.timeout) clearTimeout(room.proposal.timeout);
  room.proposal = null;
}

/** Public view of a friend lobby, broadcast on every membership/game change. */
function lobbySnapshot(room) {
  const { min, max } = castOf(room);
  return {
    code: room.code,
    open: room.open,
    next: room.next,
    game: room.game,
    capacity: room.capacity,
    min,                                     // the game's player bounds, for the host's size stepper
    max,
    hostUid: room.members[0],
    members: room.members.map((uid) => ({
      ...publicUser(players.get(uid)?.user),
      id: uid,
      isHost: uid === room.members[0],
      online: isOnline(uid),
    })),
  };
}

/** Build the resume snapshot a reconnecting client needs to restore its screen. */
function snapshotFor(room, uid) {
  const opps = othersOf(room, uid);
  let proposal = null;
  if (room.proposal) {
    proposal =
      room.proposal.fromUid === uid
        ? { role: "mine", ...proposalView(room.proposal) }
        : {
            role: "theirs",
            ...proposalView(room.proposal),
            fromName: nameOf(room.proposal.fromUid),
          };
  }
  // The room's phase is shared, but "playing" vs "waiting" is per player: you
  // wait once YOUR score is in, and keep playing while others have finished.
  let phase = room.phase;
  if (phase === "playing" || phase === "waiting") {
    phase = room.scores[uid] != null ? "waiting" : "playing";
  }
  const late = newcomersOf(room).includes(uid);
  if (late) phase = "lobby";
  const standings = phase === "results" ? standingsFor(room, uid) : null;
  return {
    code: room.code,
    game: room.game,
    phase,
    roomType: room.type,
    roomSize: room.members.length,
    role: room.members[0] === uid ? "host" : "guest",
    opponents: opps.map((m) => ({
      ...publicUser(players.get(m)?.user, uid),
      id: publicIdOf(m, uid),
      online: isOnline(m),
      finished: room.scores[m] != null,
    })),
    opponent: publicUser(players.get(opps[0])?.user, uid),  // legacy 1v1 shape
    opponentOnline: isOnline(opps[0]),             // legacy 1v1 shape
    gameData: room.gameData,
    level: levelOfRoom(room),
    levelPick: pickView(room, uid),
    random: room.randomFor.includes(uid),
    series: seriesView(room, uid),
    seriesMax: seriesMaxOf(room),
    yourScore: room.scores[uid],
    opponentScore: room.scores[opps[0]],
    standings,
    lobby: phase === "lobby" ? lobbySnapshot(room) : null,
    proposal,
  };
}

/** What both sides are told about an open request. */
const proposalView = ({ type, gameId, game, level, games }) => ({ type, gameId, gameName: game?.name, level, games });

/** Take a uid out of the matchmaking line; true when they stood in it. */
function dropFromQueues(uid) {
  const i = waiting.findIndex((p) => p.uid === uid);
  if (i === -1) return false;
  waiting.splice(i, 1);
  return true;
}

// =========================
//  Fair matchmaking
// =========================
const pointsOf = (user) => Number(user?.points) || 0;
/** Position on the rank ladder (an unknown rank counts as the bottom). */
const levelOf = (user) => Math.max(0, RANK_LADDER.indexOf(user?.rank));
/** Two searches can be paired: the same game, or one of them takes any game; or a series of the same length. */
const canPlay = (a, b) => (a.series || b.series
  ? a.series?.games === b.series?.games // a series only against someone who asked for one as long
  : !a.game || !b.game || a.game.id === b.game.id);

/** The opponent for `me` (a waiting entry): among the online players who can play the same game, one within
 *  RANK_REACH levels (closest points), else whoever is closest in rank, longest waiting first. Never "keep
 *  waiting". null only when nobody else is here. */
function pickOpponent(me) {
  const others = waiting.filter((p) => p.uid !== me.uid && canPlay(p, me) && socketIdOf(p.uid));
  if (others.length === 0) return null;
  const mine = levelOf(me.user);
  const steps = (p) => Math.abs(levelOf(p.user) - mine);
  const gap = (p) => Math.abs(pointsOf(p.user) - pointsOf(me.user));
  const near = others.filter((p) => steps(p) <= RANK_REACH);
  return near.length
    ? near.reduce((best, p) => (gap(p) < gap(best) ? p : best))
    : others.reduce((best, p) => (steps(p) < steps(best) ? p : best));
}

/** The game two searches play: the one that was asked for, else a random one neither just played. */
function gameFor(...uids) {
  const avoid = uids.flatMap(standin.recentGames);
  return cleanGame(randomGame({ avoid, newcomer: uids.some(standin.isNewcomer) }));
}

/** Seat two queue entries in a fresh 1v1 room and deal the first round. `challenge`: one asked the other for it. */
function createMatchRoom(entryA, entryB, { challenge = false } = {}) {
  const wanted = entryA.series ?? entryB.series;
  const run = wanted ? series.createSeries(wanted) : null;
  const asked = run ? cleanGame(gameOf(run.plan[0].id)) : entryA.game ?? entryB.game;
  const people = [entryA.uid, entryB.uid].filter((u) => !players.get(u)?.standin);
  const game = asked ?? gameFor(...people);
  const code = allocateRoomCode();
  if (code == null) {
    [entryA.uid, entryB.uid].forEach((u) => toUid(u, "matchError", { message: "Servers are busy. Please try again." }));
    return false;
  }
  const room = makeRoom(code, game.id, game, [entryA.uid, entryB.uid]);
  // A level one of them came with (the home page's Play 1v1 is always easy), else a random one.
  room.level = run?.plan[0].level ?? entryA.level ?? entryB.level ?? randomLevel();
  room.randomFor = run ? [] : [entryA, entryB].filter((e) => !e.game).map((e) => e.uid);
  room.series = run;
  rooms.set(code, room);
  people.forEach((u) => { dropChallenges(u); standin.noteGame(u, game.id); }); // noted now: closed before it is dealt, it is not the next one either
  [entryA.uid, entryB.uid].forEach((u) => {
    const p = players.get(u);
    if (p) p.roomCode = code;
    io.sockets.sockets.get(socketIdOf(u))?.join(code);
    const sock = io.sockets.sockets.get(socketIdOf(u));
    if (sock?._findTimeout) clearTimeout(sock._findTimeout);
  });

  const [host, guest] = [entryA.uid, entryB.uid];
  toUid(host, "matchFound", {
    code, role: "host", roomType: "match", roomSize: 2,
    you: publicUser(players.get(host)?.user, host),
    opponent: publicUser(players.get(guest)?.user, host),
    opponents: [publicUser(players.get(guest)?.user, host)], game, level: levelOfRoom(room), random: room.randomFor.includes(host),
    series: seriesView(room, host), challenge,
  });
  toUid(guest, "matchFound", {
    code, role: "guest", roomType: "match", roomSize: 2,
    you: publicUser(players.get(guest)?.user, guest),
    opponent: publicUser(players.get(host)?.user, guest),
    opponents: [publicUser(players.get(host)?.user, guest)], game, level: levelOfRoom(room), random: room.randomFor.includes(guest),
    series: seriesView(room, guest), challenge,
  });
  console.log(`Match ${code} (${game.id})`);

  // Pre-load the first round during the VS intro.
  dealRound(room);
  return true;
}

// =========================
//  Challenges between friends
// =========================
// Every page of a signed-in player listens in this room, also one that only watches (identify's `watch`).
const pagesOf = (uid) => `pages:${uid}`;
const toPages = (uid, event, payload) => io.to(pagesOf(uid)).emit(event, payload);
const isHere = (uid) => Boolean(io.sockets.adapter.rooms.get(pagesOf(uid))?.size);
const isBusy = (uid) => rooms.has(players.get(uid)?.roomCode);
const challengesOf = (uid, side) => [...challenges.values()].filter((c) => c[side] === uid);
const challengeView = (c) => ({
  id: c.id, gameName: c.game?.name ?? null, games: c.series?.games ?? null, level: c.series?.level ?? c.level ?? null, inMs: Math.max(0, c.until - Date.now()),
});
const receivedView = (c) => ({ ...challengeView(c), from: publicUser(c.fromUser) });
const sentView = (c) => ({ ...challengeView(c), to: { id: c.to, username: c.toName } });

/** Over: it leaves the friend's pages, and `reason` (declined | expired | busy) tells the sender why; null = no word. */
function closeChallenge(c, reason) {
  clearTimeout(c.timer);
  challenges.delete(c.id);
  toPages(c.to, "challengeClosed", { id: c.id });
  toUid(c.from, "challengeEnded", { id: c.id, reason, name: c.toName });
}

/** `uid` sits down in a room: what they asked for, or were asked for, no longer stands. */
function dropChallenges(uid) {
  challengesOf(uid, "from").forEach((c) => closeChallenge(c, null));
  challengesOf(uid, "to").forEach((c) => closeChallenge(c, "busy"));
}

const challengeWindows = new Map(); // uid, or "uid>friend" -> challenges sent lately

/** Tell everyone still waiting where they stand in the line for their game. */
function broadcastQueueState() {
  for (const entry of waiting) toUid(entry.uid, "searching", queueState(entry));
}
function queueState(entry) {
  const line = waiting.filter((p) => canPlay(p, entry));
  return { inQueue: line.length, position: line.indexOf(entry) + 1 };
}

// Longest-waiting first, pair everyone who still can be (findMatch pairs on arrival; this catches players who were
// offline at that moment and are back). One cheap sweep.
setInterval(() => {
  let paired = false;
  for (const entry of [...waiting]) {
    if (!waiting.includes(entry) || !socketIdOf(entry.uid)) continue;
    const other = pickOpponent(entry);
    if (!other) continue;
    dropFromQueues(entry.uid);
    dropFromQueues(other.uid);
    createMatchRoom(entry, other);
    paired = true;
  }
  if (paired) broadcastQueueState();
}, MATCH_SWEEP_MS).unref();

/** Nobody came: Guest9917 plays `entry`. False when it may not (switched off, a limit): the search goes on. */
const standinWindows = new Map(); // uid or address -> seats taken lately
function seatStandin(entry) {
  if (!STANDIN_ON || (entry.game && !gameOf(entry.game.id))) return false;
  const live = [...rooms.values()].filter((room) => room.members.some((m) => players.get(m)?.standin)).length;
  if (live >= STANDIN_MAX_LIVE) return false;
  if (overLimit(standinWindows, entry.uid, STANDIN_WINDOW_MS, STANDIN_MAX_PER_PLAYER)) return false;
  if (overLimit(standinWindows, `address:${players.get(entry.uid)?.address}`, STANDIN_WINDOW_MS, STANDIN_MAX_PER_ADDRESS)) return false;
  const { uid, player } = standin.newPlayer();
  players.set(uid, player);
  if (createMatchRoom(entry, { uid, user: player.user, game: entry.game, series: entry.series })) return true;
  players.delete(uid);
  return false;
}

/** A series as a player asked for it, or null. */
function cleanSeries(v) {
  const level = v?.level === "random" ? "random" : cleanLevel(v?.level);
  return level && series.LENGTHS.includes(v.games) ? { games: v.games, level } : null;
}

/** Fixed-window rate limit: true once `tries` exceeds `max` within `windowMs` for this key. */
function overLimit(map, key, windowMs, max) {
  const now = Date.now();
  let w = map.get(key);
  if (!w || now - w.start > windowMs) {
    w = { start: now, tries: 0 };
    map.set(key, w);
  }
  return ++w.tries > max;
}

// Join attempts per player (not per socket: reconnecting used to reset the count), so room
// codes can't be brute-forced. Stale windows are pruned by the sweep below.
const joinWindows = new Map();
// A guest can make a new uid for free, so guests also share a count per address.
const joinThrottled = (uid) => overLimit(joinWindows, uid, JOIN_WINDOW_MS, JOIN_MAX_TRIES)
  || (guests.isGuestUid(uid) && overLimit(joinWindows, `address:${players.get(uid)?.address}`, JOIN_WINDOW_MS, GUEST_JOIN_MAX_TRIES));
const nameWindows = new Map(); // address -> guest name checks (guests.checkName)
setInterval(() => {
  const now = Date.now();
  for (const [key, w] of standinWindows) if (now - w.start > STANDIN_WINDOW_MS) standinWindows.delete(key);
  for (const [key, w] of challengeWindows) if (now - w.start > CHALLENGE_WINDOW_MS) challengeWindows.delete(key);
  for (const [uid, w] of joinWindows) if (now - w.start > JOIN_WINDOW_MS) joinWindows.delete(uid);
  for (const [address, w] of nameWindows) if (now - w.start > GUEST_NAME_WINDOW_MS) nameWindows.delete(address);
  for (const [uid, at] of awayRemoved) if (now - at > AWAY_NOTICE_MS) awayRemoved.delete(uid);
  for (const [uid, notes] of seatHistory) {
    for (const [code, note] of notes) if (now - note.at > AWAY_NOTICE_MS) notes.delete(code);
    if (notes.size === 0) seatHistory.delete(uid);
  }
}, 60000).unref();

/** Whether another guest from `address` would be one too many. */
function guestsFull(address) {
  let all = 0;
  let here = 0;
  for (const [uid, p] of players) {
    if (!guests.isGuestUid(uid) || p.standin) continue;
    all += 1;
    if (p.address === address) here += 1;
  }
  return all >= GUEST_LIVE_MAX || here >= GUEST_LIVE_PER_ADDRESS;
}

/** A guest's name is theirs to change between games: not while searching, nor while a game or a series is on. */
function guestNameLocked(uid) {
  const room = rooms.get(players.get(uid)?.roomCode);
  if (room) return room.phase !== "lobby" && !(room.phase === "results" && (!room.series || room.series.done));
  return waiting.some((p) => p.uid === uid);
}

/** Who is this guest? The same verdict shape as identity.verifyToken, plus `nameError` when the name they
 *  asked for was refused (they are then known by the name they had, or a default one). */
async function verifyGuest({ key, name, points }, address) {
  if (!guests.GUESTS_ON) return { ok: false, code: "guests_off", message: "Log in to play online." };
  const uid = guests.guestUid(key);
  if (!uid) return { ok: false, code: "invalid_guest", message: "Couldn't start guest play. Reload the page and try again." };
  if (!players.has(uid) && guestsFull(address)) {
    return { ok: false, code: "guest_limit", message: "Too many guests are playing right now. Log in, or try again soon." };
  }
  let nameError = null;
  if (typeof name !== "string" || name !== players.get(uid)?.user.username) {
    const allowCall = () => !overLimit(nameWindows, address, GUEST_NAME_WINDOW_MS, GUEST_NAME_MAX_TRIES);
    // As it was when they asked: a next game that starts during the check doesn't undo a name chosen before it.
    const locked = guestNameLocked(uid);
    const verdict = await guests.checkName(name, { allowCall });
    if (!verdict.ok) nameError = verdict.message;
    else if (locked) nameError = "You can change your name once the game is over.";
  }
  const username = nameError ? players.get(uid)?.user.username ?? guests.defaultName() : name;
  return { ok: true, nameError, user: { id: uid, guest: true, username, photo_version: 0, rank: null, points: null, shownPoints: guests.cleanPoints(points) ?? players.get(uid)?.user.shownPoints ?? null } };
}

/** `byUid` says yes to the open request; when everyone has, the room restarts with it. */
function registerAccept(room, byUid) {
  const prop = room.proposal;
  if (!prop || prop.fromUid === byUid) return;
  prop.accepted.add(byUid);
  if (prop.accepted.size < room.members.length - 1) {
    // Still waiting on someone — tell the rest who's in.
    room.members.forEach((u) => {
      if (u !== byUid) toUid(u, "proposalProgress", { id: publicIdOf(byUid, u), username: nameOf(byUid), accepted: prop.accepted.size, needed: room.members.length - 1 });
    });
    return;
  }
  const random = prop.type === "random";
  if (prop.type !== "again") room.randomFor = random ? [...room.members] : [];
  if (prop.type === "series") {
    room.series = series.createSeries(prop);
    playSeriesGame(room);
    return;
  }
  // A random game is drawn now, so neither player knows it before the other has said yes.
  // Its level is random too, so nobody picks one.
  if (random) room.level = randomLevel();
  // Play again is the same game on the same level, at once (owner, 2026-12-30: the same settings again). Only a
  // changed game opens the level choice.
  restartRound(room, random ? gameFor(...peopleIn(room)) : prop.game, prop.type,
    { pickBy: prop.type === "switch" && players.get(prop.fromUid)?.caps ? prop.fromUid : null });
}

/** A friend lobby that never fills evaporates, freeing its code for reuse. */
function armLobbyTimer(room) {
  if (room.lobbyTimer) clearTimeout(room.lobbyTimer);
  room.lobbyTimer = setTimeout(() => {
    room.members.forEach((m) =>
      toUid(m, "friendRoomCancelled", { message: "The room expired. Generate a new code to play." })
    );
    destroyRoom(room, "lobby TTL");
  }, LOBBY_TTL_MS);
}

/** Who plays the round that starts now, and which game it is. */
function noteRound(room) {
  room.played = [...room.members];
  room.recent = [...room.recent, room.gameId].slice(-6);
}

/** Set the room up for what its host chose: the series and its first game, a random game, or the one it names. */
function drawNext(room) {
  const { any, series: run, level } = room.next;
  endSeries(room);
  room.randomFor = any ? [...room.members] : [];
  if (run) {
    room.series = series.createSeries({ ...run, from: fitting(room) });
    const first = room.series.plan[0];
    room.level = first.level ?? randomLevel();
    return cleanGame(gameOf(first.id));
  }
  room.level = level ?? randomLevel();
  return any ? cleanGame(randomGame({ avoid: room.recent, from: fitting(room) })) : room.game;
}

/** A friend room's match as `uid` meets it. */
function friendMatchFor(room, uid) {
  const opps = othersOf(room, uid);
  return {
    code: room.code,
    role: uid === room.members[0] ? "host" : "guest",
    roomType: "friend",
    roomSize: room.members.length,
    you: publicUser(players.get(uid)?.user, uid),
    opponent: publicUser(players.get(opps[0])?.user, uid),           // legacy 1v1 shape
    opponents: opps.map((m) => publicUser(players.get(m)?.user, uid)),
    game: room.game, level: levelOfRoom(room), random: room.randomFor.includes(uid), series: seriesView(room, uid),
  };
}

/** The host started the room — flip it into a live match (same flow as matchmaking). */
function startFriendMatch(room) {
  if (room.lobbyTimer) {
    clearTimeout(room.lobbyTimer);
    room.lobbyTimer = null;
  }
  room.game = drawNext(room);
  room.gameId = room.game.id;
  room.phase = "intro";
  noteRound(room);
  room.members.forEach((uid) => toUid(uid, "matchFound", friendMatchFor(room, uid)));
  console.log(`Friend match ${room.code}: ${room.members.length} players (${room.gameId})`);
  dealRound(room);
}

/** Why this room can't play what its host asked for right now, or null. */
function planProblem(room) {
  const { min, max } = castOf(room);
  const seated = room.members.length;
  if (seated < min) return `Need at least ${min} players to start.`;
  if (seated > max) return `${room.game.name} is for ${max} players; ${seated} are seated.`;
  // A page from before series would show one wrong, or not at all.
  if ((room.next.any || room.next.series) && !room.members.every((m) => players.get(m)?.caps)) return "A player's page is out of date. Ask everyone to reload it.";
  return null;
}

// =========================
//  Socket logic
// =========================
// The test site only (docs/TEST_SITE.md): Vercel ends a connection after 300 s, and when it does, the instance goes
// with it and every room in its memory. Closed by us a little earlier, the instance lives on, the page reconnects
// within 2 s and its match goes on (measured 2026-12-31). 0 = never, as on Railway.
const CONNECTION_MAX_MS = Number(process.env.CONNECTION_MAX_MS) || (process.env.VERCEL ? 270_000 : 0);

io.on("connection", (socket) => {
  if (CONNECTION_MAX_MS) {
    const renew = setTimeout(() => socket.conn.close(), CONNECTION_MAX_MS); // not socket.disconnect(): the page would stay away
    socket.on("disconnect", () => clearTimeout(renew));
  }
  // Every client event passes through here before its handler:
  //  • a null payload becomes undefined: the handlers' `({ ... } = {})` default only covers
  //    undefined, and a throw there used to take down the process (and every live match);
  //  • a per-socket flood guard drops events past EVENT_MAX a second;
  //  • until the socket's first identify settles, other events wait (in order). socket.io-client
  //    flushes what it buffered while offline (a final score, a turn) BEFORE our identify, and
  //    the server would drop them as anonymous. A socket that never identifies: the hold times out.
  // What this server can do beyond the first version, for a site that may be newer or older than it is.
  socket.emit("relayInfo", { features: ["anyGame", "level", "series", "challenge", "rooms", "duelMoves", "guestPoints"] });
  const eventWindows = new Map();
  let held = [];
  let identSettled = false;
  const settleFirstIdentify = () => {
    if (identSettled) return;
    identSettled = true;
    clearTimeout(holdTimer);
    held.forEach((next) => next());
    held = [];
  };
  const holdTimer = setTimeout(settleFirstIdentify, IDENTIFY_HOLD_MS);
  // Only sockets that never even tried to identify: one whose identify failed (Django briefly down)
  // keeps its connection, so the player's next action can identify again.
  const anonTimer = setTimeout(() => { if (!socket.uid && !socket._identifySeq) socket.disconnect(true); }, ANON_IDLE_MS);
  socket.use((packet, next) => {
    if (packet[1] === null) packet[1] = undefined;
    if (overLimit(eventWindows, "all", EVENT_WINDOW_MS, EVENT_MAX)) return;
    if (identSettled || packet[0] === "identify") return next();
    held.push(next);
  });

  // --- Identity (sent on every (re)connect and before every gated action) ---
  // The client sends { user, token }; only the token counts. identity.js asks
  // Django's /api/me/ who it belongs to, and the player is keyed by THAT answer,
  // so nobody can claim someone else's id and a banned account is refused.
  // A token-less (old) client is not identified: keeping it would keep the
  // id-spoofing hole (docs/constraints/AUTH_CONSTRAINTS.md AUTH-8).
  // A visitor without an account sends { guest: { key, name } } instead (verifyGuest) and is answered with
  // `identified`; sending it again with another name renames them. A token always means the account: a
  // refused one never falls back to a guest.
  // The client also sends the room code its screen shows, if any; it is a hint, answered by
  // roomGone from the caller's own state, never used to look a room up.
  const identifyWindows = new Map();
  const address = guests.addressOf(socket);
  // `caps`: what the site's version can show ("series"); a request it could not show is refused (propose).
  // `watch`: a page that only wants to hear about challenges. It never becomes the player's active page, so it takes
  // no match away from another tab; a later identify without it does.
  // `left`: the match this page last closed. Its own leaveMatch may never have arrived (a phone's dead connection):
  // that match ends now instead of being resumed.
  socket.on("identify", ({ token, guest, code, caps, watch, left } = {}) => {
    if (overLimit(identifyWindows, "all", IDENTIFY_WINDOW_MS, IDENTIFY_MAX_TRIES)) return;
    const seq = (socket._identifySeq || 0) + 1;
    socket._identifySeq = seq;
    const asGuest = !token && guest !== null && typeof guest === "object";
    socket.identifying = (asGuest ? verifyGuest(guest, address) : identity.verifyToken(token)).then((verdict) => {
      // A newer identify superseded this one while Django answered.
      if (socket._identifySeq !== seq || socket.disconnected) return;
      if (!verdict.ok) {
        refuseIdentity(verdict);
        return;
      }
      socket.token = asGuest ? null : token;
      listen(asGuest || !Array.isArray(caps) || !caps.includes("challenge") ? null : verdict.user.id);
      endLeft(verdict.user.id, left);
      if (watch === true && !asGuest && uidOf(socket) !== verdict.user.id) return void clearTimeout(anonTimer);
      if (asGuest) socket.emit("identified", { id: verdict.user.id, username: verdict.user.username, ...(verdict.nameError ? { nameError: verdict.nameError } : {}) });
      onIdentified(verdict.user, code, Array.isArray(caps) && caps.includes("series") ? ["series"] : null);
    }).catch((err) => console.error("identify failed:", err.message))
      .finally(settleFirstIdentify);
  });

  // A guest scored: the total their next opponent (or the next game's card) sees.
  socket.on("guestPoints", ({ points } = {}) => {
    const user = players.get(uidOf(socket))?.user;
    const shown = guests.cleanPoints(points);
    if (user?.guest && shown !== null) user.shownPoints = shown;
  });

  // This page hears about `uid`'s challenges (null: about nobody's), starting with those already open.
  function listen(uid) {
    if (socket.listensTo === uid) return;
    if (socket.listensTo) socket.leave(pagesOf(socket.listensTo));
    socket.listensTo = uid;
    if (!uid) return;
    socket.join(pagesOf(uid));
    challengesOf(uid, "to").forEach((c) => socket.emit("challengeReceived", receivedView(c)));
    // Back after a reload: the challenge they sent is still open. Not on a second tab beside the one that sent it.
    if (!socketIdOf(uid)) challengesOf(uid, "from").forEach((c) => socket.emit("challengeSent", sentView(c)));
  }

  // Gated actions: wait for any in-flight identify, then re-check the token
  // (cached ~60 s in identity.js), so a ban takes effect before the next match.
  async function verifiedUid() {
    if (socket.identifying) await socket.identifying;
    if (guests.isGuestUid(socket.uid)) return socket.disconnected ? null : uidOf(socket);
    if (!socket.uid || !socket.token) return null;
    const verdict = await identity.verifyToken(socket.token);
    if (!verdict.ok) {
      refuseIdentity(verdict);
      return null;
    }
    return socket.disconnected ? null : uidOf(socket);
  }

  // A refused identify: tell the client why. A banned account is disconnected
  // outright (its seat, if any, then goes through the normal disconnect path).
  function refuseIdentity(verdict) {
    socket.emit("identifyError", { code: verdict.code, message: verdict.message });
    if (verdict.code === "account_banned") {
      socket.token = null;
      socket.disconnect(true);
    }
  }

  // A room-scoped event, or an identify that names a room (onIdentified: a player who only waits
  // sends nothing else), for a room this player does not sit in. Rooms live in memory, so after a
  // relay restart every live screen names a room this process never held; a player removed while
  // away names one that no longer seats them. Answer roomLeft, which the client already turns into
  // "back to idle" (lobby) or the ended screen (match), instead of a bare return that left them on a
  // dead screen. The answer comes from the caller's own state only (seatHistory), never from
  // whether the code is a live room: otherwise a stranger could probe codes here, past joinFriendRoom's
  // rate limit, and learn which friend rooms exist. Silent for a junk code, a player seated in a live
  // room (a stale event from an old screen) and a room the player left (they were told already).
  function roomGone(uid, code) {
    const n = Number(code);
    if (!uid || !Number.isInteger(n) || n <= 0) return;
    if (rooms.get(players.get(uid)?.roomCode)?.members.includes(uid)) return;
    const note = seatNote(uid, n);
    if (note === "away") socket.emit("roomLeft", { message: AWAY_MESSAGE });
    else if (note !== "left") socket.emit("roomLeft", { message: GONE_MESSAGE });
  }

  function endLeft(uid, left) {
    const room = left != null && players.get(uid)?.roomCode === left ? rooms.get(left) : null;
    if (room?.members.includes(uid)) removeMember(room, uid, "a player left");
  }

  // Verified: key the player by the server's payload (minus the email, which
  // the relay never needs), then run the resume logic.
  function onIdentified(serverUser, code, caps) {
    const { email: _email, ...user } = serverUser;
    const uid = user.id;
    // A guest who logged in (or a player who logged out) on this connection is someone else now: the old
    // player leaves for good, or their seat would stay "online" with nobody behind it.
    const old = uidOf(socket);
    if (old && old !== uid) {
      dropFromQueues(old);
      if (socket._findTimeout) clearTimeout(socket._findTimeout);
      const seat = rooms.get(players.get(old).roomCode);
      if (seat?.members.includes(old)) removeMember(seat, old, "logged in or out");
      players.delete(old);
    }
    socket.uid = uid;
    clearTimeout(anonTimer);
    const prev = players.get(uid);
    players.set(uid, { socketId: socket.id, user, roomCode: prev?.roomCode ?? null, address, caps });
    // The same socket identifying again (token refresh, profile change) is not a reconnect:
    // resuming would reset the player's round and tell the opponent "X reconnected".
    if (prev?.socketId === socket.id) {
      const lobby = rooms.get(prev.roomCode);
      if (lobby?.phase === "lobby" && prev.user.username !== user.username) {
        const snap = lobbySnapshot(lobby);
        lobby.members.forEach((m) => toUid(m, "friendLobbyUpdate", snap));
      } else if (lobby && prev.user.username !== user.username) {
        tellNewcomers(lobby);
        othersOf(lobby, uid).forEach((m) => toUid(m, "opponentRenamed", { id: publicIdOf(uid, m), username: user.username }));
      }
      return;
    }

    // Reconnecting into a live room? Rejoin and resume.
    const room = prev?.roomCode ? rooms.get(prev.roomCode) : null;
    const away = awayRemoved.has(uid);
    awayRemoved.delete(uid);
    if (room?.members.includes(uid)) {
      if (room.graceTimers[uid]) {
        clearTimeout(room.graceTimers[uid]);
        delete room.graceTimers[uid];
      }
      socket.join(room.code);
      // After the events held for this identify have run (settleFirstIdentify releases them on
      // the next ticks), so a final score sent while offline is already in the snapshot.
      setImmediate(() => {
        if (socket.disconnected || !rooms.has(room.code)) return;
        socket.emit("resumeMatch", snapshotFor(room, uid));
        // Turn games carry live state outside the resume snapshot — re-push it.
        if (room.turn) turnGames.resumeFor(room, uid, turnHelpers);
      });
      if (room.phase === "lobby") {
        const snap = lobbySnapshot(room);
        othersOf(room, uid).forEach((m) => toUid(m, "friendLobbyUpdate", snap));
      } else {
        othersOf(room, uid).forEach((m) => toUid(m, "opponentReconnected", { id: publicIdOf(uid, m), username: nameOf(uid) }));
      }
      console.log(`Room ${room.code}: player resumed (${room.phase})`);
    } else if (away || prev?.roomCode) {
      // Removed while away (the grace window ran out, so the player record went with it), or the
      // room it names no longer seats them: end the client's room screen instead of leaving it stuck.
      players.get(uid).roomCode = null;
      socket.emit("roomLeft", { message: AWAY_MESSAGE });
    } else {
      roomGone(uid, code);
    }
  }

  // --- Matchmaking ---
  // Paired on arrival: a player within RANK_REACH levels if one is waiting, else anyone waiting
  // (pickOpponent). `any: true` instead of a game: whatever game the other one wants, or a random one.
  // `series` ({ games, level }): a series, against someone looking for one as long.
  // `level` with a game: the match is on it, also for an opponent who asked for none.
  // Nobody there: Guest9917 sits down after STANDIN_WAIT_MS (seatStandin), or, when it may not, the search
  // waits up to MATCH_TIMEOUT_MS.
  socket.on("findMatch", async ({ game: sent, any, level, series: run } = {}) => {
    const uid = await verifiedUid();
    if (!uid) {
      socket.emit("matchError", { message: "You need to be signed in to play online." });
      return;
    }
    const wanted = cleanSeries(run);
    const game = any === true || wanted ? null : cleanGame(sent);
    if (!game && !wanted && any !== true) {
      socket.emit("matchError", { message: "That game can't be played online." });
      return;
    }
    // Guard against double-queueing / queueing while already in a room.
    if (players.get(uid)?.roomCode) {
      socket.emit("matchError", { message: "You're already in a match." });
      return;
    }
    dropFromQueues(uid);
    // A previous search's timer must not fire against this fresh queue entry.
    if (socket._findTimeout) clearTimeout(socket._findTimeout);

    const me = { uid, user: players.get(uid)?.user, game, series: wanted, level: game && cleanLevel(level), since: Date.now() };
    const other = pickOpponent(me);
    if (other && createMatchRoom(other, me)) {
      dropFromQueues(other.uid);
      broadcastQueueState();
      return;
    }

    waiting.push(me);
    socket.emit("searching", queueState(me));
    const giveUp = () => {
      if (dropFromQueues(uid)) toUid(uid, "noOpponent", { game });
    };
    const wait = standin.recentGames(uid).length ? STANDIN_AGAIN_WAIT_MS : STANDIN_WAIT_MS;
    socket._findTimeout = setTimeout(() => {
      if (!waiting.includes(me) || uidOf(socket) !== uid) return;
      if (seatStandin(me)) dropFromQueues(uid);
      else socket._findTimeout = setTimeout(giveUp, MATCH_TIMEOUT_MS - wait);
    }, wait);
    console.log(`Queued for ${wanted ? `a series of ${wanted.games}` : game?.id ?? "any game"} (${waiting.length} waiting)`);
  });

  socket.on("cancelFind", () => {
    const uid = uidOf(socket);
    if (uid) dropFromQueues(uid);
    if (socket._findTimeout) clearTimeout(socket._findTimeout);
  });

  // --- Challenging a friend: a 1v1 (or a series) they are asked for on whatever page they are ---
  // Accepted, it is an ordinary 1v1 room: it pays points and goes on like one. Only friends, only signed in.
  socket.on("challengeFriend", async ({ to, game: sent, any, level, series: run } = {}) => {
    const refuse = (message) => socket.emit("challengeError", { message });
    const uid = await verifiedUid();
    if (!uid || guests.isGuestUid(uid)) return refuse("Log in to challenge a friend.");
    const wanted = cleanSeries(run);
    const game = any === true || wanted ? null : cleanGame(sent);
    if (!game && !wanted && any !== true) return refuse("That game can't be played online.");
    if (typeof to !== "string" || !to || to.length > 20 || to === uid) return refuse("You can only challenge your friends.");
    if (isBusy(uid)) return refuse("You're already in a match.");
    if (challengesOf(uid, "from").length) return refuse("You already have a challenge open.");
    if (overLimit(challengeWindows, uid, CHALLENGE_WINDOW_MS, CHALLENGE_MAX)) return refuse("That's a lot of challenges. Try again in a few minutes.");
    const friend = await friends.findFriend(socket.token, to);
    if (friend === null) return refuse("Can't check your friend list right now. Please try again.");
    if (!friend) return refuse("You can only challenge your friends.");
    // Everything below is decided at once: the answer from Django took a moment.
    if (socket.disconnected || uidOf(socket) !== uid) return;
    if (isBusy(uid) || challengesOf(uid, "from").length) return refuse("You already have a challenge open.");
    if (challengesOf(to, "from").some((c) => c.to === uid)) return refuse("They already challenged you. Answer it at the top of the page.");
    if (!isHere(to)) return refuse("Your friend isn't online right now. Send a room link instead.");
    if (isBusy(to)) return refuse("Your friend is in a match right now.");
    if (overLimit(challengeWindows, `${uid}>${to}`, CHALLENGE_WINDOW_MS, CHALLENGE_MAX_PER_FRIEND)) {
      return refuse("You've challenged this friend a few times already. Try again in a few minutes.");
    }
    const c = {
      id: crypto.randomUUID(), from: uid, to, fromUser: players.get(uid).user, game, series: wanted, level: game && hasLevels(game.id) ? cleanLevel(level) : null, until: Date.now() + CHALLENGE_MS,
      toName: friend.username,
    };
    c.timer = setTimeout(() => closeChallenge(c, "expired"), CHALLENGE_MS);
    challenges.set(c.id, c);
    toPages(to, "challengeReceived", receivedView(c));
    socket.emit("challengeSent", sentView(c));
  });

  // The sender takes it back.
  socket.on("cancelChallenge", ({ id } = {}) => {
    const c = challenges.get(id);
    if (c && c.from === uidOf(socket)) closeChallenge(c, null);
  });

  // Any page of the friend may decline. Accepting needs the page that will play: the client identifies in full first.
  socket.on("answerChallenge", async ({ id, accept } = {}) => {
    const open = challenges.get(id);
    if (accept !== true) {
      if (open && open.to === socket.listensTo) closeChallenge(open, "declined");
      return;
    }
    const uid = await verifiedUid();
    const c = challenges.get(id);
    if (!uid || !c || c.to !== uid) return void socket.emit("challengeError", { message: "That challenge is no longer open." });
    if (isBusy(uid)) return void socket.emit("challengeError", { message: "You're already in a match." });
    if (!socketIdOf(c.from) || isBusy(c.from)) {
      closeChallenge(c, null);
      return void socket.emit("challengeError", { message: `${c.fromUser.username} is no longer here.` });
    }
    closeChallenge(c, null);
    challengeWindows.delete(`${c.from}>${uid}`); // welcome: only the ones nobody took count
    const seat = (who) => {
      dropFromQueues(who);
      return { uid: who, user: players.get(who).user, game: c.game, series: c.series, level: c.level };
    };
    createMatchRoom(seat(c.from), seat(uid), { challenge: true });
    broadcastQueueState();
  });

  // Which of my friends can be challenged now: { online: [ids], busy: [ids] }.
  socket.on("friendsOnline", async (_ask, reply) => {
    if (typeof reply !== "function") return;
    const uid = await verifiedUid();
    const ids = uid && !guests.isGuestUid(uid) ? await friends.friendIds(uid, socket.token) : null;
    const here = (ids ?? []).filter(isHere);
    reply(ids && { online: here, busy: here.filter(isBusy) });
  });

  // --- Friend rooms (private share-code lobbies for 2-4 players; the host starts the game) ---
  socket.on("createFriendRoom", async ({ game: sent, size, open, ...plan } = {}) => {
    const uid = await verifiedUid();
    if (!uid) {
      socket.emit("friendError", { message: "You need to be signed in to create a room." });
      return;
    }
    const game = cleanGame(sent);
    if (!game) {
      socket.emit("friendError", { message: "That game can't be played online." });
      return;
    }
    if (players.get(uid)?.roomCode) {
      socket.emit("friendError", { message: "You're already in a room." });
      return;
    }
    dropFromQueues(uid);
    if (socket._findTimeout) clearTimeout(socket._findTimeout);
    const code = allocateRoomCode();
    if (code == null) {
      socket.emit("friendError", { message: "Servers are busy. Please try again in a moment." });
      return;
    }
    const room = makeRoom(code, game.id, game, [uid], "friend", size);
    room.next = cleanPlan(plan);
    room.open = open === true;
    room.capacity = fitRoom(room);
    rooms.set(code, room);
    dropChallenges(uid);
    const p = players.get(uid);
    if (p) p.roomCode = code;
    socket.join(code);
    armLobbyTimer(room);
    socket.emit("friendRoomCreated", lobbySnapshot(room));
    console.log(`Friend room ${code} created (${game.id})`);
  });

  socket.on("joinFriendRoom", async ({ code } = {}) => {
    const uid = await verifiedUid();
    if (!uid) {
      socket.emit("friendJoinError", { message: "You need to be signed in to join a room." });
      return;
    }
    if (joinThrottled(uid)) {
      socket.emit("friendJoinError", { message: "Too many attempts. Wait a few seconds and try again." });
      return;
    }
    const numeric = Number(String(code).trim());
    const room = Number.isInteger(numeric) ? rooms.get(numeric) : null;
    if (!room || room.type !== "friend") {
      socket.emit("friendJoinError", { message: "No room found for that code." });
      return;
    }
    if (players.get(uid)?.roomCode) {
      socket.emit("friendJoinError", {
        message: room.members.includes(uid) ? "You're already in this room." : "You're already in a room.",
      });
      return;
    }
    // Between two games there is room for more; a series is played by who started it.
    const between = room.phase === "results" && !(room.series && !room.series.done);
    if (room.phase !== "lobby" && !between) {
      socket.emit("friendJoinError", { message: "That match has already started." });
      return;
    }
    if (room.members.length >= (between && room.open ? turnGames.roomConfigFor(null).max : room.capacity)) {
      socket.emit("friendJoinError", { message: "That room is already full." });
      return;
    }
    dropFromQueues(uid);
    if (socket._findTimeout) clearTimeout(socket._findTimeout);
    dropChallenges(uid);
    room.members.push(uid);
    room.scores[uid] = null;
    room.times[uid] = null;
    const p = players.get(uid);
    if (p) p.roomCode = room.code;
    socket.join(room.code);
    if (!between) armLobbyTimer(room); // joining is activity — give the lobby a fresh TTL
    console.log(`Friend room ${room.code}: ${room.members.length}/${room.capacity} joined`);
    // A full room waits for the host to start it (startRoomNow); nothing starts by itself.
    const snap = lobbySnapshot(room);
    socket.emit("friendRoomJoined", snap);
    const late = newcomersOf(room);
    othersOf(room, uid).forEach((m) => (between && !late.includes(m)
      ? toUid(m, "memberJoined", { player: publicUser(players.get(uid)?.user, m), message: `${nameOf(uid)} joined the room.` })
      : toUid(m, "friendLobbyUpdate", snap)));
  });

  // Host-only: what the room will play (lobby phase only): a game, a random one (`any`) or a series.
  socket.on("changeFriendGame", ({ code, game: sent, ...asked } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    const plan = cleanPlan(asked);
    const game = plan.any || plan.series ? room?.game : cleanGame(sent);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.type !== "friend" || room.phase !== "lobby") return;
    if (!uid || room.members[0] !== uid || !game) return;
    // A game with a smaller cast than the seated players would strand someone: refuse it.
    const { max } = castOf({ gameId: game.id, next: plan });
    if (room.members.length > max) {
      socket.emit("friendError", { message: `${game.name} is for ${max} players; ${room.members.length} are seated.` });
      return;
    }
    room.gameId = game.id;
    room.game = game;
    room.next = plan;
    // The size follows the new game's bounds, never shrinking below who is already seated.
    room.capacity = fitRoom(room);
    const snap = lobbySnapshot(room);
    room.members.forEach((m) => toUid(m, "friendLobbyUpdate", snap));
    console.log(`Friend room ${room.code} game -> ${game.id}`);
  });

  // Host-only (lobby): how many players the room is for, within the game's bounds and never below
  // who is already seated.
  socket.on("setRoomSize", ({ code, size } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.type !== "friend" || room.phase !== "lobby") return;
    if (!uid || room.members[0] !== uid) return;
    room.open = false;
    room.capacity = clampRoomSize(room.next.any || room.next.series ? null : room.gameId, size, room.members.length);
    const snap = lobbySnapshot(room);
    room.members.forEach((m) => toUid(m, "friendLobbyUpdate", snap));
  });

  // Host-only: start the room once at least `min` players are seated and everyone is online.
  socket.on("startRoomNow", ({ code } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.type !== "friend" || room.phase !== "lobby") return;
    if (!uid || room.members[0] !== uid) return;
    // Start / Stop / Start loops re-deal (and may re-fetch) a round each time, like restartRoom.
    if (Date.now() - Math.max(room.restartedAt || 0, room.dealtAt || 0) < RESTART_MIN_MS) {
      socket.emit("friendError", { message: "Wait a moment before starting another game." });
      return;
    }
    const problem = planProblem(room);
    if (problem) {
      socket.emit("friendError", { message: problem });
      return;
    }
    if (!room.members.every((m) => socketIdOf(m))) {
      socket.emit("friendError", { message: "Wait for everyone to reconnect before starting." });
      return;
    }
    startFriendMatch(room);
  });

  // Host-only: end the current match for everyone and return the room to its lobby.
  socket.on("stopMatch", ({ code } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.type !== "friend" || room.phase === "lobby") return;
    if (!uid || room.members[0] !== uid) return;
    // From the results the round already finished: nothing was "ended".
    backToLobby(room, room.phase === "results" ? "The host went back to the lobby." : "The host ended the match.", uid);
    console.log(`Room ${room.code}: host stopped the match`);
  });

  // Host-only, after a round or in the middle of one: play the same game again, or a different one,
  // for everyone at once (no handshake). Mid-round, the live round is simply dropped: nothing is
  // scored (friend rooms credit nothing anyway), and dealRound's new generation, cleared turn timer
  // and reset scores keep anything from it (a loading deal, a turn timer, a late score) out.
  // `any` and `series`: a random game or a series next; `game` alone: that game, its level picked by the host while the
  // players' cards show (LEVEL_PICK_MS); nothing: the same game again, on the level it had.
  socket.on("restartRoom", ({ code, game: sent, ...asked } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.type !== "friend" || room.phase === "lobby") return;
    if (!uid || room.members[0] !== uid) return;
    if (Date.now() - Math.max(room.restartedAt || 0, room.dealtAt || 0) < RESTART_MIN_MS) {
      socket.emit("friendError", { message: "Wait a moment before starting another game." });
      return;
    }
    const plan = cleanPlan(asked);
    const drawn = plan.any || Boolean(plan.series);
    let gameObj = sent && !drawn ? cleanGame(sent) : room.game;
    if (!gameObj) {
      socket.emit("friendError", { message: "That game can't be played online." });
      return;
    }
    const { min, max } = castOf({ gameId: gameObj.id, next: plan });
    if (drawn && planProblem({ ...room, next: plan })) {
      socket.emit("friendError", { message: planProblem({ ...room, next: plan }) });
      return;
    }
    if (room.members.length < min) {
      socket.emit("friendError", { message: `${gameObj.name} needs at least ${min} players; ${room.members.length} are seated.` });
      return;
    }
    if (room.members.length > max) {
      socket.emit("friendError", { message: `${gameObj.name} is for ${max} players; ${room.members.length} are seated.` });
      return;
    }
    const midRound = room.phase !== "results";
    const sameGame = !drawn && gameObj.id === room.gameId;
    room.next = !drawn && !sent ? { ...NO_PLAN, level: levelOfRoom(room) } : plan;
    room.game = gameObj;
    gameObj = drawNext(room);
    // The size follows the new game's bounds (as changeFriendGame does), so the lobby this room
    // returns to never holds more seats than its game can start with.
    room.gameId = gameObj.id;
    room.capacity = fitRoom(room);
    if (midRound) room.switchedAt = Date.now();
    const notice = !midRound ? null
      : sameGame ? "The host restarted the game." : plan.series ? "The host started a series." : `The host switched to ${gameObj.name}.`;
    restartRound(room, gameObj, midRound ? "host, mid-round" : "host", { notice, pickBy: sent && !drawn && !plan.level && players.get(uid)?.caps ? uid : null });
  });

  // --- Turn-based game actions (tictactoe / imposter) ---
  // The client emits turnAction; turnGames validates it against the authoritative
  // room state and broadcasts the resulting turnState (per-uid redaction inside).
  socket.on("turnAction", ({ code, action } = {}) => {
    const room = rooms.get(Number(code));
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (!room.turn) return;
    if (!action || typeof action !== "object") return;
    turnGames.handleAction(room, uid, action, turnHelpers);
  });

  // --- Score submission ---
  socket.on("submitScore", ({ code, score, elapsedMs } = {}) => {
    const uid = uidOf(socket);
    if (!uid) return;
    const room = rooms.get(code);
    if (!room || !room.members.includes(uid)) {
      // The match is gone (the server restarted, or it was closed), or it no longer seats this
      // player (removed after the grace window): end the client's "Waiting for…" screen instead of
      // leaving it there forever. Not while they sit in another live room (a stale score). As in
      // roomGone, the answer reads the caller's own seat history, never whether the code is live.
      if (!rooms.get(players.get(uid)?.roomCode)?.members.includes(uid)) {
        if (seatNote(uid, Number(code)) === "away") socket.emit("roomLeft", { message: AWAY_MESSAGE });
        else socket.emit("opponentLeft", { message: "This match is no longer running." });
      }
      return;
    }
    // Only a dealt round takes scores (not a lobby, the intro, or a turn game's own scoring).
    if ((room.phase !== "playing" && room.phase !== "waiting") || room.turn) return;
    if (room.scores[uid] != null) return; // ignore duplicate submissions
    // A score sent for the round the host just switched away from (in flight while the new one dealt).
    if (Date.now() - (room.switchedAt || 0) < SWITCH_STALE_MS) return;

    let points = Math.min(Math.max(Math.floor(Number(score) || 0), 0), MAX_SCORE);
    // A positive score sooner after the round reached the players than anyone can finish this game
    // (MIN_FINISH_MS) is refused: it counts as 0, so the round still settles and nothing is credited.
    const sinceRound = Date.now() - (room.roundAt || room.dealtAt || 0);
    if (points > 0 && sinceRound < minFinishMs(room.gameId)) {
      console.warn(`Room ${room.code}: ${room.gameId} score ${points} ${sinceRound} ms after the round (floor ${minFinishMs(room.gameId)} ms) counted as 0`);
      points = 0;
    }
    // Play time breaks equal-score ties (fastest wins); junk values count as slowest. A claimed
    // time can't undercut the real time since the deal (minus the intro), so 0 ms can't win ties.
    const ms = Number(elapsedMs);
    const floor = Math.max(0, Date.now() - (room.dealtAt || 0) - INTRO_ALLOWANCE_MS);
    recordScore(room, uid, points, Number.isFinite(ms) && ms >= 0 ? Math.max(ms, floor) : null);
  });

  // --- Optional progress relay (drives the "opponent still playing" indicator) ---
  socket.on("reportProgress", ({ code, round, total } = {}) => {
    const room = rooms.get(code);
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    const int = (v) => Math.min(Math.max(Math.floor(Number(v)) || 0, 0), 1000);
    othersOf(room, uid).forEach((m) => toUid(m, "opponentProgress", { id: publicIdOf(uid, m), username: nameOf(uid), round: int(round), total: int(total) }));
  });

  // --- Play-again / switch-game proposals ---
  // One member proposes; every OTHER member must accept before the room restarts
  // (for a 1v1 room that's the single opponent, for a friend room both friends).
  // `games` and `level` are a series' length and level; any other game's level is set once it is agreed (setLevel).
  const propose = (type, code, { game, level: asked, games } = {}) => {
    const room = rooms.get(code);
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    // A lobby starts through startRoomNow (which enforces the game's minimum players).
    if (room.phase === "lobby") return;
    // Friend rooms are run by their host (restartRoom); the handshake is for random 1v1 rooms.
    if (room.type === "friend") return;
    // A decided turn game whose result is still held (turnGames endTTT): no rematch before it is out.
    if (room.turn?.settling) return;
    if (room.series && !room.series.done) return; // the next game comes by itself
    const level = asked === "random" ? asked : cleanLevel(asked);
    if (type === "series" && !(series.LENGTHS.includes(games) && level)) return;

    // If someone else already has a proposal open, treat this as an accept.
    if (room.proposal && room.proposal.fromUid !== uid) {
      registerAccept(room, uid);
      return;
    }
    if (room.proposal) {
      socket.emit("matchError", { message: "A request is already pending." });
      return;
    }
    // Each restart re-deals (and may re-fetch) a round: two accounts looping
    // propose/accept would otherwise hammer the data sources.
    if (Date.now() - (room.restartedAt || 0) < RESTART_MIN_MS) {
      socket.emit("matchError", { message: "Wait a moment before starting another game." });
      return;
    }
    // An older page would show the newer kinds of request wrong, or not at all.
    if (!["again", "switch"].includes(type) && !room.members.every((m) => players.get(m)?.standin || players.get(m)?.caps)) {
      socket.emit("matchError", { message: "Your opponent's page is out of date for that. Play again or change the game instead." });
      return;
    }
    const gameObj = type === "switch" ? cleanGame(game) : type === "again" ? room.game : null;
    if (type === "switch" && !gameObj) return;

    room.proposal = {
      type, fromUid: uid, gameId: gameObj?.id, game: gameObj, level: level ?? undefined, games, accepted: new Set(),
      timeout: setTimeout(() => {
        clearProposal(room);
        room.members.forEach((u) => toUid(u, "proposalTimeout", {}));
      }, PROPOSAL_TIMEOUT_MS),
    };
    socket.emit("proposalPending", proposalView(room.proposal));
    othersOf(room, uid).forEach((m) => toUid(m, "proposalReceived", { ...proposalView(room.proposal), fromName: nameOf(uid) }));
  };

  socket.on("proposeAgain", ({ code } = {}) => propose("again", code));
  socket.on("proposeSwitch", ({ code, game } = {}) => propose("switch", code, { game }));
  socket.on("proposeRandom", ({ code } = {}) => propose("random", code));
  socket.on("proposeSeries", ({ code, games, level } = {}) => propose("series", code, { games, level }));

  // The player who asked for this game sets its level before it is dealt.
  socket.on("setLevel", ({ code, level } = {}) => {
    const room = rooms.get(code);
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (room.pick?.by === uid && cleanLevel(level)) {
      room.level = level;
      if (room.type === "friend") room.next = { ...room.next, level };
      room.members.forEach((m) => toUid(m, "levelChanged", { level }));
    } else {
      socket.emit("levelChanged", { level: levelOfRoom(room) }); // too late: this is what is dealt
    }
  });

  socket.on("respondProposal", ({ code, accept } = {}) => {
    const room = rooms.get(code);
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (!room.proposal) return;
    if (room.proposal.fromUid === uid) return; // can't answer your own
    if (accept) {
      registerAccept(room, uid);
    } else {
      const decliner = uid;
      clearProposal(room);
      othersOf(room, decliner).forEach((m) => toUid(m, "proposalDeclined", { id: publicIdOf(decliner, m), username: nameOf(decliner) }));
    }
  });

  socket.on("cancelProposal", ({ code } = {}) => {
    const room = rooms.get(code);
    const uid = uidOf(socket);
    if (!room?.members.includes(uid)) return roomGone(uid, code);
    if (!room.proposal || room.proposal.fromUid !== uid) return;
    clearProposal(room);
    othersOf(room, uid).forEach((m) => toUid(m, "proposalCancelled", {}));
  });

  // --- Explicit leave ---
  // A guest leaving a friend room frees their seat; a 1v1 player or the host leaving ends the
  // room for everyone (see removeMember).
  socket.on("leaveMatch", ({ code } = {}) => {
    const uid = uidOf(socket);
    // The search-cancel path funnels through here too — kill any queue timer.
    if (socket._findTimeout) clearTimeout(socket._findTimeout);
    // The named room only when it seats this player, else their own seat: a live code they don't sit
    // in must act exactly like an unknown one (roomGone's rule), or leaving would reveal it.
    const named = rooms.get(code);
    const room = named?.members.includes(uid) ? named : rooms.get(players.get(uid)?.roomCode);
    if (!room || !room.members.includes(uid)) {
      if (uid) dropFromQueues(uid);
      return;
    }
    removeMember(room, uid, "a player left");
  });

  // --- Disconnect → start the grace window ---
  socket.on("disconnect", (reason) => {
    clearTimeout(holdTimer);
    clearTimeout(anonTimer);
    held = [];
    // This socket's queue timer must not fire against a newer socket's queue entry.
    if (socket._findTimeout) clearTimeout(socket._findTimeout);
    // null when a newer socket already replaced this one: only the active socket going away
    // makes the player offline.
    const uid = uidOf(socket);
    if (!uid) return;
    console.log(`Player disconnected (${reason})`);
    dropFromQueues(uid);

    const p = players.get(uid);
    // The socket is gone: until a new one identifies as this uid, the player is offline
    // (socketIdOf -> null: toUid no-ops, snapshots show "Reconnecting", startRoomNow refuses).
    p.socketId = null;

    const room = p.roomCode ? rooms.get(p.roomCode) : null;
    if (!room) {
      players.delete(uid);
      return;
    }
    const name = nameOf(uid);
    if (room.phase === "lobby") {
      // Show the seat as offline; if they don't come back, treat it as leaving.
      const snap = lobbySnapshot(room);
      othersOf(room, uid).forEach((m) => toUid(m, "friendLobbyUpdate", snap));
      room.graceTimers[uid] = setTimeout(() => {
        removeMember(room, uid, "lobby grace timeout");
        players.delete(uid);
        awayRemoved.set(uid, Date.now());
        noteLeft(uid, room.code, true);
      }, LOBBY_GRACE_MS);
      return;
    }
    othersOf(room, uid).forEach((m) => toUid(m, "opponentDisconnected", { id: publicIdOf(uid, m), username: name, graceMs: GRACE_MS }));
    // Turn games: don't stall the round waiting out the grace window — a dropped
    // player's turn auto-passes (they can still reconnect and resume mid-game).
    if (room.turn) turnGames.onDisconnect(room, uid, turnHelpers);
    room.graceTimers[uid] = setTimeout(() => {
      removeMember(room, uid, "grace timeout");
      players.delete(uid);
      awayRemoved.set(uid, Date.now());
      noteLeft(uid, room.code, true);
    }, GRACE_MS);
  });
});

// Optional Redis adapter (multi-instance broadcasts). The in-memory maps above are
// still per-instance — full multi-instance matchmaking needs them in Redis too.
async function setupRedisAdapter() {
  const url = process.env.REDIS_URL;
  if (!url) return;
  const { createAdapter } = require("@socket.io/redis-adapter");
  const { createClient } = require("redis");
  const pubClient = createClient({ url });
  const subClient = pubClient.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient));
  console.log("Socket.IO Redis adapter enabled");
}

// Last resort: one bad packet or upstream hiccup must not drop every live match. Log and carry on;
// Railway still restarts the process if it genuinely dies.
process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err?.message || err));
process.on("uncaughtException", (err) => console.error("Uncaught exception:", err?.stack || err));

// A redeploy stops this process (SIGTERM). Rooms live in memory, so tell everyone their match
// ended instead of leaving them on a screen the new process knows nothing about.
let shuttingDown = false;
process.on("SIGTERM", () => {
  if (shuttingDown) return;
  shuttingDown = true;
  const message = "The game server is updating. Please start a new match.";
  for (const room of rooms.values()) {
    if (room.phase === "playing" || room.phase === "waiting") creditRoom(room); // finished players keep their points
    const event = room.phase === "lobby" ? "friendRoomCancelled" : "opponentLeft";
    room.members.forEach((uid) => toUid(uid, event, { message }));
  }
  waiting.forEach((entry) => toUid(entry.uid, "noOpponent", {}));
  console.log(`SIGTERM: notified ${rooms.size} rooms, closing`);
  // 3 s: room for the credit calls above (Railway waits drainingSeconds = 5 before killing).
  setTimeout(() => io.close(() => process.exit(0)), 3000).unref();
});

// The test site runs this on Vercel (api/index.js), which listens by itself on the server it is handed.
module.exports = server;

const PORT = process.env.PORT || 4000;
setupRedisAdapter()
  .catch((err) => console.error("Redis adapter setup failed:", err))
  .finally(() => {
    if (process.env.VERCEL) return;
    server.listen(PORT, "0.0.0.0", () => console.log(`Multiplayer server on :${PORT}`));
  });
