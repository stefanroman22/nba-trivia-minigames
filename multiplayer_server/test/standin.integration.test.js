// End to end: 1v1 in any game, Guest9917, levels and series, on a real relay with a fake Django and question store.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { io } = require(path.join(__dirname, "..", "..", "node_modules", "socket.io-client"));
const { seriesDifficulty } = require("../src/seriesDifficulty");
const { LEVELS } = require("../src/onlineGames");

const SERIES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "backend/trivia/data/playoff.json"), "utf8"));
// Dealt in turn, a third of every level: six rounds of five always hold five of the level asked for.
const BY_LEVEL = ["easy", "medium", "hard"].map((l) => SERIES.filter((r) => seriesDifficulty(r) === l));
let dealtSeries = 0;
const nextSeries = () => { const i = dealtSeries++; const of = BY_LEVEL[i % 3]; return of[Math.floor(i / 3) % of.length]; };
const PEOPLE = { // token -> account
  rook: { id: "ROOK22", username: "Rook", points: 10, rank: "Rookie" },
  mvp: { id: "MVPX22", username: "Mvp", points: 9000, rank: "MVP" },
  star: { id: "STAR22", username: "Star", points: 8000, rank: "All-NBA" },
};
const token = (name) => name.padEnd(40, "x");
const NAMES = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, full_name: `Player ${String.fromCharCode(65 + (i % 26))}${i}`, aliases: [], birth_year: 1980, draft: null }));
const credits = [];
let backend, backendPort, relay, offRelay, brokenGame = null;
const sockets = [];

const freePort = () => new Promise((resolve) => { const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function questions(url) {
  const base = `http://127.0.0.1:${backendPort}/questions`;
  if (url === "/questions/manifest.json") {
    return { schema: 1, version: "t", names: `${base}/names.json`, games: Object.fromEntries(["tictactoe", "career-path", "who-are-ya", "contexto"].map((g) => [g, { index: `${base}/${g}/index.json` }])) };
  }
  if (url === "/questions/names.json") return NAMES;
  const [, , game, file] = url.split("/");
  if (game === brokenGame) return null;
  if (file === "index.json") return { items: game === "tictactoe" ? [["e1", "easy"], ["h1", "hard"]] : Array.from({ length: 12 }, (_, i) => [`q${i}`]) };
  if (game === "tictactoe") {
    const c = (label) => ({ type: "team", value: label, label });
    return { qid: file, rows: ["A", "B", "C"].map(c), cols: [c(file === "h1.json" ? "hard" : "easy"), c("E"), c("F")], valid: Array(9).fill(NAMES.map((n) => n.id)) };
  }
  return { qid: "q1", teams: [1, 2, 3, 4] };
}

async function startRelay(env = {}) {
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: {
      ...process.env, PORT: String(port), API_BASE_URL: `http://127.0.0.1:${backendPort}`, CORS_ORIGINS: "http://localhost:5173",
      DATA_PUBLIC_BASE: "", QUESTIONS_PUBLIC_BASE: `http://127.0.0.1:${backendPort}`, MULTIPLAYER_SHARED_SECRET: "relay-key",
      GRACE_MS: "600", MIN_FINISH_SCALE: "0", STANDIN: "on", STANDIN_WAIT_MS: "150", STANDIN_SPEED: "40", SERIES_HOLD_MS: "150", LEVEL_PICK_MS: "500", ...env,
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
    let raw = "";
    for await (const c of req) raw += c;
    const send = (body, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url.startsWith("/questions/")) { const q = questions(req.url); return send(q ?? {}, q ? 200 : 404); }
    if (req.url === "/api/check-name/") return send({ ok: true });
    if (req.url === "/trivia/multiplayer-result/") { credits.push(JSON.parse(raw)); return send({ ok: true, results: [] }); }
    if (req.url === "/trivia/playoff-series/") return send({ series: Array.from({ length: 5 }, nextSeries) });
    if (req.url.startsWith("/trivia/")) return send({ series: [{ answers: Array(8).fill({}) }, {}, {}, {}, {}] });
    const who = Object.keys(PEOPLE).find((n) => req.headers.authorization === `Bearer ${token(n)}`);
    return send(who ? { user: PEOPLE[who] } : {}, who ? 200 : 401);
  });
  await new Promise((r) => backend.listen(0, r));
  backendPort = backend.address().port;
  [relay, offRelay] = await Promise.all([startRelay(), startRelay({ STANDIN: "off" })]);
});
test.after(() => { sockets.forEach((s) => s.close()); relay?.proc.kill(); offRelay?.proc.kill(); backend?.close(); });

let made = 0;
const next = (s, event, ms = 5000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
  s.once(event, (d) => { clearTimeout(t); resolve(d); });
});
/** A connected visitor, or the account `who`. `caps: null` = a page from before series. */
async function player({ who, port = relay.port, caps = ["series"], address = `10.1.0.${++made}` } = {}) {
  const s = io(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false, forceNew: true, extraHeaders: { "x-forwarded-for": address } });
  sockets.push(s);
  s.info = next(s, "relayInfo");
  await next(s, "connect");
  if (who) { s.emit("identify", { token: token(who), caps }); await wait(120); return s; }
  const known = next(s, "identified");
  s.guest = { key: (++made).toString(16).padStart(64, "b"), name: `Guest${1000 + made}` };
  s.emit("identify", { guest: s.guest, caps });
  s.me = await known;
  return s;
}
/** Two searches that find each other. */
async function pair(a, b, askA, askB = askA) {
  const found = [next(a, "matchFound"), next(b, "matchFound")];
  a.emit("findMatch", askA);
  await next(a, "searching");
  b.emit("findMatch", askB);
  return Promise.all(found);
}
/** Plays whatever this player is dealt until told to stop: a fixed score, or legal Tic-Tac-Toe moves. */
function autoplay(s, code, score) {
  let used = 0;
  s.on("roundData", () => s.emit("submitScore", { code, score, elapsedMs: 9000 }));
  s.on("turnState", ({ state }) => {
    const me = s.me?.id ?? s.uid;
    if (state.turnUid !== me || state.winnerUid || state.draw) return;
    const cell = state.board.findIndex((c) => !c);
    const free = NAMES.filter((n) => !state.board.some((c) => c?.playerId === n.id));
    s.emit("turnAction", { code, action: { type: "claim", cell, playerName: free[used++ % free.length].full_name } });
  });
}

test("nobody waiting: Guest9917 takes the seat at once, plays, and says yes to another game", async () => {
  const a = await player();
  assert.deepEqual((await a.info).features, ["anyGame", "level", "series", "challenge", "rooms", "duelMoves", "guestPoints"]);
  const at = Date.now();
  const found = next(a, "matchFound");
  a.emit("findMatch", { game: { id: "name-logo" } });
  const m = await found;
  assert.ok(Date.now() - at < 1500);
  assert.deepEqual([m.opponent.username, m.opponent.guest, m.game.id, m.role], ["Guest9917", true, "name-logo", "host"]);
  assert.ok(!JSON.stringify(m).match(/stand-?in|bot/i), "the match says who it is");
  await next(a, "roundData");
  const result = next(a, "matchResult");
  a.emit("submitScore", { code: m.code, score: 50, elapsedMs: 1 });
  const r = await result;
  assert.equal(r.outcome, "win"); // 50 is the most the game pays and the stand-in is never faster
  assert.ok([0, 10, 20, 30, 40, 50].includes(r.opponentScore));
  assert.equal(r.standings.length, 2);
  const again = next(a, "matchRestart");
  a.emit("proposeAgain", { code: m.code });
  assert.equal((await again).game.id, "name-logo");
  a.emit("leaveMatch", { code: m.code });
  await wait(100);
  assert.equal(credits.length, 0, "a match between a guest and the stand-in was credited");
});

test("a closed match is over: the next search is a new match, also when its goodbye got lost", async () => {
  const a = await player();
  const found = next(a, "matchFound");
  a.emit("findMatch", { any: true });
  const first = await found;
  a.emit("leaveMatch", { code: first.code });
  const again = next(a, "matchFound", 1500);
  a.emit("findMatch", { any: true });
  const second = await again;
  assert.notEqual(second.code, first.code);
  assert.notEqual(second.game.id, first.game.id);
  assert.notEqual(second.opponent.id, first.opponent.id);
  // A new connection of the same guest, which never got to say that it left.
  const b = io(`http://127.0.0.1:${relay.port}`, { transports: ["websocket"], reconnection: false, forceNew: true });
  sockets.push(b);
  await next(b, "connect");
  let resumed = false;
  b.on("resumeMatch", () => { resumed = true; });
  const third = next(b, "matchFound");
  b.emit("identify", { guest: a.guest, left: second.code });
  b.emit("findMatch", { any: true });
  assert.notEqual((await third).code, second.code);
  assert.equal(resumed, false);
});

test("in a series a game's result and its most points say what it counts for, out of 100", async () => {
  const a = await player();
  const found = next(a, "matchFound");
  a.emit("findMatch", { series: { games: 3, level: "easy" } });
  const { code } = await found;
  a.on("turnState", () => {});
  const first = await Promise.race([next(a, "roundData"), next(a, "turnState")]);
  if (!first.gameData) return void a.emit("leaveMatch", { code }); // Tic-Tac-Toe is played on turns: no waiting screen
  assert.ok(first.seriesMax > 0);
  const result = next(a, "matchResult");
  a.emit("submitScore", { code, score: first.seriesMax / 2, elapsedMs: 9000 });
  const r = await result;
  assert.equal(r.standings.find((x) => x.score === r.yourScore && x.id === a.me.id).counts, 50);
  assert.equal(r.series.games[0].result.you, 50);
  a.emit("leaveMatch", { code });
});

test("the stand-in finishes by itself, and its seat is gone after the match", async () => {
  const a = await player();
  const found = next(a, "matchFound");
  a.emit("findMatch", { game: { id: "guess-mvps" } });
  const { code } = await found;
  await next(a, "opponentFinished");
  a.emit("leaveMatch", { code });
  await wait(100);
  const health = await (await fetch(`http://127.0.0.1:${relay.port}/health`)).json();
  assert.equal(health.players, health.sockets);
});

test("an account is credited against the stand-in, the stand-in never is", async () => {
  const a = await player({ who: "rook" });
  const found = next(a, "matchFound");
  a.emit("findMatch", { game: { id: "guess-mvps" } });
  const { code } = await found;
  await next(a, "roundData");
  const result = next(a, "matchResult");
  a.emit("submitScore", { code, score: 60, elapsedMs: 9000 });
  await result;
  await wait(150);
  assert.deepEqual(credits.at(-1).results.map((r) => [r.public_id, r.score]), [["ROOK22", 60]]);
  a.emit("leaveMatch", { code });
});

test("two people are paired at once, never with the stand-in", async () => {
  const [a, b] = [await player(), await player()];
  const at = Date.now();
  const [fa, fb] = await pair(a, b, { game: { id: "name-logo" } });
  assert.ok(Date.now() - at < 140, "slower than the stand-in's wait");
  assert.deepEqual([fa.opponent.username, fb.opponent.username], [b.me.username, a.me.username]);
  // A third person finds nobody free, so they get the stand-in too: it can sit in any number of matches.
  const [c, d] = [await player(), await player()];
  const found = [next(c, "matchFound"), next(d, "matchFound")];
  c.emit("findMatch", { game: { id: "name-logo" } });
  d.emit("findMatch", { game: { id: "guess-mvps" } });
  const both = await Promise.all(found);
  assert.deepEqual(both.map((m) => m.opponent.username), ["Guest9917", "Guest9917"]);
  assert.notEqual(both[0].opponent.id, both[1].opponent.id);
});

test("Tic-Tac-Toe against the stand-in is played to a result", async () => {
  const a = await player();
  // Listening before the search: the first turnState can come right behind matchFound.
  let turns = 0;
  a.on("turnState", () => turns++);
  // Only every other turn is used, so the stand-in gets to play.
  let mine = 0;
  a.on("turnState", ({ code, state }) => {
    if (state.turnUid !== a.me.id || state.winnerUid || state.draw) return;
    const cell = state.board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0).at(-1);
    const free = NAMES.find((n) => !state.board.some((c) => c?.playerId === n.id) && n.id > 20);
    if (cell !== undefined) a.emit("turnAction", { code, action: { type: "claim", cell, playerName: free.full_name } });
    mine++;
  });
  a.emit("findMatch", { game: { id: "tictactoe" } });
  const r = await next(a, "matchResult", 15000);
  assert.ok([300, 180, 45].includes(r.yourScore) && mine > 1 && turns > 3);
});

test("the stand-in plays a turn in the open: a square, then its answer; a turn it lets go is a wrong answer first", async () => {
  const a = await player();
  let code = null;
  a.on("matchFound", (d) => { code = d.code; });
  let turn = [], taken = 0, passed = 0, last = null;
  a.on("turnPick", (d) => turn.push(["pick", d.cell, d.code]));
  a.on("turnMiss", (d) => turn.push(["miss", d.cell, d.code]));
  // Whoever is on turn moves; the last two squares of a line are left alone so the duel lasts.
  await new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`taken ${taken}, passed ${passed}`)), 12000);
    a.on("turnState", ({ state }) => {
      const cells = state.board.filter(Boolean).length;
      if (last && last.turnUid !== a.me.id) {
        const at = last.board.findIndex((c, i) => c?.ownerUid !== state.board[i]?.ownerUid);
        try {
          assert.equal(turn[0]?.[0], "pick");
          assert.equal(turn[0][2], code);
          if (at < 0) { passed++; assert.deepEqual(turn, [["pick", turn[0][1], code], ["miss", turn[0][1], code]]); }
          else { taken++; assert.deepEqual(turn, [["pick", at, code]]); }
        } catch (e) { clearTimeout(late); reject(e); }
      }
      last = state;
      turn = [];
      if (state.winnerUid || state.draw) { clearTimeout(late); resolve(); return; }
      if (state.turnUid !== a.me.id) return;
      const free = NAMES.find((n) => !state.board.some((c) => c?.playerId === n.id) && n.id > 20);
      const cell = [0, 1, 5, 6, 7, 2, 3, 4, 8].find((i) => !state.board[i]);
      if (cell !== undefined && cells < 9) a.emit("turnAction", { code, action: { type: "claim", cell, playerName: free.full_name } });
    });
    a.emit("findMatch", { game: { id: "tictactoe" } });
  });
  assert.ok(taken + passed > 0);
});

test("switched off, or past its limit, the search just goes on", async () => {
  const off = await player({ port: offRelay.port });
  off.emit("findMatch", { game: { id: "name-logo" } });
  await assert.rejects(next(off, "matchFound", 500));
  off.emit("cancelFind");
  const a = await player();
  for (let i = 0; i < 16; i++) {
    const found = next(a, "matchFound", 500);
    a.emit("findMatch", { game: { id: "name-logo" } });
    if (i === 15) { await assert.rejects(found); a.emit("cancelFind"); break; }
    a.emit("leaveMatch", { code: (await found).code });
  }
});

test("any game: paired with someone who wants a certain game, in that game", async () => {
  const [a, b] = [await player(), await player()];
  const [fa] = await pair(a, b, { any: true }, { game: { id: "starting-five" } });
  assert.equal(fa.game.id, "starting-five");
});

test("any game: the closest rank first, otherwise whoever is there; a random game on a random level", async () => {
  const [rook, star, mvp] = [await player({ who: "rook", port: offRelay.port }), await player({ who: "star", port: offRelay.port }), await player({ who: "mvp", port: offRelay.port })];
  const found = next(mvp, "matchFound");
  rook.emit("findMatch", { game: { id: "name-logo" } });
  await next(rook, "searching");
  star.emit("findMatch", { game: { id: "guess-mvps" } });
  await next(star, "searching");
  mvp.emit("findMatch", { any: true });
  const m = await found;
  assert.deepEqual([m.opponent.username, m.game.id], ["Star", "guess-mvps"]);
  const g = await player({ port: offRelay.port });
  const late = next(g, "matchFound");
  g.emit("findMatch", { any: true }); // far from Rook's... still better than nobody
  assert.equal((await late).opponent.username, "Rook");
  for (let i = 0; i < 6; i++) {
    const [x, y] = [await player({ port: offRelay.port }), await player({ port: offRelay.port })];
    const [fx] = await pair(x, y, { any: true });
    assert.ok(!["wordle", "career-path", "who-are-ya", "contexto"].includes(fx.game.id), "a newcomer's first game");
    assert.equal(LEVELS.includes(fx.level), ["series-winner", "tictactoe"].includes(fx.game.id));
    x.close(); y.close();
  }
});

test("whoever asked for the game sets its level for a few seconds, and that is what is dealt", async () => {
  const [a, b] = [await player(), await player()];
  const [{ code, level }] = await pair(a, b, { game: { id: "series-winner" } });
  assert.ok(LEVELS.includes(level)); // nobody picked one: it is drawn, and all of the round is on it
  assert.deepEqual((await next(a, "roundData")).gameData.map(seriesDifficulty), Array(5).fill(level));
  const restarts = [next(a, "matchRestart"), next(b, "matchRestart")];
  const dealt = next(a, "roundData");
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeSwitch", { code, game: { id: "series-winner" } }); // the same game, asked for anew: its level is open
  const [ra, rb] = await Promise.all(restarts);
  assert.deepEqual([ra.level, ra.levelPick.mine, rb.levelPick.mine], [level, true, false]);
  assert.ok(ra.levelPick.inMs > 0 && ra.levelPick.inMs <= 500);
  const refused = next(b, "levelChanged");
  b.emit("setLevel", { code, level: "easy" }); // not theirs to set
  assert.equal((await refused).level, level);
  const seen = next(b, "levelChanged");
  a.emit("setLevel", { code, level: "hard" });
  assert.equal((await seen).level, "hard");
  const round = await dealt;
  assert.equal(round.level, "hard");
  assert.equal(round.gameData.filter((r) => seriesDifficulty(r) === "hard").length, 5);
  const late = next(a, "levelChanged");
  a.emit("setLevel", { code, level: "easy" });
  assert.equal((await late).level, "hard");
  // Again: the level stays what it was.
  await wait(3000); // a room restarts at most every 3 s
  const again = next(a, "matchRestart");
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeAgain", { code });
  const dealtAgain = next(a, "roundData");
  const r = await again;
  assert.deepEqual([r.level, r.levelPick], ["hard", null]); // Play again: no choice, no wait
  assert.equal((await dealtAgain).level, "hard");
  // Leaving while the level is open: no round comes and nothing of the last one is settled again.
  await wait(3000);
  const open = next(a, "matchRestart");
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeSwitch", { code, game: { id: "series-winner" } });
  assert.equal((await open).levelPick.mine, true);
  a.on("roundData", () => assert.fail("dealt after leaving"));
  const left = next(b, "opponentLeft");
  a.emit("leaveMatch", { code });
  await left;
  await wait(600);
});

test("a level sent with the search is the match's, against the stand-in and against someone who sent none", async () => {
  const easy = { game: { id: "series-winner" }, level: "easy" };
  const solo = await player();
  const [found, dealt] = [next(solo, "matchFound"), next(solo, "roundData")];
  solo.emit("findMatch", easy);
  assert.equal((await found).level, "easy");
  assert.deepEqual((await dealt).gameData.map(seriesDifficulty), Array(5).fill("easy"));
  const [a, b, c, d] = [await player(), await player(), await player(), await player()];
  assert.deepEqual((await pair(a, b, { game: easy.game }, easy)).map((m) => m.level), ["easy", "easy"]);
  const [junk] = await pair(c, d, { ...easy, level: "impossible" });
  assert.ok(LEVELS.includes(junk.level));
});

test("a random game says so to whoever asked for one, and Random again draws another with no level to pick", async () => {
  const [a, b] = [await player(), await player()];
  const [ma, mb] = await pair(a, b, { any: true }, { game: { id: "guess-mvps" } });
  assert.deepEqual([ma.random, mb.random], [true, false]);
  const { code } = ma;
  await wait(3000); // a room restarts at most every 3 s
  const restarts = [next(a, "matchRestart"), next(b, "matchRestart")];
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeRandom", { code });
  for (const r of await Promise.all(restarts)) assert.deepEqual([r.random, r.levelPick, r.game.id !== "guess-mvps"], [true, null, true]);
  await wait(3000);
  const picked = next(a, "matchRestart");
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeSwitch", { code, game: { id: "name-logo" } });
  assert.equal((await picked).random, false);
});

test("a private room plays each round on one random level", async () => {
  const [host, guest] = [await player(), await player()];
  const created = next(host, "friendRoomCreated");
  host.emit("createFriendRoom", { game: { id: "series-winner" }, size: 2 });
  const { code } = await created;
  const joined = next(guest, "friendRoomJoined");
  guest.emit("joinFriendRoom", { code });
  await joined;
  const [found, dealt] = [next(guest, "matchFound"), next(guest, "roundData")];
  host.emit("startRoomNow", { code });
  const { level } = await found;
  assert.ok(LEVELS.includes(level));
  assert.deepEqual((await dealt).gameData.map(seriesDifficulty), Array(5).fill(level));
  await wait(3000); // a room restarts at most every 3 s
  const [again, round] = [next(guest, "matchRestart"), next(guest, "roundData")];
  host.emit("restartRoom", { code });
  assert.deepEqual((await round).gameData.map(seriesDifficulty), Array(5).fill((await again).level));
});

test("a game without levels starts at once", async () => {
  const [a, b] = [await player(), await player()];
  const [{ code }] = await pair(a, b, { game: { id: "name-logo" } });
  await next(a, "roundData");
  const restart = next(a, "matchRestart");
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  a.emit("proposeAgain", { code });
  assert.equal((await restart).levelPick, null);
  await next(a, "roundData", 300);
});

test("a guest can take another name once a game or a series is over, not during it", async () => {
  const keys = ["e", "f"].map((c) => c.repeat(64));
  const [a, b] = [await player({ port: offRelay.port }), await player({ port: offRelay.port })];
  const known = async (s, i, name) => { const d = next(s, "identified"); s.emit("identify", { guest: { key: keys[i], name }, caps: ["series"] }); return d; };
  await known(a, 0, "Before1"); await known(b, 1, "Other1");
  const [{ code }] = await pair(a, b, { game: { id: "name-logo" } });
  await next(a, "roundData");
  assert.match((await known(a, 0, "During1")).nameError, /once the game is over/);
  const play = async () => { const r = next(a, "matchResult"); a.emit("submitScore", { code, score: 50, elapsedMs: 9000 }); b.emit("submitScore", { code, score: 20, elapsedMs: 9000 }); return r; };
  await play();
  const seen = next(b, "opponentRenamed");
  const now = await known(a, 0, "After1");
  assert.deepEqual([now.username, now.nameError ?? null], ["After1", null]);
  assert.deepEqual(await seen, { id: now.id, username: "After1" });
  // Between two games of a series the name stays; after the last one it is free again.
  b.once("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  let last;
  a.on("matchResult", (d) => { last = d.series; });
  const first = next(a, "matchResult");
  autoplay(a, code, 50); autoplay(b, code, 20);
  a.me = now; b.me = await known(b, 1, "Other1");
  a.emit("proposeSeries", { code, games: 3, level: "easy" });
  await first;
  assert.match((await known(a, 0, "Between1")).nameError, /once the game is over/);
  for (let i = 0; i < 150 && !last?.done; i++) await wait(100);
  assert.equal((await known(a, 0, "Done1")).username, "Done1");
});

test("an older page is not sent what it can't show", async () => {
  const [a, old] = [await player(), await player({ caps: null })];
  const [{ code }] = await pair(a, old, { game: { id: "name-logo" } });
  old.on("proposalReceived", () => assert.fail("it was sent"));
  const no = next(a, "matchError");
  a.emit("proposeSeries", { code, games: 3, level: "easy" });
  assert.match((await no).message, /out of date/);
});

for (const [opponent, games] of [["a person", 10], ["the stand-in", 5]]) {
  test(`a series of ${games} against ${opponent}: standings after every game, the next one by itself, one winner`, async () => {
    const a = await player();
    const b = opponent === "a person" ? await player() : null;
    const found = next(a, "matchFound");
    let code;
    if (b) [{ code }] = await pair(a, b, { game: { id: "name-logo" } });
    else { a.emit("findMatch", { game: { id: "name-logo" } }); ({ code } = await found); }
    await next(a, "roundData");
    if (b) b.on("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
    const played = [];
    const restarts = [];
    a.on("matchRestart", (d) => restarts.push(d));
    a.on("matchResult", (d) => played.push(d));
    autoplay(a, code, 50);
    if (b) autoplay(b, code, 20);
    a.emit("proposeSeries", { code, games, level: "random" });
    for (let i = 0; i < 600 && !played.at(-1)?.series?.done; i++) await wait(100);
    assert.equal(played.length, games);
    const ids = played[0].series.games.map((g) => g.id);
    assert.equal(new Set(ids).size, games);
    assert.deepEqual(restarts.map((r) => r.game.id), ids);
    played.forEach((p, i) => {
      assert.equal(p.series.games.filter((g) => g.result).length, i + 1);
      assert.equal(p.series.nextInMs === null, i === games - 1);
    });
    const end = played.at(-1).series;
    assert.equal(end.you.points, end.games.reduce((n, g) => n + g.result.you, 0));
    assert.ok(["win", "loss", "tie"].includes(end.outcome));
    if (b) assert.equal(end.outcome, "win");
  });
}

test("a series: requests wait until it is over, a broken game is replaced", async () => {
  const fresh = await startRelay({ STANDIN: "off" }); // no question of the broken game is cached here
  const [a, b] = [await player({ port: fresh.port }), await player({ port: fresh.port })];
  const [{ code }] = await pair(a, b, { game: { id: "name-logo" } });
  await next(a, "roundData");
  brokenGame = "career-path";
  b.on("proposalReceived", () => b.emit("respondProposal", { code, accept: true }));
  autoplay(a, code, 50);
  autoplay(b, code, 20);
  let last;
  a.on("matchResult", (d) => { last = d.series; });
  a.once("matchRestart", () => {
    b.on("proposalPending", () => assert.fail("a request in the middle of a series"));
    b.emit("proposeAgain", { code });
  });
  a.emit("proposeSeries", { code, games: 10, level: "easy" });
  for (let i = 0; i < 200 && !last?.done; i++) await wait(100);
  assert.ok(last.done && !last.games.some((g) => g.id === "career-path"), "the broken game stayed in the plan");
  brokenGame = null;
  fresh.proc.kill();
});

// --- Private rooms: a game, a random one or a series, and friends who come in between two games ---
async function openRoom(host, ask) {
  const made = next(host, "friendRoomCreated");
  host.emit("createFriendRoom", { game: { id: "name-logo" }, size: 4, open: true, ...ask });
  return made;
}
async function enter(s, code) {
  const joined = next(s, "friendRoomJoined");
  s.emit("joinFriendRoom", { code });
  return joined;
}
const finish = async (players, code) => {
  const results = players.map((p) => next(p, "matchResult"));
  await Promise.all(players.map((p) => next(p, "roundData")));
  players.forEach((p, i) => p.emit("submitScore", { code, score: 50 - 10 * i, elapsedMs: 5000 }));
  return Promise.all(results);
};
const trio = () => Promise.all([player(), player(), player()]);

test("a room between two games takes a friend, who meets the others in the next one", async () => {
  const [a, b, c] = await trio();
  const { code, open, capacity } = await openRoom(a);
  assert.deepEqual([open, capacity], [true, 4]);
  await enter(b, code);
  const found = next(a, "matchFound");
  a.emit("startRoomNow", { code });
  assert.equal((await found).random, false);
  // Not while they play.
  const no = next(c, "friendJoinError");
  c.emit("joinFriendRoom", { code });
  assert.match((await no).message, /already started/);
  await finish([a, b], code);

  const told = [next(a, "memberJoined"), next(b, "memberJoined")];
  const lobby = await enter(c, code);
  assert.equal(lobby.members.length, 3);
  assert.equal((await Promise.all(told))[0].player.username, c.me.username);

  await wait(3000); // RESTART_MIN_MS
  const seen = [next(a, "matchRestart"), next(b, "matchRestart"), next(c, "matchFound")];
  a.emit("restartRoom", { code, any: true });
  const [ra, , fc] = await Promise.all(seen);
  assert.equal(ra.random, true);
  assert.notEqual(ra.game.id, "tictactoe", "a game for two was drawn for three");
  assert.notEqual(ra.game.id, "name-logo", "the game just played was drawn again");
  assert.deepEqual([fc.game.id, fc.opponents.length, fc.role], [ra.game.id, 2, "guest"]);
  a.emit("leaveMatch", { code });
});

test("a player who came in after the game and reloads is back in the lobby, not in its result", async () => {
  const [a, b, c] = await trio();
  const { code } = await openRoom(a);
  await enter(b, code);
  a.emit("startRoomNow", { code });
  await finish([a, b], code);
  await enter(c, code);
  const key = "c".repeat(64);
  const left = next(a, "memberLeft");
  c.emit("leaveMatch", { code });
  await left;
  const d = await player();
  const known = next(d, "identified");
  d.emit("identify", { guest: { key, name: "Guest7777" } });
  await known;
  await enter(d, code);
  d.disconnect();
  const back = await player();
  const resumed = next(back, "resumeMatch");
  back.emit("identify", { guest: { key, name: "Guest7777" }, code });
  const snap = await resumed;
  assert.deepEqual([snap.phase, snap.lobby.members.length, snap.standings], ["lobby", 3, null]);
  // The host sees both, and only the two who played in the result.
  a.emit("stopMatch", { code });
  assert.equal((await next(back, "friendLobbyUpdate")).members.length, 3);
  a.emit("leaveMatch", { code });
});

test("a series for three: every game seats them all, one table for everyone, nobody comes in halfway", async () => {
  const [a, b, c, d] = await Promise.all([player(), player(), player(), player()]);
  const { code } = await openRoom(a);
  await enter(b, code);
  await enter(c, code);
  await wait(100);
  const told = next(b, "friendLobbyUpdate");
  a.emit("changeFriendGame", { code, series: { games: 3, level: "hard" } });
  assert.deepEqual((await told).next, { any: false, series: { games: 3, level: "hard" }, level: null });
  [a, b, c].forEach((p, i) => p.on("roundData", () => p.emit("submitScore", { code, score: 50 - 10 * i, elapsedMs: 5000 })));
  const found = next(c, "matchFound");
  a.emit("startRoomNow", { code });
  const { series } = await found;
  assert.equal(series.games.length, 3);
  assert.ok(series.games.every((g) => g.id !== "tictactoe" && (!g.level || g.level === "hard")));
  const first = (await next(c, "matchResult")).series;
  assert.deepEqual(first.table.map((r) => r.you), [false, false, true]);
  assert.equal(first.games[0].result.winnerName, a.me.username);
  const no = next(d, "friendJoinError");
  d.emit("joinFriendRoom", { code });
  assert.match((await no).message, /already started/);
  await next(c, "matchResult");
  const last = (await next(c, "matchResult")).series;
  assert.deepEqual([last.done, last.outcome, last.table[0].wins], [true, "loss", 3]);
  await enter(d, code); // over: there is room again
  a.emit("leaveMatch", { code });
});

test("the host ends a series halfway, and picks the level of the next game", async () => {
  const [a, b] = await Promise.all([player(), player()]);
  const { code } = await openRoom(a, { series: { games: 3, level: "easy" } });
  await enter(b, code);
  const found = next(b, "matchFound");
  a.emit("startRoomNow", { code });
  assert.equal((await found).series.games.length, 3);
  await next(b, "roundData").catch(() => null); // Tic-Tac-Toe deals a board instead
  await wait(3000);
  const again = [next(a, "matchRestart"), next(b, "matchRestart")];
  a.emit("restartRoom", { code, game: { id: "series-winner" } });
  const [mine, theirs] = await Promise.all(again);
  assert.deepEqual([mine.series, mine.levelPick.mine, theirs.levelPick.mine], [null, true, false]);
  const dealt = next(b, "roundData");
  a.emit("setLevel", { code, level: "hard" });
  assert.equal((await dealt).level, "hard");
  // Back in the lobby the level is kept, and the series is gone.
  const lobby = next(b, "friendLobbyUpdate");
  a.emit("stopMatch", { code });
  assert.deepEqual((await lobby).next, { any: false, series: null, level: "hard" });
  a.emit("leaveMatch", { code });
});

test("a room is not sent a series or a random game while someone's page can't show it", async () => {
  const [a, old] = await Promise.all([player(), player({ caps: null })]);
  const { code } = await openRoom(a, { any: true });
  await enter(old, code);
  const no = next(a, "friendError");
  a.emit("startRoomNow", { code });
  assert.match((await no).message, /out of date/);
  a.emit("leaveMatch", { code });
});

test("/health/games: every online game can be dealt, and names the ones that can't", async () => {
  const ask = async (port) => { const res = await fetch(`http://127.0.0.1:${port}/health/games`); return { status: res.status, body: await res.json() }; };
  assert.deepEqual(await ask(relay.port), { status: 200, body: { ok: true, failed: [] } });
  // The test site of 2026-12-30: neither question address set, the backend fine.
  const bare = await startRelay({ QUESTIONS_PUBLIC_BASE: "" });
  try {
    assert.deepEqual(await ask(bare.port), { status: 503, body: { ok: false, failed: ["career-path", "contexto", "tictactoe", "who-are-ya"] } });
    assert.equal((await (await fetch(`http://127.0.0.1:${bare.port}/health`)).json()).ok, true);
  } finally { bare.proc.kill(); }
});

test("CONNECTION_MAX_MS (the test site on Vercel): the page comes back by itself, into the same match", async () => {
  const short = await startRelay({ CONNECTION_MAX_MS: "900", GRACE_MS: "5000" });
  const s = io(`http://127.0.0.1:${short.port}`, { transports: ["websocket"], forceNew: true, reconnectionDelay: 100 });
  sockets.push(s);
  try {
    const guest = { key: "a".repeat(64), name: "Guest4321" };
    s.on("connect", () => s.emit("identify", { guest, caps: ["series"] }));
    await next(s, "identified");
    const found = next(s, "matchFound");
    s.emit("findMatch", { game: { id: "guess-mvps" } });
    const { code } = await found;
    assert.equal(await next(s, "disconnect"), "transport close");
    assert.equal((await next(s, "resumeMatch")).code, code);
  } finally { s.close(); short.proc.kill(); }
});
