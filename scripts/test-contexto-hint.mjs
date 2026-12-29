// Node test for src/utils/contextoHint.ts (LeContexto's hint):
//   npm run test:contexto-hint
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HINT_AFTER, HINT_EVERY, guessesToHint, pickHint, readSavedEntry, savedEntry } from "../src/utils/contextoHint.ts";

// Player 1000 + r has rank r; 1001 is the secret.
const ranking = Array.from({ length: 500 }, (_, i) => [1001 + i, i + 1]);
const at = (...ranks) => new Set(ranks.map((r) => 1000 + r));
const all = new Set(ranking.map(([pid]) => pid));
const guesses = (n, from = 200) => Array.from({ length: n }, (_, i) => 1000 + from + i);

test("the first hint comes after HINT_AFTER guesses, the next HINT_EVERY guesses after the last hint", () => {
  assert.equal(guessesToHint([], new Set()), HINT_AFTER);
  assert.equal(guessesToHint(guesses(HINT_AFTER - 1), new Set()), 1);
  assert.equal(guessesToHint(guesses(HINT_AFTER), new Set()), 0);
  assert.equal(guessesToHint(guesses(60), new Set()), 0);
  const hinted = new Set([1100]);
  // 60 guesses before the hint do not save up a second one
  assert.equal(guessesToHint([...guesses(60), 1100], hinted), HINT_EVERY);
  assert.equal(guessesToHint([...guesses(60), 1100, ...guesses(HINT_EVERY, 300)], hinted), 0);
});

test("a hint is about halfway between the best rank and the secret, well-known players first", () => {
  assert.deepEqual(pickHint(ranking, at(200, 300), all), { pid: 1100, rank: 100 });
  assert.deepEqual(pickHint(ranking, at(200), at(90, 150)), { pid: 1090, rank: 90 });
  assert.deepEqual(pickHint(ranking, at(4), at(400)), { pid: 1002, rank: 2 }); // nobody known is closer
});

test("a hint is never the secret and never a player on the board, down to the last player", () => {
  const tried = at(300);
  for (let i = 0; i < 498; i++) {
    const best = Math.min(...[...tried].map((p) => p - 1000));
    const h = pickHint(ranking, tried, all);
    assert.ok(h.rank > 1 && !tried.has(h.pid));
    if (best > 2) assert.ok(h.rank < best);
    tried.add(h.pid);
  }
  assert.equal(pickHint(ranking, tried, all), null);
});

test("a saved entry keeps whether the player was hinted; boards saved before hints still read", () => {
  assert.deepEqual(readSavedEntry(savedEntry(2544, true)), { pid: 2544, hinted: true });
  assert.deepEqual(readSavedEntry(savedEntry(2544, false)), { pid: 2544, hinted: false });
  assert.deepEqual(readSavedEntry("2544"), { pid: 2544, hinted: false });
});

test("the well-known list is a few hundred ids, LeBron James among them", () => {
  const ids = JSON.parse(readFileSync(new URL("../src/data/known-players.json", import.meta.url), "utf8"));
  assert.ok(ids.length > 300 && ids.length < 1000 && ids.includes(2544));
});
