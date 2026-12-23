// Node test for src/utils/seriesDifficulty.ts (levels of Guess the Series Winner), no dependencies:
//   npm run test:series-difficulty      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isUnsure, seriesDifficulty } from "../src/utils/seriesDifficulty.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const rows = JSON.parse(read("../backend/trivia/data/playoff.json"));
const byId = new Map(rows.map((r) => [r.match_id, r]));
const LETTER = { E: "easy", M: "medium", H: "hard" };
const level = (match_id, round) => seriesDifficulty({ match_id, round });

test("every series the owner labeled gets his level", () => {
  const picks = read("./fixtures/series-difficulty-picks.txt").trim().split("\n").map((l) => l.trim().split(/\s+/));
  assert.ok(picks.length >= 62);
  for (const [id, letter] of picks) {
    assert.ok(byId.has(id), `${id} is not in the pool`);
    assert.equal(seriesDifficulty(byId.get(id)), LETTER[letter], `${id} ${byId.get(id).round}`);
  }
});

test("every level has enough series for many games without a repeat", () => {
  const n = { easy: 0, medium: 0, hard: 0 };
  for (const r of rows) n[seriesDifficulty(r)] += 1;
  for (const k of Object.keys(n)) assert.ok(n[k] >= 100, `${k}: ${n[k]}`);
});

test("limits: a first round turns medium and easy later than the other rounds", () => {
  const id = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}-1610612737-1610612738`;
  assert.deepEqual([1978, 1979, 2010, 2011].map((y) => level(id(y), "Conference Semifinals")), ["hard", "medium", "medium", "easy"]);
  assert.deepEqual([1984, 1985, 2018, 2019].map((y) => level(id(y), "First Round")), ["hard", "medium", "medium", "easy"]);
});

test("Jordan's Finals and LeBron's later rounds are easy, their first rounds are not", () => {
  assert.equal(level("1992-93-1610612741-1610612756", "NBA Finals"), "easy");
  assert.equal(level("1992-93-1610612741-1610612752", "Conference Finals"), "medium");
  assert.equal(level("2006-07-1610612739-1610612765", "Conference Finals"), "easy");
  assert.equal(level("2006-07-1610612739-1610612764", "First Round"), "medium");
  assert.equal(level("2010-11-1610612742-1610612748", "NBA Finals"), "easy");
});

test("Kobe's seven Finals are easy, the Lakers' other series of those years are not", () => {
  const lakers = rows.filter((r) => r.match_id.includes("1610612747") && r.season >= "1999-00" && r.season <= "2009-10");
  const finals = lakers.filter((r) => r.round === "NBA Finals");
  assert.equal(finals.length, 7);
  for (const r of finals) assert.equal(seriesDifficulty(r), "easy", r.match_id);
  for (const r of lakers) if (r.round !== "NBA Finals") assert.equal(seriesDifficulty(r), "medium", r.match_id);
});

test("a new season's series is levelled at once, without doubt", () => {
  for (const round of ["First Round", "NBA Finals"]) {
    const s = { match_id: "2026-27-1610612737-1610612738", round };
    assert.equal(seriesDifficulty(s), "easy");
    assert.equal(isUnsure(s), false);
  }
});
