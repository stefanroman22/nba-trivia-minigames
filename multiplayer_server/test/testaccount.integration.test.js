// The live match check's hidden test players (Django: CustomUser.is_test, only in their own /api/me/ answer): refused by
// findMatch, free to play a private room together, and never shown as test accounts to anyone.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const tok = (name) => `tok-${name}-`.padEnd(40, "x");
const user = (name, extra = {}) => [tok(name), { id: name.toUpperCase().padEnd(6, "0"), username: name, email: `${name}@example.com`, points: 10, rank: "Rookie", ...extra }];
const USERS = Object.fromEntries([user("TestA", { is_test: true }), user("TestB", { is_test: true }), user("Ann"), user("Bob")]);

let backend, server, serverPort;
const sockets = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});

test.before(async () => {
  backend = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url.startsWith("/trivia/")) { res.end(JSON.stringify({ series: [{ q: 1 }, { q: 2 }] })); return; }
    const me = USERS[(req.headers.authorization || "").replace("Bearer ", "")];
    res.statusCode = me ? 200 : 401;
    res.end(JSON.stringify(me ? { user: me } : { detail: "bad token" }));
  });
  await new Promise((r) => backend.listen(0, r));
  serverPort = await freePort();
  server = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: { ...process.env, PORT: String(serverPort), API_BASE_URL: `http://127.0.0.1:${backend.address().port}`, CORS_ORIGINS: "http://localhost:5173", DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: "" },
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

/** An identified player; `got` keeps every event it receives, in order. */
const player = (name) => new Promise((resolve, reject) => {
  const s = io(`http://127.0.0.1:${serverPort}`, { transports: ["websocket"], reconnection: false, timeout: 4000 });
  sockets.push(s);
  s.got = [];
  s.onAny((event, payload) => s.got.push([event, payload]));
  s.on("connect", () => { s.emit("identify", { token: tok(name) }); resolve(s); });
  s.on("connect_error", reject);
});
const next = (s, event, ms = 4000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
});
const events = (s) => s.got.map(([event]) => event);

test("findMatch refuses a test account, and a real player waiting for the same game stays unmatched", async () => {
  const ann = await player("Ann");
  const searching = next(ann, "searching");
  ann.emit("findMatch", { game: { id: "series-winner" } });
  await searching;
  const a = await player("TestA");
  const refused = next(a, "matchError");
  a.emit("findMatch", { game: { id: "series-winner" } });
  assert.equal((await refused).message, "Test accounts can't play random matches.");
  await wait(3500); // past the relay's 3 s queue sweep, which pairs anyone left waiting
  assert.ok(!events(a).includes("matchFound") && !events(a).includes("searching"), events(a).join());
  assert.ok(!events(ann).includes("matchFound"), events(ann).join());
  // Ann's queue still works: the next real player is paired with her.
  const bob = await player("Bob");
  const found = Promise.all([next(ann, "matchFound"), next(bob, "matchFound")]);
  bob.emit("findMatch", { game: { id: "series-winner" } });
  const [annFound] = await found;
  assert.equal(annFound.opponent.username, "Bob");
  ann.emit("leaveMatch", { code: annFound.code });
});

test("two test accounts play a private room, and nothing they receive says is_test", async () => {
  const a = await player("TestA");
  const b = await player("TestB");
  const created = next(a, "friendRoomCreated");
  a.emit("createFriendRoom", { game: { id: "series-winner" } });
  const { code } = await created;
  const joined = next(b, "friendRoomJoined");
  b.emit("joinFriendRoom", { code });
  await joined;
  const rounds = Promise.all([next(a, "roundData"), next(b, "roundData")]);
  a.emit("startRoomNow", { code });
  await rounds;
  const results = Promise.all([next(a, "matchResult"), next(b, "matchResult")]);
  a.emit("submitScore", { code, score: 0, elapsedMs: 9000 });
  b.emit("submitScore", { code, score: 0, elapsedMs: 9500 });
  await results;
  for (const s of [a, b]) {
    assert.ok(events(s).includes("matchFound"));
    assert.ok(!JSON.stringify(s.got).includes("is_test"), "the flag reached a player");
  }
  a.emit("leaveMatch", { code });
});
