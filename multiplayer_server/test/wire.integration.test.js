// End to end: a real relay process, real socket.io clients and a fake Django — what goes on the wire:
// `remainingMs` on every turn state (clients count down from it, so a wrong device clock does not
// matter) and `photo_version` instead of the image in every player object (MULTIPLAYER_CONSTRAINTS MP-2).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const PHOTO = "data:image/jpeg;base64," + "A".repeat(30000); // what /api/me/ inlines for a real photo
const PHOTO_FIELDS = {
  Ann: { profile_photo: PHOTO, photo_version: 3 },
  Bob: { profile_photo: PHOTO, photo_version: 3 },
  Cat: { profile_photo: PHOTO }, // a Django from before `photo_version`
};
const NAMES = ["Ann", "Bob", "Cat", "Dan", "Eve", "Gus", "Hank", "Ivy", "Jay", "Kim"];
const tok = (name) => `tok-${name}-`.padEnd(40, "x");
const idOf = (name) => name.toUpperCase().padEnd(6, "0");
const USERS = Object.fromEntries(NAMES.map((n, i) => [tok(n), {
  id: idOf(n), username: n, email: `${n}@example.com`, points: 10 + i, ...PHOTO_FIELDS[n],
}]));

let backend, server, backendPort, serverPort;
const sockets = [];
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
    if (req.url.startsWith("/questions/")) {
      const file = questionFile(req.url);
      res.statusCode = file ? 200 : 404;
      res.end(JSON.stringify(file ?? {}));
      return;
    }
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

/** A connected client; everything it receives is kept in `s.seen` as { event, payload }. */
const connect = () => new Promise((resolve, reject) => {
  const s = io(`http://127.0.0.1:${serverPort}`, { transports: ["websocket"], reconnection: false, timeout: 4000 });
  sockets.push(s);
  s.seen = [];
  s.onAny((event, payload) => s.seen.push({ event, payload }));
  s.on("connect", () => resolve(s));
  s.on("connect_error", (e) => reject(new Error(`connect failed: ${e.message}`)));
});
const next = (s, event, ms = 4000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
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
const assertSmall = (payload, what) => {
  const bytes = Buffer.byteLength(JSON.stringify(payload));
  assert.ok(bytes < 2048, `${what} is ${bytes} bytes`);
};
const versions = (players) => Object.fromEntries(players.map((p) => [p.username, p.photo_version]));

test("a Tic-Tac-Toe duel: every turn state carries the time left, and no message carries a photo", async () => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  const { code } = await createRoom(ann, "tictactoe", 2);
  const lobbyUpdate = next(ann, "friendLobbyUpdate");
  const joined = await join(bob, code);
  const updated = await lobbyUpdate;

  const founds = [next(ann, "matchFound"), next(bob, "matchFound")];
  const firstState = next(ann, "turnState").then(({ state }) => ({ state, at: Date.now() }));
  ann.emit("startRoomNow", { code });
  const [annFound, bobFound] = await Promise.all(founds);
  const { state, at } = await firstState;

  // The time left, next to the relay-clock deadline that older clients still read.
  assert.equal(typeof state.remainingMs, "number");
  assert.ok(state.remainingMs > 24000 && state.remainingMs <= 25000, `remainingMs ${state.remainingMs}`);
  assert.equal(typeof state.deadlineTs, "number");
  assert.ok(Math.abs(state.deadlineTs - at - state.remainingMs) < 1000, "remainingMs and deadlineTs disagree");

  // A device whose clock is 90 s behind: receipt time + remainingMs still shows 25 s.
  const deviceNow = at - 90000;
  const deviceDeadline = deviceNow + state.remainingMs;
  assert.equal(Math.ceil((deviceDeadline - deviceNow) / 1000), 25);
  assert.ok(Math.ceil((state.deadlineTs - deviceNow) / 1000) >= 114, "the relay's deadline read on that device is 90 s off");

  // `first` owns the opening turn. Bob's seat moves to a second socket below, so look sockets up by id.
  const seat = { [idOf("Ann")]: ann, [idOf("Bob")]: bob };
  const first = state.turnUid;
  const second = Object.keys(seat).find((id) => id !== first);
  let move = 0;
  const claim = (uid, cell) =>
    seat[uid].emit("turnAction", { code, action: { type: "claim", cell, playerName: TTT_NAMES[move++] } });

  const afterClaim = next(ann, "turnState");
  claim(first, 0);
  const { state: turn2 } = await afterClaim;
  assert.equal(turn2.turnUid, second);
  assert.ok(turn2.remainingMs > 24000 && turn2.remainingMs <= 25000, `the next turn starts at ${turn2.remainingMs}`);

  // Resume mid-turn: the time left now, not the time left when the turn was dealt.
  await wait(500);
  const bob2 = await connect();
  const resumed = next(bob2, "resumeMatch");
  const resumedTurn = next(bob2, "turnState");
  bob2.emit("identify", { token: tok("Bob") });
  await resumed;
  const { state: left } = await resumedTurn;
  assert.ok(left.remainingMs > 0 && left.remainingMs <= turn2.remainingMs - 400,
    `resumed with ${left.remainingMs} of ${turn2.remainingMs}`);
  seat[idOf("Bob")] = bob2;

  assertSmall(joined, "friendRoomJoined");
  assertSmall(updated, "friendLobbyUpdate");
  assertSmall(annFound, "the host's matchFound");
  assertSmall(bobFound, "the guest's matchFound");

  // Play it out: `first` takes the top row.
  for (const [uid, cell] of [[second, 3], [first, 1], [second, 4]]) {
    const applied = next(ann, "turnState");
    claim(uid, cell);
    await applied;
  }
  const results = [next(ann, "matchResult", 6000), next(bob2, "matchResult", 6000)];
  claim(first, 2);
  const [annResult, bobResult] = await Promise.all(results);

  assert.equal(annFound.opponent.photo_version, 3);
  assert.equal(bobFound.opponent.photo_version, 3);
  for (const r of [annResult, bobResult]) assert.deepEqual(versions(r.standings), { Ann: 3, Bob: 3 });

  const seen = [ann, bob, bob2].flatMap((s) => s.seen);
  const events = new Set(seen.map((m) => m.event));
  for (const e of ["friendRoomJoined", "friendLobbyUpdate", "matchFound", "turnState", "resumeMatch", "matchResult"]) {
    assert.ok(events.has(e), `${e} was never received, so it was not checked`);
  }
  for (const { event, payload } of seen) {
    const raw = JSON.stringify(payload) ?? "";
    assert.ok(!raw.includes("data:image"), `${event} carries an inline image`);
    assert.ok(!raw.includes('"profile_photo"'), `${event} carries profile_photo`);
  }
  ann.emit("leaveMatch", { code });
});

test("a duel is played in the open: the other player sees the picked square and a wrong answer, never its name", async () => {
  const jay = await player("Jay");
  const kim = await player("Kim");
  const { code } = await createRoom(jay, "tictactoe", 2);
  await join(kim, code);
  const dealt = [next(jay, "turnState"), next(kim, "turnState")];
  jay.emit("startRoomNow", { code });
  const [{ state }] = await Promise.all(dealt);
  assert.equal(state.starterUid, state.turnUid);
  const [on, off] = state.turnUid === idOf("Jay") ? [jay, kim] : [kim, jay];
  const act = (s, action) => s.emit("turnAction", { code, action });
  const since = async (run) => {
    const marks = [on, off].map((s) => s.seen.length);
    await run();
    await wait(120);
    return [on, off].map((s, i) => s.seen.slice(marks[i]).map((m) => [m.event, m.payload]));
  };

  assert.deepEqual(await since(() => act(on, { type: "select", cell: 4, steal: false })), [[], [["turnPick", { code, cell: 4 }]]]);
  assert.deepEqual(await since(() => act(on, { type: "select", cell: null })), [[], [["turnPick", { code, cell: null }]]]);
  // Nothing at all: the same again, not their turn, no such square, nothing there to steal.
  assert.deepEqual(await since(() => {
    act(on, { type: "select", cell: null });
    act(off, { type: "select", cell: 3 });
    for (const cell of [9, -1, 1.5, "4", {}, true]) act(on, { type: "select", cell });
    act(on, { type: "select", cell: 4, steal: true });
  }), [[], []]);

  await since(() => act(on, { type: "select", cell: 4 }));
  const [mine, theirs] = await since(() => act(on, { type: "claim", cell: 4, playerName: "Nobody Special" }));
  assert.deepEqual(mine, [["turnReject", { message: "Nobody Special doesn't fit that square." }]]);
  assert.deepEqual(theirs, [["turnMiss", { code, cell: 4 }]]);

  // Right: the turn state as ever, to both, on the clock of a new turn.
  const [a, b] = await since(() => act(on, { type: "claim", cell: 4, playerName: TTT_NAMES[0] }));
  assert.deepEqual([a, b].map((l) => l.map(([e]) => e)), [["turnState"], ["turnState"]]);
  const after = b[0][1].state;
  assert.deepEqual([after.board[4].playerName, after.board[4].ownerUid, after.turnUid !== state.turnUid], [TTT_NAMES[0], state.turnUid, true]);

  // Already on the board is wrong too, and a taken square can only be picked to steal it.
  act(off, { type: "select", cell: 4 });
  const [seen] = await since(() => act(off, { type: "claim", cell: 0, playerName: TTT_NAMES[0] }));
  assert.deepEqual(seen, [["turnMiss", { code, cell: 0 }]]);
  assert.deepEqual((await since(() => act(off, { type: "select", cell: 4, steal: true })))[0], [["turnPick", { code, cell: 4 }]]);
  // Steal mode is left: the square is let go for the other player too. Without `steal`, a taken square is no pick at all.
  assert.deepEqual((await since(() => act(off, { type: "select", cell: null, steal: false })))[0], [["turnPick", { code, cell: null }]]);
  assert.deepEqual((await since(() => act(off, { type: "select", cell: 4, steal: false })))[0], []);
  // Only the player on turn can act, whatever their page lets them press.
  const [early, unseen] = await since(() => {
    for (const type of ["claim", "steal"]) act(on, { type, cell: 4, playerName: TTT_NAMES[1] });
    act(on, { type: "select", cell: 4, steal: true });
  });
  assert.deepEqual(early, [1, 2].map(() => ["turnReject", { message: "It isn't your turn." }]));
  assert.deepEqual(unseen, []);
  jay.emit("leaveMatch", { code });
});

test("lobby members carry photo_version: 1 for a photo of unknown version (old Django), 0 for no photo", async () => {
  const cat = await player("Cat");
  const dan = await player("Dan");
  const eve = await player("Eve");
  const { code } = await createRoom(cat, "name-logo", 3);
  await join(dan, code);
  const joined = await join(eve, code);
  assert.deepEqual(versions(joined.members), { Cat: 1, Dan: 0, Eve: 0 });
  assertSmall(joined, "friendRoomJoined");
  cat.emit("leaveMatch", { code });
});

test("an Imposter round tells every player the time left on the step", async () => {
  const gus = await player("Gus");
  const hank = await player("Hank");
  const ivy = await player("Ivy");
  const { code } = await createRoom(gus, "imposter", 3);
  await join(hank, code);
  await join(ivy, code);
  const turns = [gus, hank, ivy].map((s) => next(s, "turnState"));
  gus.emit("startRoomNow", { code });
  for (const { state } of await Promise.all(turns)) {
    assert.ok(state.remainingMs > 44000 && state.remainingMs <= 45000, `remainingMs ${state.remainingMs}`);
    assert.equal(typeof state.deadlineTs, "number");
  }
  gus.emit("leaveMatch", { code });
});
