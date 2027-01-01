// End to end: a real relay process, real socket.io clients and a fake Django — friend rooms v2
// (host-chosen size, host-started games, host controls, leave semantics).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const NAMES = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hank", "Ivy", "Jay", "Kim", "Lee", "Mo", "Ned", "Oli", "Pat", "Quin", "Rae", "Sam", "Tess", "Uma", "Vic"];
const tok = (name) => `tok-${name}-`.padEnd(40, "x");
const USERS = Object.fromEntries(NAMES.map((n, i) => [tok(n), {
  id: n.toUpperCase().padEnd(6, "0"), username: n, email: `${n}@example.com`, points: 10 + i,
}]));

let backend, server, backendPort, serverPort;
const sockets = [];
const credits = []; // every /trivia/multiplayer-result/ body the relay posted, in order
// Questions store for the turn games (QUESTIONS_PUBLIC_BASE points here). The relay caches each
// file once fetched, so `slowOnce` delays only the next request for a path (a test arms it first).
const slowOnce = new Map(); // path -> ms
const Q = "/questions/v/t";
// Every square of the fixture board accepts any of these six, so a duel can be won (five moves).
const TTT_NAMES = ["Kobe Bryant", "LeBron James", "Tim Duncan", "Dirk Nowitzki", "Magic Johnson", "Larry Bird"];
function questionFile(url) {
  const base = `http://127.0.0.1:${backendPort}`;
  const files = {
    "/questions/manifest.json": {
      schema: 1, version: "t", names: `${base}${Q}/players-names.json`,
      games: { tictactoe: { index: `${base}${Q}/tictactoe/index.json` }, imposter: { index: `${base}${Q}/imposter/index.json` } },
    },
    [`${Q}/players-names.json`]: TTT_NAMES.map((full_name, i) => ({ id: i + 1, full_name, aliases: [] })),
    [`${Q}/tictactoe/index.json`]: { items: [["ttt-1"]] },
    [`${Q}/tictactoe/ttt-1.json`]: { rows: [{ label: "A" }, { label: "B" }, { label: "C" }], cols: [{ label: "D" }, { label: "E" }, { label: "F" }], valid: Array(9).fill([1, 2, 3, 4, 5, 6]) },
    [`${Q}/imposter/index.json`]: { items: [["imp-1"]] },
    [`${Q}/imposter/imp-1.json`]: { names: ["Kobe Bryant", "LeBron James"] },
  };
  return files[url];
}

const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  backend = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url.startsWith("/trivia/multiplayer-result/")) {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const body = JSON.parse(raw);
        credits.push(body);
        res.end(JSON.stringify({ ok: true, results: body.results.map((r) => ({ public_id: r.public_id, awarded: r.score, points: 1000, rank: "Rookie" })) }));
      });
      return;
    }
    if (req.url.startsWith("/questions/")) {
      const file = questionFile(req.url);
      const ms = slowOnce.get(req.url) || 0;
      slowOnce.delete(req.url);
      setTimeout(() => { res.statusCode = file ? 200 : 404; res.end(JSON.stringify(file ?? {})); }, ms);
      return;
    }
    // fan-favorites answers late, so a test can act while its round is still loading.
    // wordle's round endpoint is down, so its deals fail (roundDataError).
    if (req.url.startsWith("/trivia/wordle/")) { res.statusCode = 500; res.end(JSON.stringify({ detail: "boom" })); return; }
    if (req.url.startsWith("/trivia/fan-favorites/")) { setTimeout(() => res.end(JSON.stringify({ series: [{ q: 1 }, { q: 2 }] })), 400); return; }
    if (req.url.startsWith("/trivia/")) { res.end(JSON.stringify({ series: [{ q: 1 }, { q: 2 }] })); return; }
    const user = USERS[(req.headers.authorization || "").replace("Bearer ", "")];
    res.statusCode = user ? 200 : 401;
    res.end(JSON.stringify(user ? { user } : { detail: "bad token" }));
  });
  await new Promise((r) => backend.listen(0, r));
  backendPort = backend.address().port;
  serverPort = await freePort();
  server = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: {
      ...process.env, PORT: String(serverPort), API_BASE_URL: `http://127.0.0.1:${backendPort}`,
      CORS_ORIGINS: "http://localhost:5173", DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: `http://127.0.0.1:${backendPort}`,
      MULTIPLAYER_SHARED_SECRET: "relay-key", LOBBY_GRACE_MS: "300", GRACE_MS: "300",
      // These tests submit scores at machine speed and play hidden Imposter; the production
      // defaults (score time floors, hidden games refused) are tested in defaults/hardening.
      STANDIN: "off", MIN_FINISH_SCALE: "0", ALLOW_HIDDEN_GAMES: "imposter",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (d) => String(d).includes("Multiplayer server on") && resolve());
    server.once("exit", () => reject(new Error("server exited early")));
  });
});

test.after(() => {
  sockets.forEach((s) => s.close());
  server?.kill();
  backend?.close();
});

const connect = () => new Promise((resolve, reject) => {
  const s = io(`http://127.0.0.1:${serverPort}`, { transports: ["websocket"], reconnection: false, timeout: 4000 });
  sockets.push(s);
  s.on("connect", () => resolve(s));
  s.on("connect_error", (e) => reject(new Error(`connect failed: ${e.message}`)));
});
const next = (s, event, ms = 4000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
});
/** Resolves true if `event` arrives within `ms`, false otherwise (for "must NOT happen" checks). */
const arrives = (s, event, ms = 400) => new Promise((resolve) => {
  const t = setTimeout(() => { s.off(event, on); resolve(false); }, ms);
  const on = () => { clearTimeout(t); resolve(true); };
  s.once(event, on);
});
const player = async (name) => { const s = await connect(); s.emit("identify", { token: tok(name) }); await wait(150); return s; };

/** Host creates a room of `size` for `gameId`; resolves the lobby snapshot. */
async function createRoom(host, gameId, size) {
  const created = next(host, "friendRoomCreated");
  host.emit("createFriendRoom", { game: { id: gameId }, size });
  return created;
}
/** Guest joins `code`; resolves the guest's lobby snapshot. */
async function join(guest, code) {
  const joined = next(guest, "friendRoomJoined");
  guest.emit("joinFriendRoom", { code });
  return joined;
}

test("a room takes the host's size, clamped to the game's bounds", async () => {
  const ann = await player("Ann");
  const snap = await createRoom(ann, "name-logo", 3);
  assert.equal(snap.capacity, 3);
  assert.equal(snap.min, 2);
  assert.equal(snap.max, 4);
  ann.emit("leaveMatch", { code: snap.code });
  await wait(200);

  const bob = await player("Bob");
  assert.equal((await createRoom(bob, "name-logo", 9)).capacity, 4);
  bob.emit("leaveMatch", {});
  await wait(200);

  const cat = await player("Cat");
  const ttt = await createRoom(cat, "tictactoe", 3);
  assert.equal(ttt.capacity, 2);
  assert.equal(ttt.max, 2);
  cat.emit("leaveMatch", {});
});

test("a full room does not start by itself; only the host starts it", async () => {
  const dan = await player("Dan");
  const eve = await player("Eve");
  const snap = await createRoom(dan, "name-logo", 2);
  const hostUpdate = next(dan, "friendLobbyUpdate");
  const joined = await join(eve, snap.code);
  assert.equal(joined.members.length, 2);
  assert.equal((await hostUpdate).members.length, 2);
  assert.equal(await arrives(dan, "matchFound"), false, "the full room started on its own");

  eve.emit("startRoomNow", { code: snap.code });
  assert.equal(await arrives(eve, "matchFound"), false, "a guest started the room");

  const foundA = next(dan, "matchFound");
  const foundB = next(eve, "matchFound");
  dan.emit("startRoomNow", { code: snap.code });
  const [a, b] = await Promise.all([foundA, foundB]);
  assert.equal(a.roomSize, 2);
  assert.equal(b.role, "guest");
  dan.emit("leaveMatch", { code: snap.code });
});

test("the host cannot start alone", async () => {
  const fay = await player("Fay");
  const snap = await createRoom(fay, "name-logo", 3);
  const err = next(fay, "friendError");
  fay.emit("startRoomNow", { code: snap.code });
  assert.match((await err).message, /at least 2/);
  fay.emit("leaveMatch", {});
});

test("the host cannot start while a seated player is reconnecting", async () => {
  const gus = await player("Gus");
  const hank = await player("Hank");
  const snap = await createRoom(gus, "name-logo", 2);
  const hostSeen = next(gus, "friendLobbyUpdate"); // drain the join update so `offline` gets the drop
  await join(hank, snap.code);
  await hostSeen;
  const offline = next(gus, "friendLobbyUpdate");
  hank.close();
  assert.equal((await offline).members.find((m) => m.username === "Hank").online, false);
  const err = next(gus, "friendError");
  gus.emit("startRoomNow", { code: snap.code });
  assert.match((await err).message, /reconnect/);
  gus.emit("leaveMatch", {});
});

test("the host resizes the room within bounds; guests cannot", async () => {
  const ivy = await player("Ivy");
  const jay = await player("Jay");
  const snap = await createRoom(ivy, "name-logo", 2);
  await join(jay, snap.code);

  const up = next(jay, "friendLobbyUpdate");
  ivy.emit("setRoomSize", { code: snap.code, size: 4 });
  assert.equal((await up).capacity, 4);

  jay.emit("setRoomSize", { code: snap.code, size: 3 });
  assert.equal(await arrives(ivy, "friendLobbyUpdate"), false, "a guest resized the room");

  const floor = next(jay, "friendLobbyUpdate");
  ivy.emit("setRoomSize", { code: snap.code, size: 1 });
  assert.equal((await floor).capacity, 2, "size dropped below the seated count");
  ivy.emit("leaveMatch", {});
});

test("setRoomSize caps the size at the game's max", async () => {
  const ann = await player("Ann");
  const snap = await createRoom(ann, "name-logo", 2);
  const capped = next(ann, "friendLobbyUpdate");
  ann.emit("setRoomSize", { code: snap.code, size: 9 });
  assert.equal((await capped).capacity, 4);
  ann.emit("leaveMatch", {});
});

test("a game whose max is below the seated count is refused; otherwise the size is re-clamped", async () => {
  const kim = await player("Kim");
  const lee = await player("Lee");
  const mo = await player("Mo");
  const snap = await createRoom(kim, "name-logo", 3);
  await join(lee, snap.code);
  await join(mo, snap.code);

  const err = next(kim, "friendError");
  kim.emit("changeFriendGame", { code: snap.code, game: { id: "tictactoe" } });
  assert.match((await err).message, /2 players/);

  const ned = await player("Ned");
  const refused = next(ned, "friendJoinError");
  ned.emit("joinFriendRoom", { code: snap.code });
  assert.match((await refused).message, /full/);
  kim.emit("leaveMatch", {});
});

test("a guest leaving the lobby frees the seat; the host leaving closes it", async () => {
  const oli = await player("Oli");
  const pat = await player("Pat");
  const snap = await createRoom(oli, "name-logo", 3);
  const hostSeen = next(oli, "friendLobbyUpdate"); // drain the join update so `freed` gets the leave
  await join(pat, snap.code);
  await hostSeen;
  const freed = next(oli, "friendLobbyUpdate");
  pat.emit("leaveMatch", { code: snap.code });
  assert.equal((await freed).members.length, 1);
  const again = await join(pat, snap.code);
  assert.equal(again.members.length, 2);

  const closed = next(pat, "friendRoomCancelled");
  oli.emit("leaveMatch", { code: snap.code });
  assert.match((await closed).message, /host closed/);
});

test("a guest leaving a 3-player match lets the other two finish; two left settles at once", async () => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const snap = await createRoom(ann, "name-logo", 3);
  await join(bob, snap.code);
  await join(cat, snap.code);
  const rounds = [next(ann, "roundData"), next(bob, "roundData"), next(cat, "roundData")];
  ann.emit("startRoomNow", { code: snap.code });
  await Promise.all(rounds);

  ann.emit("submitScore", { code: snap.code, score: 30, elapsedMs: 9000 });
  cat.emit("submitScore", { code: snap.code, score: 10, elapsedMs: 9500 });
  await wait(200);
  const left = next(ann, "memberLeft");
  const resultA = next(ann, "matchResult");
  const resultC = next(cat, "matchResult");
  bob.emit("leaveMatch", { code: snap.code });
  assert.match((await left).message, /Bob left/);
  const [ra, rc] = await Promise.all([resultA, resultC]);
  assert.equal(ra.standings.length, 2);
  assert.equal(rc.outcome, "loss");
  ann.emit("leaveMatch", {});
});

test("a guest leaving a 2-player match sends the host back to the lobby", async () => {
  const dan = await player("Dan");
  const eve = await player("Eve");
  const snap = await createRoom(dan, "name-logo", 2);
  await join(eve, snap.code);
  const round = next(dan, "roundData");
  dan.emit("startRoomNow", { code: snap.code });
  await round;
  const stopped = next(dan, "matchStopped");
  const lobby = next(dan, "friendLobbyUpdate");
  eve.emit("leaveMatch", { code: snap.code });
  assert.match((await stopped).message, /Eve left/);
  assert.equal((await lobby).members.length, 1);
  dan.emit("leaveMatch", {});
});

test("after a guest leaves, the host can switch to a smaller-cast game and the size re-clamps", async () => {
  const kim = await player("Kim");
  const lee = await player("Lee");
  const mo = await player("Mo");
  const snap = await createRoom(kim, "name-logo", 3);
  await join(lee, snap.code);
  await join(mo, snap.code);
  mo.emit("leaveMatch", { code: snap.code });
  await wait(200);
  const upd = next(lee, "friendLobbyUpdate");
  kim.emit("changeFriendGame", { code: snap.code, game: { id: "tictactoe" } });
  const u = await upd;
  assert.equal(u.game.id, "tictactoe");
  assert.equal(u.capacity, 2);
  assert.equal(u.max, 2);
  kim.emit("leaveMatch", {});
});

test("host disconnect in the lobby closes it after the grace", async () => {
  const fay = await player("Fay");
  const gus = await player("Gus");
  const snap = await createRoom(fay, "name-logo", 2);
  await join(gus, snap.code);
  const closed = next(gus, "friendRoomCancelled", 3000);
  fay.close();
  assert.match((await closed).message, /host closed/);
});

test("a friend room adds no points: not for a finished guest who leaves, not for the final standings", async () => {
  const ivy = await player("Ivy");
  const jay = await player("Jay");
  const ned = await player("Ned");
  const from = credits.length;
  const snap = await createRoom(ivy, "name-logo", 3);
  await join(jay, snap.code);
  await join(ned, snap.code);
  const rounds = [next(ivy, "roundData"), next(jay, "roundData"), next(ned, "roundData")];
  ivy.emit("startRoomNow", { code: snap.code });
  await Promise.all(rounds);

  const waiting = next(jay, "waitingForOpponent");
  jay.emit("submitScore", { code: snap.code, score: 15, elapsedMs: 9000 });
  await waiting;
  const jayPoints = arrives(jay, "pointsAwarded", 500);
  jay.emit("leaveMatch", { code: snap.code });
  assert.equal(await jayPoints, false, "a guest leaving a friend room was credited");

  const results = [next(ivy, "matchResult"), next(ned, "matchResult")];
  const points = [arrives(ivy, "pointsAwarded", 600), arrives(ned, "pointsAwarded", 600)];
  ivy.emit("submitScore", { code: snap.code, score: 20, elapsedMs: 9000 });
  ned.emit("submitScore", { code: snap.code, score: 12, elapsedMs: 9000 });
  const [ri] = await Promise.all(results);
  assert.equal(ri.standings.length, 2, "the scoreboard still settles");
  assert.deepEqual(await Promise.all(points), [false, false], "a friend room's standings were credited");
  assert.equal(credits.length, from, "a friend room posted to /trivia/multiplayer-result/");
  ivy.emit("leaveMatch", {});
});

/** Create a `size` room, seat `guests`, start it; resolves { code } once everyone has round data. */
async function startedRoom(host, guests, gameId = "name-logo") {
  const snap = await createRoom(host, gameId, guests.length + 1);
  for (const g of guests) await join(g, snap.code);
  const rounds = [host, ...guests].map((s) => next(s, "roundData"));
  host.emit("startRoomNow", { code: snap.code });
  await Promise.all(rounds);
  return { code: snap.code };
}

test("the host stops a match: everyone returns to the lobby; a guest cannot", async () => {
  const hank = await player("Hank");
  const ivy = await player("Ivy");
  const { code } = await startedRoom(hank, [ivy]);
  ivy.emit("stopMatch", { code });
  assert.equal(await arrives(hank, "matchStopped"), false, "a guest stopped the match");

  const stopped = next(ivy, "matchStopped");
  const lobbyH = next(hank, "friendLobbyUpdate");
  const lobbyI = next(ivy, "friendLobbyUpdate");
  hank.emit("stopMatch", { code });
  assert.match((await stopped).message, /host ended/);
  assert.equal((await lobbyH).members.length, 2);
  assert.equal((await lobbyI).code, code);
  hank.emit("leaveMatch", {});
});

test("after a round the host restarts or changes the game at once; guests cannot; spam is throttled", async () => {
  const jay = await player("Jay");
  const kim = await player("Kim");
  const { code } = await startedRoom(jay, [kim]);
  const results = [next(jay, "matchResult"), next(kim, "matchResult")];
  jay.emit("submitScore", { code, score: 20, elapsedMs: 5000 });
  kim.emit("submitScore", { code, score: 10, elapsedMs: 6000 });
  await Promise.all(results);

  kim.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  assert.equal(await arrives(jay, "matchRestart"), false, "a guest restarted the room");
  kim.emit("proposeAgain", { code });
  assert.equal(await arrives(jay, "proposalReceived"), false, "a proposal reached a friend room");

  await wait(3100); // RESTART_MIN_MS since the deal
  const restartK = next(kim, "matchRestart");
  const roundK = next(kim, "roundData");
  jay.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  assert.equal((await restartK).game.id, "guess-mvps");
  await roundK;

  // Finish the restarted round at once: back in results, but inside RESTART_MIN_MS of the deal.
  const again = [next(jay, "matchResult"), next(kim, "matchResult")];
  jay.emit("submitScore", { code, score: 5, elapsedMs: 5000 });
  kim.emit("submitScore", { code, score: 5, elapsedMs: 5000 });
  await Promise.all(again);
  const err = next(jay, "friendError");
  jay.emit("restartRoom", { code });
  assert.match((await err).message, /moment/);
  jay.emit("leaveMatch", {});
});

test("a round that finishes loading after the room went back to the lobby is dropped", async () => {
  const lee = await player("Lee");
  const mo = await player("Mo");
  const snap = await createRoom(lee, "fan-favorites", 2);
  const hostSeen = next(lee, "friendLobbyUpdate"); // drain the join update so `lobby` gets the stop
  await join(mo, snap.code);
  await hostSeen;
  const stopped = next(lee, "matchStopped");
  const lobby = next(lee, "friendLobbyUpdate");
  const late = arrives(lee, "roundData", 900);
  lee.emit("startRoomNow", { code: snap.code });
  await wait(50);
  mo.emit("leaveMatch", { code: snap.code });
  assert.match((await stopped).message, /Mo left/);
  assert.equal((await lobby).members.length, 1);
  assert.equal(await late, false, "a round loaded after the stop reached the lobby");
  lee.emit("leaveMatch", {});
});

test("the host stopping during the intro drops the loading round", async () => {
  const ned = await player("Ned");
  const oli = await player("Oli");
  const snap = await createRoom(ned, "fan-favorites", 2);
  const hostSeen = next(ned, "friendLobbyUpdate"); // drain the join update so `lobby` gets the stop
  await join(oli, snap.code);
  await hostSeen;
  const stopped = next(oli, "matchStopped");
  const lobby = next(ned, "friendLobbyUpdate");
  const late = arrives(ned, "roundData", 900);
  const lateGuest = arrives(oli, "roundData", 900);
  ned.emit("startRoomNow", { code: snap.code });
  await wait(50);
  ned.emit("stopMatch", { code: snap.code });
  assert.match((await stopped).message, /host ended/);
  assert.equal((await lobby).members.length, 2);
  assert.equal(await late, false, "a round loaded after the stop reached the lobby");
  assert.equal(await lateGuest, false, "a round loaded after the stop reached a guest");
  ned.emit("leaveMatch", {});
});

test("the host cannot restart into a game that needs more players than are seated", async () => {
  const gus = await player("Gus");
  const pat = await player("Pat");
  const { code } = await startedRoom(gus, [pat]);
  const results = [next(gus, "matchResult"), next(pat, "matchResult")];
  gus.emit("submitScore", { code, score: 20, elapsedMs: 5000 });
  pat.emit("submitScore", { code, score: 10, elapsedMs: 6000 });
  await Promise.all(results);

  await wait(3100); // past RESTART_MIN_MS, so the cast is what refuses it
  const err = next(gus, "friendError");
  const restarted = arrives(pat, "matchRestart");
  gus.emit("restartRoom", { code, game: { id: "imposter" } });
  assert.match((await err).message, /at least 3/);
  assert.equal(await restarted, false, "the room restarted into a game it can't seat");
  gus.emit("leaveMatch", {});
});

test("a guest leaving while a restart loads does not re-settle the last round", async () => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const { code } = await startedRoom(ann, [bob, cat]);
  const from = credits.length;
  const results = [ann, bob, cat].map((s) => next(s, "matchResult"));
  ann.emit("submitScore", { code, score: 30, elapsedMs: 5000 });
  bob.emit("submitScore", { code, score: 20, elapsedMs: 5000 });
  cat.emit("submitScore", { code, score: 10, elapsedMs: 5000 });
  await Promise.all(results);
  await wait(3100); // RESTART_MIN_MS since the deal

  const restarted = next(ann, "matchRestart");
  ann.emit("restartRoom", { code, game: { id: "fan-favorites" } }); // its round loads slowly
  await restarted;
  const stale = arrives(ann, "matchResult", 900);
  const staleGuest = arrives(bob, "matchResult", 900);
  const roundA = next(ann, "roundData");
  const roundB = next(bob, "roundData");
  cat.emit("leaveMatch", { code });
  const [ra] = await Promise.all([roundA, roundB]);
  assert.equal(ra.game.id, "fan-favorites");
  assert.equal(await stale, false, "the finished round was settled again");
  assert.equal(await staleGuest, false, "the finished round was settled again for a guest");

  // The two left play the new round; a friend room credits none of it.
  const again = [next(ann, "matchResult"), next(bob, "matchResult")];
  ann.emit("submitScore", { code, score: 8, elapsedMs: 5000 });
  bob.emit("submitScore", { code, score: 6, elapsedMs: 5000 });
  const [r2] = await Promise.all(again);
  assert.equal(r2.standings.length, 2);
  await wait(200);
  assert.equal(credits.length, from, "a friend room posted a credit");
  ann.emit("leaveMatch", {});
});

test("a guest back after the match grace is told they left; their late score counts for nothing", async () => {
  const gus = await player("Gus");
  const hank = await player("Hank");
  const ivy = await player("Ivy");
  const { code } = await startedRoom(gus, [hank, ivy]);
  const from = credits.length;
  const left = next(gus, "memberLeft");
  ivy.close();
  await left; // the grace window (300 ms) ran out and Ivy was removed

  const ivy2 = await connect();
  const told = next(ivy2, "roomLeft");
  const resumed = arrives(ivy2, "resumeMatch", 600);
  ivy2.emit("identify", { token: tok("Ivy") });
  assert.match((await told).message, /away too long/);
  assert.equal(await resumed, false, "a removed player was resumed");

  const toldAgain = next(ivy2, "roomLeft");
  ivy2.emit("submitScore", { code, score: 50, elapsedMs: 5000 });
  assert.match((await toldAgain).message, /away too long/);

  const results = [next(gus, "matchResult"), next(hank, "matchResult")];
  gus.emit("submitScore", { code, score: 20, elapsedMs: 5000 });
  hank.emit("submitScore", { code, score: 10, elapsedMs: 5000 });
  const [rg] = await Promise.all(results);
  assert.deepEqual(rg.standings.map((s) => s.username).sort(), ["Gus", "Hank"]);
  await wait(200);
  assert.equal(credits.length, from, "a friend room posted a credit");
  gus.emit("leaveMatch", {});
});

test("a lobby guest back after the lobby grace is told they left the room", async () => {
  const jay = await player("Jay");
  const kim = await player("Kim");
  const snap = await createRoom(jay, "name-logo", 3);
  const hostSeen = next(jay, "friendLobbyUpdate"); // drain the join update
  await join(kim, snap.code);
  await hostSeen;
  const offline = next(jay, "friendLobbyUpdate");
  kim.close();
  await offline;
  const freed = next(jay, "friendLobbyUpdate");
  assert.equal((await freed).members.length, 1); // the lobby grace (300 ms) ran out

  const kim2 = await connect();
  const told = next(kim2, "roomLeft");
  kim2.emit("identify", { token: tok("Kim") });
  assert.match((await told).message, /away too long/);
  jay.emit("leaveMatch", {});
});

test("start, stop and start again is throttled like a restart", async () => {
  const lee = await player("Lee");
  const mo = await player("Mo");
  const snap = await createRoom(lee, "name-logo", 2);
  const hostSeen = next(lee, "friendLobbyUpdate"); // drain the join update
  await join(mo, snap.code);
  await hostSeen;
  const t0 = Date.now();
  const round = next(lee, "roundData");
  lee.emit("startRoomNow", { code: snap.code });
  await round;
  const lobby = next(lee, "friendLobbyUpdate");
  lee.emit("stopMatch", { code: snap.code });
  await lobby;

  const err = next(lee, "friendError");
  const early = arrives(mo, "matchFound", 300);
  lee.emit("startRoomNow", { code: snap.code });
  assert.match((await err).message, /moment/);
  assert.equal(await early, false, "the room restarted inside the throttle");

  await wait(3200 - (Date.now() - t0)); // past RESTART_MIN_MS since the first deal
  const found = next(mo, "matchFound");
  lee.emit("startRoomNow", { code: snap.code });
  assert.equal((await found).roomSize, 2);
  lee.emit("leaveMatch", {});
});

test("the host leaving mid-match closes the room for the guests", async () => {
  const ned = await player("Ned");
  const oli = await player("Oli");
  const { code } = await startedRoom(ned, [oli]);
  const closed = next(oli, "opponentLeft");
  ned.emit("leaveMatch", { code });
  assert.match((await closed).message, /host closed the room/);
});

test("the host going back to the lobby from the results says so", async () => {
  const pat = await player("Pat");
  const ann = await player("Ann");
  const { code } = await startedRoom(pat, [ann]);
  const results = [next(pat, "matchResult"), next(ann, "matchResult")];
  pat.emit("submitScore", { code, score: 5, elapsedMs: 5000 });
  ann.emit("submitScore", { code, score: 4, elapsedMs: 5000 });
  await Promise.all(results);
  const back = next(ann, "matchStopped");
  pat.emit("stopMatch", { code });
  assert.match((await back).message, /went back to the lobby/);
  pat.emit("leaveMatch", {});
});

test("a friend round that fails to load sends the room back to its lobby, and a resume lands there", async () => {
  const cat = await player("Cat");
  const dan = await player("Dan");
  const snap = await createRoom(cat, "wordle", 2);
  const hostSeen = next(cat, "friendLobbyUpdate"); // drain the join update
  await join(dan, snap.code);
  await hostSeen;
  const errors = [next(cat, "roundDataError"), next(dan, "roundDataError")];
  const stopped = next(dan, "matchStopped");
  const lobbies = [next(cat, "friendLobbyUpdate"), next(dan, "friendLobbyUpdate")];
  cat.emit("startRoomNow", { code: snap.code });
  (await Promise.all(errors)).forEach((e) => assert.match(e.message, /Couldn't load the game/));
  assert.match((await stopped).message, /Couldn't load the game/);
  (await Promise.all(lobbies)).forEach((l) => assert.equal(l.members.length, 2));

  const cat2 = await connect();
  const resumed = next(cat2, "resumeMatch");
  cat2.emit("identify", { token: tok("Cat") });
  const r = await resumed;
  assert.equal(r.phase, "lobby", "a resume restored the failed round's intro");
  assert.equal(r.lobby.code, snap.code);
  cat2.emit("leaveMatch", {});
});

test("a 1v1 round that fails to load ends the match: no resume into the intro, both can search again", async () => {
  const eve = await player("Eve");
  const fay = await player("Fay");
  const errors = [next(eve, "roundDataError"), next(fay, "roundDataError")];
  const found = next(fay, "matchFound");
  eve.emit("findMatch", { game: { id: "wordle" } });
  await wait(100);
  fay.emit("findMatch", { game: { id: "wordle" } });
  assert.equal((await found).roomType, "match");
  (await Promise.all(errors)).forEach((e) => assert.match(e.message, /Couldn't load the game/));

  const eve2 = await connect();
  const resumed = arrives(eve2, "resumeMatch", 600);
  eve2.emit("identify", { token: tok("Eve") });
  assert.equal(await resumed, false, "a resume restored the failed match's intro");
  const searching = next(eve2, "searching");
  const refused = arrives(eve2, "matchError", 400);
  eve2.emit("findMatch", { game: { id: "wordle" } });
  await searching;
  assert.equal(await refused, false, "the failed match still holds the player");
  eve2.emit("leaveMatch", {});
});

// Turn games below. Each question file is fetched once per relay process, so the two tests that
// slow a first fetch (slowOnce) must stay the first to deal their game.

test("a guest leaving while an Imposter game loads sends the room back to the lobby", async () => {
  const gus = await player("Gus");
  const hank = await player("Hank");
  const ivy = await player("Ivy");
  const snap = await createRoom(gus, "imposter", 3);
  await join(hank, snap.code);
  await join(ivy, snap.code);
  slowOnce.set(`${Q}/imposter/imp-1.json`, 800);
  const found = next(gus, "matchFound");
  gus.emit("startRoomNow", { code: snap.code });
  await found;
  const stopped = next(gus, "matchStopped");
  const lobby = next(gus, "friendLobbyUpdate");
  const stray = arrives(gus, "turnState", 1300);
  const strayGuest = arrives(hank, "turnState", 1300);
  ivy.emit("leaveMatch", { code: snap.code });
  assert.match((await stopped).message, /Ivy left, so the match ended/);
  assert.equal((await lobby).members.length, 2);
  assert.equal(await stray, false, "the game started a seat short");
  assert.equal(await strayGuest, false, "the game started a seat short for a guest");
  gus.emit("leaveMatch", {});
});

test("a turn game that finishes loading after a newer deal leaves that deal alone", async () => {
  const dan = await player("Dan");
  const eve = await player("Eve");
  const snap = await createRoom(dan, "tictactoe", 2);
  const hostSeen = next(dan, "friendLobbyUpdate"); // drain the join update
  await join(eve, snap.code);
  await hostSeen;
  slowOnce.set(`${Q}/tictactoe/ttt-1.json`, 4000); // the first deal's question lands ~4 s after its start
  const t0 = Date.now();
  const found = next(dan, "matchFound");
  dan.emit("startRoomNow", { code: snap.code });
  await found;
  const lobby = next(dan, "friendLobbyUpdate");
  dan.emit("stopMatch", { code: snap.code });
  await lobby;

  await wait(3200 - (Date.now() - t0)); // past RESTART_MIN_MS since the first deal
  const fresh = next(dan, "turnState");
  dan.emit("startRoomNow", { code: snap.code });
  const [onTurn] = byTurn((await fresh).state, ["Dan", dan], ["Eve", eve]); // who starts is drawn
  assert.equal(await arrives(dan, "turnState", 1800), false, "the stale deal broadcast its board");
  // The live deal still owns the room: a bad move is refused (not silently dropped for want of turn state).
  const reject = next(onTurn, "turnReject");
  onTurn.emit("turnAction", { code: snap.code, action: { type: "claim", cell: 99, playerName: "Kobe Bryant" } });
  assert.match((await reject).message, /square/);
  dan.emit("leaveMatch", {});
});

test("a guest dropping out of a live turn game sends the room back to the lobby", async () => {
  const fay = await player("Fay");
  const gus = await player("Gus");
  const hank = await player("Hank");
  const ivy = await player("Ivy");
  const snap = await createRoom(fay, "imposter", 4);
  for (const g of [gus, hank, ivy]) await join(g, snap.code);
  const turns = [fay, gus, hank, ivy].map((s) => next(s, "turnState"));
  fay.emit("startRoomNow", { code: snap.code });
  await Promise.all(turns);
  const stopped = next(fay, "matchStopped");
  const lobby = next(fay, "friendLobbyUpdate");
  ivy.close();
  assert.match((await stopped).message, /Ivy left, so the match ended/);
  assert.equal((await lobby).members.length, 3);
  fay.emit("leaveMatch", {});
});

test("restarting into a smaller-cast game re-clamps the room size", async () => {
  const dan = await player("Dan");
  const eve = await player("Eve");
  const snap = await createRoom(dan, "name-logo", 4);
  await join(eve, snap.code);
  const rounds = [next(dan, "roundData"), next(eve, "roundData")];
  dan.emit("startRoomNow", { code: snap.code });
  await Promise.all(rounds);
  const results = [next(dan, "matchResult"), next(eve, "matchResult")];
  dan.emit("submitScore", { code: snap.code, score: 3, elapsedMs: 5000 });
  eve.emit("submitScore", { code: snap.code, score: 2, elapsedMs: 5000 });
  await Promise.all(results);
  await wait(3100); // RESTART_MIN_MS since the deal

  const turn = next(eve, "turnState");
  dan.emit("restartRoom", { code: snap.code, game: { id: "tictactoe" } });
  await turn;
  const lobby = next(eve, "friendLobbyUpdate");
  dan.emit("stopMatch", { code: snap.code });
  const l = await lobby;
  assert.equal(l.capacity, 2);
  assert.equal(l.max, 2);

  const fay = await player("Fay");
  const refused = next(fay, "friendJoinError");
  fay.emit("joinFriendRoom", { code: snap.code });
  assert.match((await refused).message, /full/);
  dan.emit("leaveMatch", {});
});

// ---- The host changing the game in the middle of a round ----

test("the host switches the game mid-round: everyone restarts on it, guests are told, the dropped round counts for nothing", async () => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const cat = await player("Cat");
  const from = credits.length;
  const { code } = await startedRoom(ann, [bob, cat]);
  const waiting = next(bob, "waitingForOpponent");
  bob.emit("submitScore", { code, score: 40, elapsedMs: 5000 }); // Bob finished the round being dropped
  await waiting;
  await wait(3100); // RESTART_MIN_MS since the deal

  const restarts = [ann, bob, cat].map((s) => next(s, "matchRestart"));
  const rounds = [ann, bob, cat].map((s) => next(s, "roundData"));
  const early = arrives(ann, "matchResult", 900);
  ann.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  const [ra, rb, rc] = await Promise.all(restarts);
  [ra, rb, rc].forEach((r) => assert.equal(r.game.id, "guess-mvps"));
  assert.equal(ra.message, undefined, "the host was told about their own switch");
  assert.match(rb.message, /host switched to guess-mvps/);
  assert.match(rc.message, /host switched to guess-mvps/);
  const dealt = await Promise.all(rounds);
  dealt.forEach((d) => assert.equal(d.game.id, "guess-mvps"));

  // A score for the dropped round still in flight right after the switch is not this round's.
  cat.emit("submitScore", { code, score: 99, elapsedMs: 5000 });
  assert.equal(await early, false, "the new round settled on old scores");
  await wait(1500); // past SWITCH_STALE_MS since the switch

  const results = [ann, bob, cat].map((s) => next(s, "matchResult"));
  ann.emit("submitScore", { code, score: 5, elapsedMs: 5000 });
  bob.emit("submitScore", { code, score: 7, elapsedMs: 5000 });
  cat.emit("submitScore", { code, score: 6, elapsedMs: 5000 });
  const [res] = await Promise.all(results);
  const scoreOf = (name) => res.standings.find((s) => s.username === name).score;
  assert.deepEqual([scoreOf("Ann"), scoreOf("Bob"), scoreOf("Cat")], [5, 7, 6]);
  await wait(200);
  assert.equal(credits.length, from, "a friend room posted a credit");
  ann.emit("leaveMatch", {});
});

test("a guest cannot switch the game mid-round, and the switch is throttled like a restart", async () => {
  const dan = await player("Dan");
  const eve = await player("Eve");
  const { code } = await startedRoom(dan, [eve]);

  const tooSoon = next(dan, "friendError");
  dan.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  assert.match((await tooSoon).message, /moment/);
  await wait(3100); // RESTART_MIN_MS since the deal

  eve.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  assert.equal(await arrives(dan, "matchRestart"), false, "a guest switched the game");

  const restarted = next(eve, "matchRestart");
  dan.emit("restartRoom", { code, game: { id: "guess-mvps" } });
  assert.equal((await restarted).game.id, "guess-mvps");
  const again = next(dan, "friendError");
  const second = arrives(eve, "matchRestart", 300);
  dan.emit("restartRoom", { code, game: { id: "series-winner" } });
  assert.match((await again).message, /moment/);
  assert.equal(await second, false, "a second switch got through the throttle");
  dan.emit("leaveMatch", {});
});

test("mid-round, the host cannot switch to a game whose cast doesn't fit the seated players", async () => {
  const fay = await player("Fay");
  const gus = await player("Gus");
  const hank = await player("Hank");
  const two = await startedRoom(fay, [gus]);
  await wait(3100);
  const short = next(fay, "friendError");
  const none = arrives(gus, "matchRestart");
  fay.emit("restartRoom", { code: two.code, game: { id: "imposter" } });
  assert.match((await short).message, /at least 3/);
  assert.equal(await none, false, "the room switched into a game it can't seat");
  fay.emit("leaveMatch", {});
  await wait(200);

  const ivy = await player("Ivy");
  const three = await startedRoom(hank, [ivy, gus]);
  await wait(3100);
  const big = next(hank, "friendError");
  const none3 = arrives(ivy, "matchRestart");
  hank.emit("restartRoom", { code: three.code, game: { id: "tictactoe" } });
  assert.match((await big).message, /2 players/);
  assert.equal(await none3, false, "the room switched into a game too small for it");
  hank.emit("leaveMatch", {});
});

test("switching into and out of a live turn game mid-round starts it cleanly and drops its state", async () => {
  const jay = await player("Jay");
  const kim = await player("Kim");
  const { code } = await startedRoom(jay, [kim]);
  await wait(3100);

  // Round game -> Tic-Tac-Toe, mid-round.
  const turns = [next(jay, "turnState"), next(kim, "turnState")];
  const told = next(kim, "matchRestart");
  jay.emit("restartRoom", { code, game: { id: "tictactoe" } });
  assert.match((await told).message, /host switched to tictactoe/);
  const [tj] = await Promise.all(turns);
  assert.equal(tj.game, "tictactoe");
  await wait(3100);

  // Tic-Tac-Toe -> a round game, mid-game: the board and its turn timer are gone.
  const rounds = [next(jay, "roundData"), next(kim, "roundData")];
  const strayBoard = arrives(kim, "turnState", 900);
  jay.emit("restartRoom", { code, game: { id: "series-winner" } });
  await Promise.all(rounds);
  jay.emit("turnAction", { code, action: { type: "claim", cell: 0, playerName: "Kobe Bryant" } });
  assert.equal(await strayBoard, false, "the dropped Tic-Tac-Toe game still broadcast");
  const reject = arrives(jay, "turnReject", 300);
  assert.equal(await reject, false, "a move reached a dropped turn game");
  jay.emit("leaveMatch", {});
});

test("switching away from a live Imposter game mid-round starts the new game for all four", async () => {
  const lee = await player("Lee");
  const mo = await player("Mo");
  const ned = await player("Ned");
  const oli = await player("Oli");
  const snap = await createRoom(lee, "imposter", 4);
  for (const g of [mo, ned, oli]) await join(g, snap.code);
  const turns = [lee, mo, ned, oli].map((s) => next(s, "turnState"));
  lee.emit("startRoomNow", { code: snap.code });
  await Promise.all(turns);
  await wait(3100);

  const rounds = [lee, mo, ned, oli].map((s) => next(s, "roundData"));
  const stray = arrives(mo, "turnState", 900);
  lee.emit("restartRoom", { code: snap.code, game: { id: "name-logo" } });
  const dealt = await Promise.all(rounds);
  dealt.forEach((d) => assert.equal(d.game.id, "name-logo"));
  assert.equal(await stray, false, "the dropped Imposter game still broadcast");
  lee.emit("leaveMatch", {});
});

/** The two players of a duel as [on turn, waiting]: who starts is drawn, so a test reads it from the first board. */
const byTurn = (state, ...seats) => {
  const on = seats.findIndex(([name]) => USERS[tok(name)].id === state.turnUid);
  assert.notEqual(on, -1, "the board names nobody on turn");
  return [seats[on][1], seats[1 - on][1], seats[on][0]];
};
/** Play a duel's first four moves (`first` on 0 and 1, `second` on 3 and 4); `first` then wins with cell 2. */
async function fourMoves(first, second, code) {
  const moves = [[first, 0], [second, 3], [first, 1], [second, 4]];
  for (let i = 0; i < moves.length; i++) {
    const seen = next(second, "turnState");
    moves[i][0].emit("turnAction", { code, action: { type: "claim", cell: moves[i][1], playerName: TTT_NAMES[i] } });
    await seen;
  }
}
/** Resolves { state, at } on the first turnState that carries a winner. */
const finalBoard = (s) => new Promise((resolve) => {
  const on = (d) => { if (d?.state?.winnerUid) { s.off("turnState", on); resolve({ state: d.state, at: Date.now() }); } };
  s.on("turnState", on);
});

test("a decided Tic-Tac-Toe duel shows its final board for the client's 1.8 s hold before the results", async () => {
  const kim = await player("Kim");
  const lee = await player("Lee");
  const snap = await createRoom(kim, "tictactoe", 2);
  await join(lee, snap.code);
  const boards = [next(kim, "turnState"), next(lee, "turnState")];
  kim.emit("startRoomNow", { code: snap.code });
  const [first, second, firstName] = byTurn((await Promise.all(boards))[0].state, ["Kim", kim], ["Lee", lee]);
  await fourMoves(first, second, snap.code);

  const board = finalBoard(second);
  const result = next(second, "matchResult", 5000).then((r) => ({ r, at: Date.now() }));
  first.emit("turnAction", { code: snap.code, action: { type: "claim", cell: 2, playerName: TTT_NAMES[4] } });
  const [fb, res] = await Promise.all([board, result]);
  assert.equal(fb.state.winnerUid, USERS[tok(firstName)].id, "the loser got the winning board");
  assert.equal(res.r.outcome, "loss");
  assert.ok(res.at - fb.at >= 1600, `the results replaced the final board after ${res.at - fb.at} ms`);
  kim.emit("leaveMatch", {});
});

test("leaving during the final-board hold settles the duel first; no rematch before the result; a 1v1 credits it", async () => {
  const early = await player("Mo");
  const late = await player("Ned");
  early.emit("findMatch", { game: { id: "tictactoe" } });
  await next(early, "searching");
  const found = next(early, "matchFound");
  const boards = [next(early, "turnState"), next(late, "turnState")];
  late.emit("findMatch", { game: { id: "tictactoe" } });
  const { code } = await found;
  const [mo, ned] = byTurn((await Promise.all(boards))[0].state, ["Mo", early], ["Ned", late]); // mo: whoever moves first
  const from = credits.length;
  await fourMoves(mo, ned, code);

  const board = finalBoard(ned);
  mo.emit("turnAction", { code, action: { type: "claim", cell: 2, playerName: TTT_NAMES[4] } });
  await board;
  const proposal = arrives(ned, "proposalReceived", 300);
  mo.emit("proposeAgain", { code });
  assert.equal(await proposal, false, "a rematch was proposed before the result was out");

  const order = [];
  mo.on("matchResult", () => order.push("matchResult"));
  mo.on("opponentLeft", () => order.push("opponentLeft"));
  const result = next(mo, "matchResult");
  ned.emit("leaveMatch", { code });
  const r = await result;
  await wait(300);
  assert.equal(r.outcome, "win");
  assert.equal(r.yourScore, 300);
  assert.deepEqual(order, ["matchResult", "opponentLeft"]);
  const posted = credits.slice(from).filter((c) => c.game === "tictactoe");
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0].results.map((x) => x.score).sort((a, b) => a - b), [45, 300]);
});

test("leaving a running 1v1 Tic-Tac-Toe duel loses it: the player who stayed gets the win, its result, then opponentLeft", async () => {
  const early = await player("Mo");
  const late = await player("Ned");
  early.emit("findMatch", { game: { id: "tictactoe" } });
  await next(early, "searching");
  const found = next(early, "matchFound");
  const boards = [next(early, "turnState"), next(late, "turnState")];
  late.emit("findMatch", { game: { id: "tictactoe" } });
  const { code } = await found;
  const [first, second, firstName] = byTurn((await Promise.all(boards))[0].state, ["Mo", early], ["Ned", late]);
  const from = credits.length;
  const moved = next(second, "turnState");
  first.emit("turnAction", { code, action: { type: "claim", cell: 0, playerName: TTT_NAMES[0] } });
  await moved;

  const order = [];
  second.on("turnState", (d) => d.state.forfeitUid && order.push("board"));
  second.on("matchResult", () => order.push("matchResult"));
  const left = next(second, "opponentLeft").then((d) => { order.push("opponentLeft"); return d; });
  const result = next(second, "matchResult");
  first.emit("leaveMatch", { code });
  const [r, gone] = await Promise.all([result, left]);
  assert.deepEqual([r.outcome, r.yourScore, r.opponentScore, r.forfeit], ["win", 300, 0, true]);
  assert.deepEqual([gone.forfeit, gone.message], [true, "Your opponent left, so you win."]);
  assert.deepEqual(order, ["board", "matchResult", "opponentLeft"]);
  await wait(300);
  const posted = credits.slice(from).filter((c) => c.game === "tictactoe");
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0].results.map((x) => x.score).sort((a, b) => a - b), [0, 300]);
  assert.equal(posted[0].results.find((x) => x.score === 0).public_id, USERS[tok(firstName)].id, "the leaver was paid");
});

test("a dropped player keeps the turn in a Tic-Tac-Toe duel and plays on after coming back", async () => {
  const kim = await player("Kim");
  const lee = await player("Lee");
  const snap = await createRoom(kim, "tictactoe", 2);
  await join(lee, snap.code);
  const boards = [next(kim, "turnState"), next(lee, "turnState")];
  kim.emit("startRoomNow", { code: snap.code });
  const state = (await Promise.all(boards))[0].state;
  const [on, off, onName] = byTurn(state, ["Kim", kim], ["Lee", lee]);
  const passed = arrives(off, "turnState", 250);
  on.close();
  assert.equal(await passed, false, "the turn was passed when the player dropped");
  const back = await connect();
  const resumed = next(back, "turnState");
  back.emit("identify", { token: tok(onName) });
  assert.equal((await resumed).state.turnUid, state.turnUid);
  const moved = next(off, "turnState");
  back.emit("turnAction", { code: snap.code, action: { type: "claim", cell: 4, playerName: TTT_NAMES[0] } });
  assert.equal((await moved).state.board[4].ownerUid, state.turnUid);
  kim.emit("leaveMatch", {});
  back.emit("leaveMatch", {});
});

test("an event naming a room the relay does not know (it restarted) answers roomLeft; closed rooms and seated players stay quiet", async () => {
  const oli = await player("Oli");
  const events = [
    ["startRoomNow", {}], ["setRoomSize", { size: 3 }], ["changeFriendGame", { game: { id: "name-logo" } }],
    ["stopMatch", {}], ["restartRoom", {}], ["turnAction", { action: { type: "claim", cell: 0, playerName: "Kobe Bryant" } }],
    ["reportProgress", { round: 1, total: 5 }], ["proposeAgain", {}], ["proposeSwitch", { game: { id: "name-logo" } }],
    ["respondProposal", { accept: true }], ["cancelProposal", {}],
  ];
  for (const [event, payload] of events) {
    const gone = next(oli, "roomLeft", 1500);
    oli.emit(event, { code: 999999, ...payload });
    assert.match((await gone).message, /no longer running/, event);
  }
  const junk = arrives(oli, "roomLeft", 300);
  oli.emit("startRoomNow", { code: "abc" });
  assert.equal(await junk, false, "a junk code got an answer");

  // A room this relay closed itself: its members were told already, so a late event stays silent.
  const closed = await createRoom(oli, "name-logo", 2);
  oli.emit("leaveMatch", { code: closed.code });
  await wait(150);
  const stale = arrives(oli, "roomLeft", 400);
  oli.emit("startRoomNow", { code: closed.code });
  assert.equal(await stale, false, "a late event for a closed room got roomLeft");

  // Seated in another live room: a stray event naming an unknown room changes nothing.
  const live = await createRoom(oli, "name-logo", 2);
  const stray = arrives(oli, "roomLeft", 400);
  oli.emit("reportProgress", { code: 999999, round: 1, total: 5 });
  assert.equal(await stray, false, "a seated player was told they left");
  oli.emit("leaveMatch", { code: live.code });
});

// ---- identify naming the room the client's screen shows (a player who only waits sends nothing else) ----

test("identify with a room code the relay does not know (it restarted) answers roomLeft once; junk and no code answer nothing", async () => {
  const quin = await connect();
  let count = 0;
  quin.on("roomLeft", () => { count += 1; });
  const gone = next(quin, "roomLeft");
  quin.emit("identify", { token: tok("Quin"), code: 999999 });
  assert.match((await gone).message, /no longer running/);
  await wait(400);
  assert.equal(count, 1, "roomLeft was not sent exactly once");

  const silent = [{ code: "abc" }, { code: -1 }, { code: 0 }, { code: 1.5 }, { code: {} }, { code: null }, {}];
  for (const extra of silent) {
    const s = await connect();
    const told = arrives(s, "roomLeft", 300);
    s.emit("identify", { token: tok("Quin"), ...extra });
    assert.equal(await told, false, `${JSON.stringify(extra)} got an answer`);
  }
});

test("a seated player who reconnects and identifies with a room code resumes, whatever the code says", async () => {
  const rae = await player("Rae");
  let sam = await player("Sam");
  const snap = await createRoom(rae, "name-logo", 2);
  await join(sam, snap.code);

  for (const code of [snap.code, 999999]) {
    const back = await connect();
    const resumed = next(back, "resumeMatch");
    const told = arrives(back, "roomLeft", 500);
    sam.close();
    back.emit("identify", { token: tok("Sam"), code });
    const r = await resumed;
    assert.equal(r.code, snap.code);
    assert.equal(r.phase, "lobby");
    assert.equal(await told, false, `a seated player sending ${code} was told the room is gone`);
    sam = back;
  }
  rae.emit("leaveMatch", {});
});

test("a guest removed after the lobby grace who identifies with the room's code is told once, with the away message", async () => {
  const tess = await player("Tess");
  const uma = await player("Uma");
  const snap = await createRoom(tess, "name-logo", 3);
  const hostSeen = next(tess, "friendLobbyUpdate"); // drain the join update
  await join(uma, snap.code);
  await hostSeen;
  const offline = next(tess, "friendLobbyUpdate");
  uma.close();
  await offline;
  const freed = next(tess, "friendLobbyUpdate");
  assert.equal((await freed).members.length, 1); // the lobby grace (300 ms) ran out

  const uma2 = await connect();
  const told = [];
  uma2.on("roomLeft", (d) => told.push(d.message));
  uma2.emit("identify", { token: tok("Uma"), code: snap.code });
  await wait(500);
  assert.equal(told.length, 1, `roomLeft arrived ${told.length} times`);
  assert.match(told[0], /away too long/);
  tess.emit("leaveMatch", {});
});

test("identify with the code of a room the player left answers nothing", async () => {
  const vic = await player("Vic");
  const snap = await createRoom(vic, "name-logo", 2);
  vic.emit("leaveMatch", { code: snap.code });
  await wait(150);

  const vic2 = await connect();
  const told = arrives(vic2, "roomLeft", 400);
  vic2.emit("identify", { token: tok("Vic"), code: snap.code });
  assert.equal(await told, false, "a player who left was told the room is gone");
});
