// Node test for src/utils/soloSeries.ts, no dependencies:
//   npm run test:solo-series      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepBest, planSeries, recordGame, seriesDone, seriesTotal, swapNext } from "../src/utils/soloSeries.ts";

const pool = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((id) => ({ id, difficulties: id === "a" ? ["easy"] : undefined }));
const ids = (s) => s.plan.map((p) => p.game.id);
const hard = () => "hard";

test("3 and 5 games never repeat; 10 games use all nine, and never one twice in a row", () => {
  for (let i = 0; i < 300; i++) {
    for (const n of [3, 5]) assert.equal(new Set(ids(planSeries(pool, n, "easy", hard))).size, n);
    const ten = ids(planSeries(pool, 10, "easy", hard));
    assert.equal(new Set(ten).size, 9);
    assert.ok(ten.every((id, k) => id !== ten[k + 1]));
  }
});

test("only games with levels get one: the chosen level, or a drawn one on random", () => {
  const level = (l) => planSeries(pool, 10, l, hard).plan.map((p) => [p.game.id, p.level]);
  for (const [id, l] of level("medium")) assert.equal(l, id === "a" ? "medium" : undefined);
  for (const [id, l] of level("random")) assert.equal(l, id === "a" ? "hard" : undefined);
});

test("a game counts as a share of its most points, out of 100", () => {
  let s = planSeries(pool, 3, "easy", hard);
  s = recordGame(recordGame(s, 120, 200), 500, 400);
  assert.deepEqual(s.results, [60, 100]);
  assert.equal(seriesDone(s), false);
  s = recordGame(s, 0, 50);
  assert.equal(seriesDone(s), true);
  assert.equal(seriesTotal(s), 160);
});

test("a game that would not load is replaced once by one not in the series", () => {
  const s = recordGame(planSeries(pool, 3, "easy", hard), 1, 1);
  const swapped = swapNext(s, pool, hard);
  assert.ok(!ids(s).includes(ids(swapped)[1]));
  assert.deepEqual([ids(swapped)[0], ids(swapped)[2]], [ids(s)[0], ids(s)[2]]);
  assert.equal(swapNext(swapped, pool, hard), null);
});

test("the best total is kept per length and level", () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const played = (points, level = "easy") => [1, 2, 3].reduce((s) => recordGame(s, points, 100), planSeries(pool, 3, level, hard));
  assert.equal(keepBest(played(50), storage), null);
  assert.equal(keepBest(played(20), storage), 150);
  assert.equal(keepBest(played(70), storage), 150);
  assert.equal(keepBest(played(10), storage), 210);
  assert.equal(keepBest(played(10, "hard"), storage), null);
  assert.equal(keepBest(played(10), { getItem: () => { throw new Error("blocked"); } }), null);
});
