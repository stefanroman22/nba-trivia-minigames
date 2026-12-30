// Node test for src/utils/keptRound.ts, no dependencies:
//   npm run test:kept-round      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepRound, loadRound } from "../src/utils/keptRound.ts";

const fake = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const round = (level, picks = [], paid = 0) => ({ level, data: [1, 2, 3], picks, paid });

test("a round comes back as it was left, with no answer yet too", () => {
  const s = fake();
  assert.equal(loadRound("g", undefined, s), null);
  keepRound("g", round("easy"), s);
  assert.deepEqual(loadRound("g", undefined, s), round("easy"));
  keepRound("g", round("easy", ["a", "b"], 10), s);
  assert.deepEqual(loadRound("g", "easy", s), round("easy", ["a", "b"], 10));
});

test("another level is its own round; without a level the last one played comes back", () => {
  const s = fake();
  keepRound("g", round("easy", ["a"]), s);
  assert.equal(loadRound("g", "hard", s), null);
  keepRound("g", round("hard", ["b"]), s);
  assert.equal(loadRound("g", undefined, s).level, "hard");
  assert.deepEqual(loadRound("g", "easy", s).picks, ["a"]);
});

test("a finished round is gone, the other level's stays", () => {
  const s = fake();
  keepRound("g", round("hard", ["b"]), s);
  keepRound("g", round("easy", ["a", "b", "c"]), s);
  assert.equal(loadRound("g", undefined, s), null);
  assert.deepEqual(loadRound("g", "hard", s).picks, ["b"]);
});

test("corrupt storage keeps nothing; blocked storage keeps it for the page", () => {
  assert.equal(loadRound("g", undefined, { getItem: () => "{", setItem() {} }), null);
  const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); } };
  keepRound("blocked", round("easy", ["a"]), blocked);
  assert.deepEqual(loadRound("blocked", undefined, blocked).picks, ["a"]);
});
