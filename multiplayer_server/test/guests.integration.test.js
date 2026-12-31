// End to end: visitors without an account on a real relay process, real socket.io clients and a fake Django.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const TOKEN = "tok-ann".padEnd(40, "x");
const ANN = { id: "ANN222", username: "Ann", email: "ann@example.com", points: 10, rank: "Rookie" };
const GAME = { id: "name-logo" };
const credits = [];     // every result the relay posted
const nameChecks = [];  // every name it asked Django about, with the key it showed
let backend, backendPort, relay, offRelay;
const sockets = [];

const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const body = (req) => new Promise((resolve) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => resolve(JSON.parse(raw))); });

async function startRelay(env = {}) {
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: {
      ...process.env, PORT: String(port), API_BASE_URL: `http://127.0.0.1:${backendPort}`, CORS_ORIGINS: "http://localhost:5173",
      DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: "", MULTIPLAYER_SHARED_SECRET: "relay-key", LOBBY_GRACE_MS: "600", GRACE_MS: "600",
      STANDIN: "off", MIN_FINISH_SCALE: "0", GUEST_LIVE_PER_ADDRESS: "3", ...env,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on("data", (d) => String(d).includes("Multiplayer server on") && resolve());
    proc.once("exit", () => reject(new Error("server exited early")));
  });
  return { port, proc };
}

test.before(async () => {
  backend = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/trivia/multiplayer-result/") {
      const b = await body(req);
      credits.push(...b.results);
      return res.end(JSON.stringify({ ok: true, results: b.results.map((r) => ({ public_id: r.public_id, awarded: r.score, points: 1, rank: "Rookie" })) }));
    }
    if (req.url === "/api/check-name/") {
      const { username } = await body(req);
      nameChecks.push({ username, key: req.headers["x-relay-key"] });
      if (username === "Down") { res.statusCode = 500; return res.end("{}"); }
      return res.end(JSON.stringify(username === "Rude" ? { ok: false, error: "That name isn't allowed." } : { ok: true }));
    }
    if (req.url.startsWith("/trivia/")) return res.end(JSON.stringify({ series: [{ q: 1 }, { q: 2 }] }));
    const known = req.headers.authorization === `Bearer ${TOKEN}`;
    res.statusCode = known ? 200 : 401;
    res.end(JSON.stringify(known ? { user: ANN } : {}));
  });
  await new Promise((r) => backend.listen(0, r));
  backendPort = backend.address().port;
  relay = await startRelay();
  offRelay = await startRelay({ GUEST_PLAY: "off" });
});
test.after(() => {
  sockets.forEach((s) => s.close());
  relay?.proc.kill();
  offRelay?.proc.kill();
  backend?.close();
});

let made = 0;
const newKey = () => (++made).toString(16).padStart(64, "a");
/** Each caller names its address, as Railway's proxy would; by default every socket has its own. */
const connect = ({ port = relay.port, address = `10.0.0.${++made}` } = {}) => new Promise((resolve, reject) => {
  const s = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false, forceNew: true, extraHeaders: { "x-forwarded-for": address } });
  sockets.push(s);
  s.on("connect", () => resolve(s));
  s.on("connect_error", (e) => reject(new Error(`connect failed: ${e.message}`)));
});
const next = (s, event, ms = 4000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
});
const arrives = async (s, event, ms = 400) => next(s, event, ms).then(() => true, () => false);
const identify = (s, key, name) => { const r = next(s, "identified"); s.emit("identify", { guest: { key, name } }); return r; };
async function guest(name = "Guest1234", opts) {
  const s = await connect(opts);
  const key = newKey();
  s.me = await identify(s, key, name);
  s.key = key;
  return s;
}
async function ann(opts) { const s = await connect(opts); s.emit("identify", { token: TOKEN }); await wait(150); return s; }
async function room(host, ...others) {
  const created = next(host, "friendRoomCreated");
  host.emit("createFriendRoom", { game: GAME, size: 2 });
  const { code } = await created;
  let snap;
  for (const o of others) {
    const joined = [next(o, "friendRoomJoined"), next(host, "friendLobbyUpdate")];
    o.emit("joinFriendRoom", { code });
    [snap] = await Promise.all(joined);
  }
  return { code, snap };
}
/** Pairs two sockets in a random 1v1 and plays it: `a` scores 50, `b` 30. */
async function play1v1(a, b) {
  const found = [next(a, "matchFound"), next(b, "matchFound")];
  const dealt = [next(a, "roundData"), next(b, "roundData")];
  a.emit("findMatch", { game: GAME });
  await next(a, "searching");
  b.emit("findMatch", { game: GAME });
  const [fa, fb] = await Promise.all(found);
  await Promise.all(dealt);
  const results = [next(a, "matchResult"), next(b, "matchResult")];
  a.emit("submitScore", { code: fa.code, score: 50, elapsedMs: 9000 });
  b.emit("submitScore", { code: fa.code, score: 30, elapsedMs: 9000 });
  return { fa, fb, results: await Promise.all(results) };
}

test("a guest gets a player id that is no account's, the same one for the same key", async () => {
  const a = await guest("Guest1234");
  assert.match(a.me.id, /^guest-[0-9a-f]{20}$/);
  assert.equal(a.me.username, "Guest1234");
  assert.ok(!JSON.stringify(a.me).includes(a.key), "the key came back over the wire");
  const again = await connect();
  assert.equal((await identify(again, a.key, "Guest1234")).id, a.me.id);
  assert.notEqual((await guest()).me.id, a.me.id);
});

test("a made-up key is refused", async () => {
  for (const key of ["", "abc", { toString: 1 }, "guest-0123", "A".repeat(64)]) {
    const s = await connect();
    const refused = next(s, "identifyError");
    s.emit("identify", { guest: { key, name: "Guest1234" } });
    assert.equal((await refused).code, "invalid_guest");
  }
});

test("a bad token never becomes a guest", async () => {
  const s = await connect();
  const refused = next(s, "identifyError");
  s.emit("identify", { token: "nope", guest: { key: newKey(), name: "Guest1234" } });
  assert.equal((await refused).code, "invalid_token");
  const err = next(s, "matchError");
  s.emit("findMatch", { game: GAME });
  assert.match((await err).message, /signed in/);
});

test("a guest's own total is shown to the opponent, cleaned, and kept fresh for the next game", async () => {
  const withPoints = async (points) => {
    const s = await connect();
    s.key = newKey();
    const known = next(s, "identified");
    s.emit("identify", { guest: { key: s.key, name: "Guest1234", points } });
    s.me = await known;
    return s;
  };
  /** What an opponent is told about a guest who sent `points`. */
  const shown = async (points) => {
    const [a, b] = [await withPoints(points), await guest()];
    const { fb, results } = await play1v1(a, b);
    assert.equal(results[0].outcome, "win");
    [a, b].forEach((s) => s.emit("leaveMatch", { code: fb.code }));
    return fb.opponents[0].points;
  };
  for (const [sent, seen] of [[740, 740], [12.9, 12], [-5, 0], [1e12, 99999], ["740", null], [{ a: 1 }, null], [undefined, null]]) {
    assert.equal(await shown(sent), seen, `sent ${JSON.stringify(sent)}`);
  }

  const [a, b] = [await withPoints(100), await withPoints(5)];
  const { fa } = await play1v1(a, b);
  assert.equal(fa.opponents[0].points, 5);
  a.emit("guestPoints", { points: 150 });
  b.emit("guestPoints", { points: "a lot" }); // dropped: the last good one stays
  const again = [next(a, "matchRestart"), next(b, "matchRestart")];
  a.emit("proposeAgain", { code: fa.code });
  await next(b, "proposalReceived");
  b.emit("respondProposal", { code: fa.code, accept: true });
  const [ra, rb] = await Promise.all(again);
  assert.deepEqual([ra.opponents.map((o) => o.points), rb.opponents.map((o) => o.points)], [[5], [150]]);
});

test("two guests play a 1v1 to the end; nothing is credited", async () => {
  credits.length = 0;
  const { fa, results } = await play1v1(await guest("Guest1111"), await guest("Guest2222"));
  assert.deepEqual({ ...fa.opponent, id: null }, { id: null, guest: true, masked: true, username: "Guest2222", photo_version: 0, rank: null, points: null });
  assert.deepEqual(results.map((r) => r.outcome), ["win", "loss"]);
  await wait(100);
  assert.deepEqual(credits, []);
});

test("an account playing a guest elsewhere is credited, alone", async () => {
  credits.length = 0;
  const a = await ann();
  const withheld = arrives(a, "pointsWithheld");
  await play1v1(a, await guest());
  await wait(100);
  assert.deepEqual(credits.map((c) => [c.public_id, c.score]), [["ANN222", 50]]);
  assert.equal(await withheld, false);
  a.emit("leaveMatch", {});
  await wait(100);
  a.close();
});

test("an account playing a guest on its own network is not credited, and is told", async () => {
  credits.length = 0;
  const a = await ann({ address: "203.0.113.9" });
  const withheld = next(a, "pointsWithheld");
  await play1v1(a, await guest("Guest1234", { address: "203.0.113.9, 10.1.1.1" }));
  assert.match((await withheld).message, /own network/);
  await wait(100);
  assert.deepEqual(credits, []);
  a.emit("leaveMatch", {});
  await wait(100);
  a.close();
});

test("names: Django is asked with the relay's key, a refused or unchecked name is not used", async () => {
  nameChecks.length = 0;
  const s = await connect();
  const key = newKey();
  assert.equal((await identify(s, key, "Hooper")).username, "Hooper");
  assert.deepEqual(nameChecks, [{ username: "Hooper", key: "relay-key" }]);
  const rude = await identify(s, key, "Rude");
  assert.equal(rude.username, "Hooper");
  assert.equal(rude.nameError, "That name isn't allowed.");
  const down = await identify(s, key, "Down");
  assert.equal(down.username, "Hooper");
  assert.match(down.nameError, /Try again/);
  const bad = await identify(s, key, "a b<script>");
  assert.match(bad.nameError, /3 to 20/);
  assert.equal(nameChecks.length, 3);
  // Refused on the way in: known by a default name, never by the refused one.
  const t = await connect();
  assert.match((await identify(t, newKey(), "Rude")).username, /^Guest\d{4}$/);
  const u = await connect();
  assert.match((await identify(u, newKey(), undefined)).username, /^Guest\d{4}$/);
});

test("a guest renames in the lobby and the others see it; not once the game started", async () => {
  const host = await guest("Guest1111");
  const other = await guest("Guest2222");
  const { code } = await room(host, other);
  const seen = next(host, "friendLobbyUpdate");
  assert.equal((await identify(other, other.key, "Dunker")).username, "Dunker");
  assert.deepEqual((await seen).members.map((m) => m.username), ["Guest1111", "Dunker"]);
  const found = next(host, "matchFound");
  host.emit("startRoomNow", { code });
  assert.equal((await found).opponent.username, "Dunker");
  const late = await identify(other, other.key, "Sneaky");
  assert.equal(late.username, "Dunker");
  assert.match(late.nameError, /once the game is over/);
});

test("a guest who drops resumes their seat with their key; the id alone does not", async () => {
  const host = await guest("Guest1111");
  const other = await guest("Guest2222");
  const { code } = await room(host, other);
  other.close();
  await wait(100);
  const thief = await connect();
  const refused = next(thief, "identifyError");
  thief.emit("identify", { guest: { key: other.me.id, name: "Guest2222" }, code });
  assert.equal((await refused).code, "invalid_guest");
  const back = await connect();
  const resumed = next(back, "resumeMatch");
  await identify(back, other.key, "Guest2222");
  assert.equal((await resumed).lobby.members.length, 2);
});

test("a second tab takes over the guest's seat", async () => {
  const host = await guest("Guest1111");
  const { code } = await room(host);
  const tab = await connect();
  const resumed = next(tab, "resumeMatch");
  await identify(tab, host.key, "Guest1111");
  assert.equal((await resumed).role, "host");
  const left = arrives(tab, "friendLobbyUpdate");
  host.emit("setRoomSize", { code, size: 4 });
  assert.equal(await left, false, "the replaced tab still acted for the player");
});

test("logging in on the same connection gives up the guest's seat", async () => {
  const host = await guest("Guest1111");
  const other = await guest("Guest2222");
  await room(host, other);
  const update = next(host, "friendLobbyUpdate");
  other.emit("identify", { token: TOKEN });
  assert.deepEqual((await update).members.map((m) => m.username), ["Guest1111"]);
  other.close();
  await wait(100);
});

test("guests share a limit per address, on how many are online and on codes tried", async () => {
  const address = "198.51.100.7";
  const here = [await guest("Guest1111", { address }), await guest("Guest2222", { address }), await guest("Guest3333", { address })];
  const s = await connect({ address });
  const refused = next(s, "identifyError");
  s.emit("identify", { guest: { key: newKey(), name: "Guest4444" } });
  assert.equal((await refused).code, "guest_limit");
  // Eight tries each is within every guest's own limit; together they reach the address's.
  const answers = [];
  for (const g of [...here]) {
    for (let i = 0; i < 8; i++) { const e = next(g, "friendJoinError"); g.emit("joinFriendRoom", { code: 123456 }); answers.push((await e).message); }
  }
  assert.ok(answers.every((m) => /No room found/.test(m)));
  here[0].close();
  await wait(100);
  const fresh = await guest("Guest5555", { address });
  const e = next(fresh, "friendJoinError");
  fresh.emit("joinFriendRoom", { code: 123456 });
  assert.match((await e).message, /Too many attempts/);
});

test("one IPv6 home is one address", () => {
  const { addressOf } = require("../src/guests");
  const at = (ip) => addressOf({ handshake: { headers: { "x-forwarded-for": ip }, address: "x" } });
  assert.equal(at("2001:db8:1:2:aaaa::1"), at("2001:0DB8:1:2:bbbb:1:2:3"));
  assert.notEqual(at("2001:db8:1:2::1"), at("2001:db8:1:3::1"));
  assert.equal(at("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(addressOf({ handshake: { headers: {}, address: "::ffff:127.0.0.1" } }), "127.0.0.1");
});

test("GUEST_PLAY=off refuses guests and still takes accounts", async () => {
  const s = await connect({ port: offRelay.port });
  const refused = next(s, "identifyError");
  s.emit("identify", { guest: { key: newKey(), name: "Guest1234" } });
  assert.equal((await refused).code, "guests_off");
  const a = await ann({ port: offRelay.port });
  await room(a);
});
