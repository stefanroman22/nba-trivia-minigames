// npm run test:difficulty. The maths, the picks file and the page of the assign-difficulty tools (no network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LEVELS, audit, doubt, firstSet, fit, nextSet, rng } from "./lib/model.mjs";
import { labelPage } from "./lib/page.mjs";
import { gamesWithContext } from "./lib/games.mjs";
import { src } from "./lib/ts-imports.mjs";

const { parsePicks } = await import("./lib/load.mjs");
const { seriesDifficulty } = await src("utils/seriesDifficulty.ts");

const rows = JSON.parse(readFileSync(new URL("../../backend/trivia/data/playoff.json", import.meta.url), "utf8"));
const items = rows.map((r) => ({ id: r.match_id, level: seriesDifficulty(r), features: { season: Number(r.season.slice(0, 4)), round: r.round, games: r.total_games } }));
const truth = Object.fromEntries(items.map((i) => [i.id, i.level]));
const axes = ["season", "round", "games"];
const say = (ids) => Object.fromEntries(ids.map((id) => [id, truth[id]]));
const right = (picks) => {
  const p = fit(items, picks, axes, { trees: 60 });
  return items.filter((i) => { const q = p(i.features); return LEVELS[q.indexOf(Math.max(...q))] === i.level; }).length / items.length;
};

test("the first set covers every round and era at its minimum, without repeats, the same each time", () => {
  const { minimum, ids } = firstSet(items, axes);
  assert.ok(minimum >= 12 && minimum <= 40, `minimum ${minimum}`);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length > minimum, "nothing extra to label");
  const asked = items.filter((i) => ids.slice(0, minimum).includes(i.id));
  for (const round of new Set(items.map((i) => i.features.round))) assert.ok(asked.filter((i) => i.features.round === round).length >= 3, round);
  assert.ok(asked.some((i) => i.features.season < 1970) && asked.some((i) => i.features.season > 2015));
  assert.deepEqual(firstSet(items, axes).ids, ids);
});

test("two rounds of asking beat the same number of random labels", () => {
  let ours = 0;
  let random = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const first = firstSet(items, axes, { seed });
    let ids = first.ids.slice(0, first.minimum);
    for (let k = 0; k < 2; k++) {
      const n = nextSet(items, say(ids), axes);
      assert.ok(n.ids.every((id) => !ids.includes(id)), "asks a labeled question again");
      assert.ok(n.minimum <= 20 && n.after <= n.before);
      ids = [...ids, ...n.ids.slice(0, n.minimum)];
    }
    const rand = rng(seed + 50);
    const shuffled = items.map((i) => [rand(), i.id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    ours += right(say(ids)) / 10;
    random += right(say(shuffled.slice(0, ids.length))) / 10;
  }
  assert.ok(ours > 0.86 && ours > random, `ours ${ours.toFixed(3)}, random ${random.toFixed(3)}`);
});

test("a pick that contradicts the others is found", () => {
  const picks = say(firstSet(items, axes).ids.slice(0, 40));
  const id = items.find((i) => i.features.season < 1960 && !picks[i.id]).id;
  picks[id] = "easy";
  assert.ok(doubt(items, picks, axes).odd.some((o) => o.id === id));
});

test("audit: a level that breaks his pick, a missing level and a tiny level are flagged; no picks asks for labels", () => {
  const picks = say(firstSet(items, axes).ids.slice(0, 40));
  const id = Object.keys(picks)[0];
  const wrong = items.map((i, k) => (i.id === id ? { ...i, level: LEVELS.find((l) => l !== i.level) } : k === 5 ? { ...i, level: undefined } : i));
  const r = audit(wrong, picks, axes, { perGame: 5 });
  assert.deepEqual(r.broken.map((b) => b.id), [id]);
  assert.equal(r.unlabeled, 1);
  assert.match(r.verdict, /guideline/);
  assert.ok(audit(items.map((i) => ({ ...i, level: "hard" })), picks, axes, { perGame: 5 }).flags.some((f) => f.startsWith("easy runs out")));
  assert.match(audit(items, {}, axes, { perGame: 5 }).verdict, /labels/);
});

test("an axis that is not on every question is refused", () => {
  assert.throws(() => firstSet(items, ["fame"]), /missing on/);
});

test("pasted picks: ids with spaces and bars, notes, the header, and lines that are not picks", () => {
  const r = parsePicks("guess-mvps difficulty picks (3)\n1996-97|Sixth Man of the Year H  # who?\nway-1 E\nway-2 m\n");
  assert.deepEqual(r.picks, { "1996-97|Sixth Man of the Year": "hard", "way-1": "easy" });
  assert.deepEqual(r.notes, { "1996-97|Sixth Man of the Year": "who?" });
  assert.deepEqual(r.bad, ["way-2 m"]);
});

test("the page carries the questions safely and never a level", () => {
  const html = labelPage({ game: "x", name: "X", minimum: 1, questions: [{ id: "a", eyebrow: "", title: "</script><b>", lines: [], answer: "", level: "hard", features: { f: 1 } }] });
  assert.equal(html.split("</script>").length, 2);
  assert.ok(!html.includes('"level"') && !html.includes('"features"'));
});

test("games are read from GameUtils with their points and levels", async () => {
  const games = await gamesWithContext();
  const ttt = games.find((g) => g.id === "tictactoe");
  const { SERIES_POINTS, TTT_CELLS, TTT_POINTS, tttScore } = await src("utils/gameScoring.ts");
  assert.equal(ttt.maxPoints, tttScore(TTT_CELLS, TTT_POINTS.hard));
  assert.deepEqual(ttt.difficulties.map((d) => d.key), LEVELS);
  for (const [id, points] of [["tictactoe", TTT_POINTS], ["series-winner", SERIES_POINTS]]) {
    assert.deepEqual(games.find((g) => g.id === id).difficulties.map((d) => d.points), Object.values(points));
  }
});
