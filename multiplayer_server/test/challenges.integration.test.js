// End to end: a real relay, real clients and a fake Django: challenging a friend, and looking for a series.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));

const NAMES = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jay", "Kim", "Lee", "Mo", "Ned", "Oli", "Pat", "Quin", "Rae", "Sam", "Tess", "Uma", "Vic"];
const idOf = (name) => name.toUpperCase().padEnd(6, "0");
const tok = (name) => `tok-${name}-`.padEnd(40, "x");
const nameOfToken = (t) => NAMES.find((n) => tok(n) === t);
// Everyone is friends with everyone, except Vic.
const friendsOf = (name) => (name === "Vic" ? [] : NAMES.filter((n) => n !== name && n !== "Vic"));
const CAPS = ["series", "challenge"];
let backend, server, port;
const sockets = [];
const credits = [];

const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  backend = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    const url = new URL(req.url, "http://x");
    const name = nameOfToken((req.headers.authorization || "").replace("Bearer ", ""));
    if (url.pathname === "/trivia/multiplayer-result/") {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => { credits.push(JSON.parse(raw)); res.end(JSON.stringify({ results: [] })); });
      return;
    }
    if (url.pathname === "/api/search-friends/") {
      const q = url.searchParams.get("q");
      res.end(JSON.stringify({ results: friendsOf(name).map((n) => ({ id: idOf(n), username: n })).filter((r) => !q || r.id.includes(q)) }));
      return;
    }
    if (url.pathname.startsWith("/trivia/")) { res.end(JSON.stringify({ series: [{ q: 1 }] })); return; }
    res.statusCode = name ? 200 : 401;
    res.end(JSON.stringify(name ? { user: { id: idOf(name), username: name, points: 10 } } : {}));
  });
  await new Promise((r) => backend.listen(0, r));
  port = await freePort();
  server = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: {
      ...process.env, PORT: String(port), API_BASE_URL: `http://127.0.0.1:${backend.address().port}`, CORS_ORIGINS: "http://localhost:5173",
      DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: "", MULTIPLAYER_SHARED_SECRET: "k", STANDIN: "off", MIN_FINISH_SCALE: "0", REVEAL_MS: "60", CHALLENGE_MS: "900", GRACE_MS: "300",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (d) => String(d).includes("Multiplayer server on") && resolve());
    server.once("exit", () => reject(new Error("server exited early")));
  });
});
test.after(() => { sockets.forEach((s) => s.close()); server?.kill(); backend?.close(); });

const page = async (name, extra = {}) => {
  const s = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false });
  sockets.push(s);
  await new Promise((r) => s.on("connect", r));
  s.emit("identify", { token: tok(name), caps: CAPS, ...extra });
  await wait(120);
  return s;
};
const next = (s, event, ms = 3000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
});
const arrives = (s, event, ms = 300) => next(s, event, ms).then(() => true, () => false);
const challenge = async (s, to, what = { game: { id: "name-logo", name: "Name the NBA Club" } }) => {
  const sent = next(s, "challengeSent");
  s.emit("challengeFriend", { to: idOf(to), ...what });
  return sent;
};
const refusal = async (s, payload) => {
  const p = next(s, "challengeError");
  s.emit("challengeFriend", { game: { id: "name-logo" }, ...payload });
  return (await p).message;
};

test("a friend on any page gets the challenge, accepts, and both play a 1v1 that pays", async () => {
  const ann = await page("Ann");
  const bob = await page("Bob", { watch: true });
  const got = next(bob, "challengeReceived");
  const sent = await challenge(ann, "Bob");
  const c = await got;
  assert.equal(c.from.username, "Ann");
  assert.equal(c.gameName, "Name the NBA Club");
  assert.equal(sent.to.username, "Bob");
  const [a, b, ended] = [next(ann, "matchFound"), next(bob, "matchFound"), next(ann, "challengeEnded")];
  // The page only watched: it takes the seat first, as the site does.
  bob.emit("identify", { token: tok("Bob"), caps: CAPS });
  bob.emit("answerChallenge", { id: c.id, accept: true });
  const [fa, fb] = await Promise.all([a, b]);
  assert.equal((await ended).reason, null);
  assert.equal(fa.code, fb.code);
  assert.equal(fa.roomType, "match");
  assert.equal(fa.challenge, true);
  assert.equal(fa.game.id, "name-logo");
  await wait(100);
  ann.emit("submitScore", { code: fa.code, score: 30, elapsedMs: 1000 });
  bob.emit("submitScore", { code: fa.code, score: 20, elapsedMs: 1000 });
  await next(ann, "matchResult");
  await wait(100);
  assert.deepEqual(credits.at(-1).results.map((r) => r.score).sort(), [20, 30]);
  assert.equal(credits.at(-1).mode, "match");
  assert.match(await refusal(ann, { to: idOf("Cat") }), /already in a match/);
  const cat = await page("Cat");
  assert.match(await refusal(cat, { to: idOf("Bob") }), /in a match right now/);
  const seen = await new Promise((r) => cat.emit("friendsOnline", {}, r));
  assert.deepEqual([seen.online.sort(), seen.busy.sort()], [["ANN000", "BOB000"], ["ANN000", "BOB000"]]);
});

test("declined, unanswered and withdrawn challenges each tell the right side", async () => {
  const dan = await page("Dan");
  const eve = await page("Eve", { watch: true });
  const eve2 = await page("Eve", { watch: true });
  let c = await challenge(dan, "Eve");
  let [closed, ended] = [next(eve2, "challengeClosed"), next(dan, "challengeEnded")];
  eve.emit("answerChallenge", { id: c.id, accept: false });
  assert.equal((await closed).id, c.id, "the other tab's notice goes too");
  assert.deepEqual(await ended, { id: c.id, reason: "declined", name: "Eve" });

  [closed, ended] = [next(eve, "challengeClosed"), next(dan, "challengeEnded")];
  c = await challenge(dan, "Eve");
  assert.equal((await ended).reason, "expired");
  await closed;

  c = await challenge(dan, "Eve");
  closed = next(eve, "challengeClosed");
  dan.emit("cancelChallenge", { id: c.id });
  assert.equal((await closed).id, c.id);
});

test("only friends who are here, one at a time, and not without end", async () => {
  const fay = await page("Fay");
  assert.match(await refusal(fay, { to: idOf("Vic") }), /only challenge your friends/);
  assert.match(await refusal(fay, { to: idOf("Fay") }), /only challenge your friends/);
  assert.match(await refusal(fay, { to: idOf("Gus") }), /isn't online/);
  const gus = await page("Gus");
  assert.match(await refusal(fay, { to: idOf("Gus"), game: { id: "nope" } }), /can't be played/);
  let open = await challenge(fay, "Gus");
  assert.match(await refusal(fay, { to: idOf("Gus") }), /already have a challenge open/);
  assert.match(await refusal(gus, { to: idOf("Fay") }), /already challenged you/);
  for (let i = 1; i <= 4; i++) {
    const ended = next(fay, "challengeEnded");
    gus.emit("answerChallenge", { id: open.id, accept: false });
    await ended;
    if (i < 4) open = await challenge(fay, "Gus");
  }
  assert.match(await refusal(fay, { to: idOf("Gus") }), /a few times already/);
});

test("a guest, and a page from before challenges, take no part", async () => {
  const hal = await page("Hal");
  const ivy = await page("Ivy", { caps: ["series"] });
  assert.match(await refusal(hal, { to: idOf("Ivy") }), /isn't online/);
  ivy.close();
  const s = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false });
  sockets.push(s);
  await new Promise((r) => s.on("connect", r));
  s.emit("identify", { guest: { key: "a".repeat(32), name: "Visitor" }, caps: CAPS });
  assert.match(await refusal(s, { to: idOf("Hal") }), /Log in/);
});

test("reloads: an open challenge comes back on both sides; a sender who is gone can't be accepted", async () => {
  const jay = await page("Jay");
  let kim = await page("Kim");
  const c = await challenge(jay, "Kim");
  kim.close();
  kim = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false });
  sockets.push(kim);
  const again = next(kim, "challengeReceived");
  kim.on("connect", () => kim.emit("identify", { token: tok("Kim"), caps: CAPS }));
  assert.equal((await again).id, c.id);
  jay.close();
  await wait(80);
  const gone = next(kim, "challengeError");
  kim.emit("answerChallenge", { id: c.id, accept: true });
  assert.match((await gone).message, /Jay is no longer here/);
});

test("starting something else withdraws what was asked", async () => {
  const [lee, mo] = [await page("Lee"), await page("Mo")];
  await challenge(lee, "Mo");
  const ended = next(lee, "challengeEnded");
  mo.emit("createFriendRoom", { game: { id: "name-logo" }, size: 2 });
  assert.equal((await ended).reason, "busy");
});

test("watching never takes a match away from the tab that plays it", async () => {
  const [ned, oli] = [await page("Ned"), await page("Oli")];
  const found = next(ned, "matchFound");
  ned.emit("findMatch", { game: { id: "name-logo" } });
  oli.emit("findMatch", { game: { id: "name-logo" } });
  const { code } = await found;
  await page("Ned", { watch: true });
  await wait(150);
  ned.emit("submitScore", { code, score: 10, elapsedMs: 1 });
  assert.equal(await arrives(ned, "waitingForOpponent"), true);
  [ned, oli].forEach((s) => s.emit("leaveMatch", { code }));
});

test("a series is found and challenged, and starts with its first game", async () => {
  const [pat, quin, rae] = [await page("Pat"), await page("Quin"), await page("Rae")];
  pat.emit("findMatch", { series: { games: 3, level: "easy" } });
  await wait(50);
  quin.emit("findMatch", { any: true });
  assert.equal(await arrives(pat, "matchFound"), false, "someone who wants one random game gets no series");
  quin.emit("cancelFind");
  const found = [next(pat, "matchFound"), next(rae, "matchFound")];
  rae.emit("findMatch", { series: { games: 3, level: "hard" } });
  const [p, r] = await Promise.all(found);
  assert.equal(p.series.games.length, 3);
  assert.equal(p.series.games[0].id, p.game.id);
  assert.equal(r.series.games[0].id, p.game.id);

  const [sam, tess] = [await page("Sam"), await page("Tess")];
  const got = next(tess, "challengeReceived");
  await challenge(sam, "Tess", { series: { games: 5, level: "random" } });
  const c = await got;
  assert.deepEqual([c.games, c.level, c.gameName], [5, "random", null]);
  const m = next(sam, "matchFound");
  tess.emit("answerChallenge", { id: c.id, accept: true });
  assert.equal((await m).series.games.length, 5);
});
