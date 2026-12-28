// End to end: a real relay process with its PRODUCTION timing defaults (no GRACE_MS / LOBBY_GRACE_MS /
// MIN_FINISH_SCALE overrides), real socket.io clients and a fake Django. The other suites shorten or
// switch these off to run fast; this one proves the values players get:
//   • a positive score sooner after the round than anyone can finish the game counts as 0 (S-01);
//   • a lobby survives its host being away for longer than the old 10 s grace (S-06).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const NAMES = ["Ann", "Bob", "Cat", "Dan"];
const tok = (name) => `tok-${name}-`.padEnd(40, "x");
const USERS = Object.fromEntries(NAMES.map((n, i) => [tok(n), {
  id: n.toUpperCase().padEnd(6, "0"), username: n, email: `${n}@example.com`, points: 10 + i,
}]));

let backend, server, backendPort, serverPort;
const sockets = [];
const credits = []; // every /trivia/multiplayer-result/ body the relay posted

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
    if (req.url.startsWith("/trivia/")) { res.end(JSON.stringify({ series: [{ q: 1 }, { q: 2 }] })); return; }
    const user = USERS[(req.headers.authorization || "").replace("Bearer ", "")];
    res.statusCode = user ? 200 : 401;
    res.end(JSON.stringify(user ? { user } : { detail: "bad token" }));
  });
  await new Promise((r) => backend.listen(0, r));
  backendPort = backend.address().port;
  serverPort = await freePort();
  const env = { ...process.env, STANDIN: "off", PORT: String(serverPort), API_BASE_URL: `http://127.0.0.1:${backendPort}`,
    CORS_ORIGINS: "http://localhost:5173", DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: "", MULTIPLAYER_SHARED_SECRET: "relay-key" };
  for (const k of ["GRACE_MS", "LOBBY_GRACE_MS", "MIN_FINISH_SCALE", "ALLOW_HIDDEN_GAMES"]) delete env[k];
  server = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], { env, stdio: ["ignore", "pipe", "inherit"] });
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
const player = async (name) => { const s = await connect(); s.emit("identify", { token: tok(name) }); await wait(150); return s; };

test("a positive score sooner after the round than anyone can finish counts as 0; one after the floor counts", async () => {
  const ann = await player("Ann");
  const bob = await player("Bob");
  ann.emit("findMatch", { game: { id: "wordle" } });
  await next(ann, "searching");
  const found = next(ann, "matchFound");
  const rounds = [next(ann, "roundData"), next(bob, "roundData")];
  bob.emit("findMatch", { game: { id: "wordle" } });
  const { code } = await found;
  await Promise.all(rounds);
  const dealtAt = Date.now();
  const from = credits.length;

  // Ann claims the maximum the instant the word is dealt; Bob wins on his first guess after the
  // fastest honest finish (a typed word + the row flip + loader, index.js MIN_FINISH_MS.wordle = 2750 ms).
  ann.emit("submitScore", { code, score: 500, elapsedMs: 9000 });
  await wait(3000 - (Date.now() - dealtAt));
  const results = [next(ann, "matchResult"), next(bob, "matchResult")];
  bob.emit("submitScore", { code, score: 200, elapsedMs: 9500 });
  const [ra, rb] = await Promise.all(results);
  assert.equal(ra.yourScore, 0, "the instant 500 was kept");
  assert.equal(ra.outcome, "loss");
  assert.equal(rb.yourScore, 200, "an honest score after the floor was refused");
  assert.equal(rb.outcome, "win");
  await wait(300);
  const posted = credits.slice(from).flatMap((c) => c.results);
  assert.equal(posted.find((r) => r.public_id === USERS[tok("Ann")].id)?.score, 0, "the refused score was credited");
  assert.equal(posted.find((r) => r.public_id === USERS[tok("Bob")].id)?.score, 200);
  ann.emit("leaveMatch", { code });
});

test("a host away from the lobby longer than the old 10 s grace keeps the room (a phone sharing the code)", async () => {
  const cat = await player("Cat");
  const created = next(cat, "friendRoomCreated");
  cat.emit("createFriendRoom", { game: { id: "name-logo" }, size: 2 });
  const snap = await created;
  cat.close(); // the browser is suspended while the host is in a messaging app
  await wait(11000);

  const dan = await player("Dan");
  const joined = next(dan, "friendRoomJoined");
  dan.emit("joinFriendRoom", { code: snap.code });
  const lobby = await joined;
  assert.equal(lobby.members.length, 2);
  assert.equal(lobby.members.find((m) => m.isHost)?.online, false);

  const back = await connect();
  const resumed = next(back, "resumeMatch");
  back.emit("identify", { token: tok("Cat") });
  const r = await resumed;
  assert.equal(r.phase, "lobby");
  assert.equal(r.code, snap.code);
  assert.equal(r.role, "host");
  back.emit("leaveMatch", { code: snap.code });
});
