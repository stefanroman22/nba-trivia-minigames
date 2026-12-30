// The parts of random games, levels, series and the stand-in that need no relay.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SERIES_POINTS, seriesDifficulty } = require("../src/seriesDifficulty");
const { ONLINE_GAMES, randomGame, randomLevel, LEVEL_ODDS, roundMax } = require("../src/onlineGames");
const series = require("../src/series");
const standin = require("../src/standin");
const guests = require("../src/guests");
const gameData = require("../src/gameData");

const root = path.join(__dirname, "..", "..");
const SERIES = JSON.parse(fs.readFileSync(path.join(root, "backend/trivia/data/playoff.json"), "utf8"));

test("the relay's series levels and points are the site's, for every series", async () => {
  const site = await import(path.join(root, "src/utils/seriesDifficulty.ts"));
  const scoring = await import(path.join(root, "src/utils/gameScoring.ts"));
  assert.deepEqual(SERIES_POINTS, scoring.SERIES_POINTS);
  for (const row of SERIES) assert.equal(seriesDifficulty(row), site.seriesDifficulty(row), row.match_id);
});

test("the random games are exactly the site's visible games that can be played online", async () => {
  const text = fs.readFileSync(path.join(root, "src/utils/GameUtils.tsx"), "utf8");
  const notOnline = (await import(path.join(root, "src/utils/roomSizes.ts"))).NOT_ONLINE;
  const site = text.split(/\n {2}\{\n/).slice(1).map((part) => ({
    id: /^ {4}id: "([^"]+)"/m.exec(part)?.[1], name: /^ {4}name: "([^"]+)"/m.exec(part)?.[1],
    hidden: /^ {4}hidden: true/m.test(part), levels: /^ {4}difficulties:/m.test(part),
  })).filter((g) => g.id && !g.hidden && !notOnline.has(g.id));
  const flat = (list) => list.map((g) => `${g.id}|${g.name}|${Boolean(g.levels)}`).sort();
  assert.deepEqual(flat(ONLINE_GAMES), flat(site));
});

test("a random game avoids what was just played and starts newcomers on a game they can score in", () => {
  for (let i = 0; i < 300; i++) {
    const g = randomGame({ avoid: ["name-logo", "wordle"], newcomer: true });
    assert.ok(!g.solve && g.id !== "name-logo", g.id);
  }
  const seen = new Set(Array.from({ length: 500 }, () => randomGame().id));
  assert.equal(seen.size, ONLINE_GAMES.length);
});

test("random levels: six easy, three medium, one hard of ten, on the relay and on the site", async () => {
  const site = await import(path.join(root, "src/utils/randomLevel.ts"));
  assert.deepEqual(LEVEL_ODDS, site.LEVEL_ODDS);
  for (const draw of [randomLevel, site.randomLevel]) {
    const n = { easy: 0, medium: 0, hard: 0 };
    for (let i = 0; i < 1000; i++) n[draw(() => (i + 0.5) / 1000)] += 1;
    assert.deepEqual(n, { easy: 600, medium: 300, hard: 100 });
  }
});

test("a series on random levels has no level twice while another is left", async () => {
  const site = await import(path.join(root, "src/utils/randomLevel.ts"));
  for (let i = 0; i < 1000; i++) {
    const r = () => (i + 0.5) / 1000;
    assert.equal(randomLevel(r, ["easy"]), site.randomLevel(r, ["easy"]));
    assert.notEqual(randomLevel(r, ["easy"]), "easy");
    assert.equal(randomLevel(r, ["easy", "hard"]), "medium");
  }
  const withLevels = ONLINE_GAMES.filter((g) => g.levels);
  for (let i = 0; i < 200; i++) {
    const run = series.createSeries({ games: 3, level: "random", from: withLevels });
    assert.equal(new Set(run.plan.map((g) => g.level)).size, 3);
  }
});

test("one level only: Series Winner rows and Tic-Tac-Toe questions", () => {
  assert.ok(gameData.seriesOnLevel(SERIES, "hard").every((r) => seriesDifficulty(r) === "hard"));
  const index = { items: [["a", "easy"], ["b", "hard"]], files: {} };
  assert.deepEqual(gameData.onLevel(index, "hard").items, [["b", "hard"]]);
  assert.deepEqual(gameData.onLevel({ items: [["a"], ["b"]], bands: { a: "hard", b: "easy" } }, "easy").items, [["b"]]);
  assert.equal(gameData.onLevel(index, "medium"), index, "a level without questions deals them all");
});

const row = (uid, score, outcome, elapsedMs = 1000) => ({ uid, score, outcome, elapsedMs });

test("a series: lengths, no repeats, levels only where a game has them", () => {
  assert.equal(series.createSeries({ games: 4, level: "easy" }), null);
  for (const games of [3, 5, 10]) {
    const s = series.createSeries({ games, level: "random" });
    assert.equal(new Set(s.plan.map((g) => g.id)).size, games);
    for (const g of s.plan) assert.equal(g.level !== null, ["series-winner", "tictactoe"].includes(g.id));
  }
});

test("a series: every game out of 100, most points wins even with fewer games won", () => {
  const s = series.createSeries({ games: 3, level: "easy" });
  series.record(s, [row("a", 50, "win"), row("b", 0, "loss")], 50);
  series.record(s, [row("b", 160, "win"), row("a", 150, "loss")], 200);
  assert.equal(series.viewFor(s, "a", ["b"]).at, 2);
  assert.equal(series.viewFor(s, "a", ["b"]).outcome, null);
  series.record(s, [row("b", 210, "win"), row("a", 180, "loss")], 300);
  const a = series.viewFor(s, "a", ["b"]);
  assert.deepEqual([a.you, a.them, a.outcome, a.done], [{ points: 235, wins: 1 }, { points: 150, wins: 2 }, "win", true]);
  assert.deepEqual(a.games[0].result, { you: 100, them: 0, winner: "you" });
  assert.equal(series.viewFor(s, "b", ["a"]).outcome, "loss");
});

test("a series: equal points go to games won, then to the faster player", () => {
  const even = () => ({ level: "easy", plan: [1, 2, 3], at: 0, results: [], done: false });
  const s = even();
  series.record(s, [row("a", 60, "win"), row("b", 50, "loss")], 100);
  series.record(s, [row("a", 60, "win"), row("b", 50, "loss")], 100);
  series.record(s, [row("b", 60, "win"), row("a", 40, "loss")], 100);
  assert.equal(series.outcomeFor(s, "a", "b"), "win");
  const t = even();
  series.record(t, [row("a", 50, "tie", 900), row("b", 50, "tie", 800)], 100);
  assert.equal(series.outcomeFor(t, "b", "a"), "win");
  assert.equal(series.outcomeFor({ ...even() }, "a", "b"), "tie");
});

test("a mixed Series Winner round counts its own maximum", () => {
  const pick = (level) => SERIES.find((r) => seriesDifficulty(r) === level);
  assert.equal(roundMax("series-winner", [pick("easy"), pick("medium"), pick("hard")]), 70);
  assert.equal(roundMax("name-logo", [{}]), 50);
});

test("the stand-in: how often the person should win follows their last results", () => {
  const uid = "p1";
  const share = () => standin.winShareFor(uid);
  const { first, later, afterLosses, afterWins } = standin.SETTINGS.winShare;
  assert.equal(share(), first);
  standin.noteResult(uid, "win");
  assert.equal(share(), later);
  standin.noteResult(uid, "loss");
  standin.noteResult(uid, "loss");
  assert.equal(share(), afterLosses);
  for (let i = 0; i < 3; i++) standin.noteResult(uid, "win");
  assert.equal(share(), afterWins);
});

test("the stand-in: only scores the game can give, slower than visitors, stronger when it should be", () => {
  const board = [{ answers: Array(7) }];
  const possible = {
    "name-logo": [0, 10, 20, 30, 40, 50], "guess-mvps": [0, 20, 40, 60, 80, 100], "starting-five": [0, 60, 120, 180, 240, 300],
    "fan-favorites": [0, 1, 2, 3, 4, 5, 6, 7].map((n) => Math.round((200 * n) / 7)),
    wordle: [0, 40, 80, 120, 160, 200], "career-path": [0, 40, 80, 120, 160, 200],
    "who-are-ya": [0, 40, 70, 100, 130, 160, 190, 220, 250], contexto: null, "series-winner": null,
  };
  const mean = (id, share) => {
    let sum = 0;
    for (let i = 0; i < 3000; i++) {
      const { score, ms } = standin.drawRound(id, id === "fan-favorites" ? board : id === "series-winner" ? SERIES.slice(0, 5) : [{}], share);
      if (possible[id]) assert.ok(possible[id].includes(score), `${id} ${score}`);
      assert.ok(score <= 350 && ms >= standin.SETTINGS.games[id].usualMs * 1.1 - 1);
      sum += score;
    }
    return sum / 3000;
  };
  for (const id of Object.keys(possible)) {
    const [easy, even] = [mean(id, 0.7), mean(id, 0.55)];
    if (!standin.SETTINGS.games[id].solved) assert.ok(even > easy, id);
  }
  const level = (l) => SERIES.filter((r) => seriesDifficulty(r) === l).slice(0, 5);
  const share = (l) => {
    let sum = 0;
    for (let i = 0; i < 3000; i++) sum += standin.drawRound("series-winner", level(l), 0.6).score / roundMax("series-winner", level(l));
    return sum / 3000;
  };
  assert.ok(share("easy") > share("medium") + 0.03 && share("medium") > share("hard") + 0.08, "more mistakes on harder boards");
});

test("the stand-in's Tic-Tac-Toe: legal moves only, sometimes none, no steals in a first match", () => {
  const board = Array(9).fill(null);
  board[0] = { ownerUid: "you", playerId: 1 };
  const moves = [{ type: "steal", cell: 0, ids: [2] }, { type: "claim", cell: 4, ids: [3, 4] }];
  const lookup = { nameOf: (id) => `P${id}` };
  let none = 0;
  let steals = 0;
  for (let i = 0; i < 2000; i++) {
    const first = drawnTurn(true);
    assert.ok(!first || (first.type === "claim" && first.cell === 4 && ["P3", "P4"].includes(first.playerName)));
    if (!first) none++;
    if (drawnTurn(false)?.type === "steal") steals++;
  }
  function drawnTurn(first) { return standin.drawTurn({ board, moves, me: "bot", share: 0.7, level: null, first, lookup }); }
  assert.ok(none > 600 && none < 1600, String(none));
  assert.ok(steals > 50);
});

test("nobody else can be called what the stand-in is called", async () => {
  const taken = { fetchImpl: () => { throw new Error("not asked"); } };
  for (const name of ["Guest9917", "guest9917", "GUEST9917"]) assert.equal((await guests.checkName(name, taken)).ok, false, name);
  assert.equal((await guests.checkName("Guest9918", taken)).ok, true);
  for (let i = 0; i < 30000; i++) assert.notEqual(guests.defaultName(), "Guest9917");
});
