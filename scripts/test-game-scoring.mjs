// Node test for src/utils/gameScoring.ts (the pure scoring rules the renderers import), no dependencies:
//   npm run test:game-scoring      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as scoring from "../src/utils/gameScoring.ts";
import {
  CAREER_PATH_MAX, careerPathScore,
  WHO_ARE_YA_MAX, WHO_ARE_YA_COST, whoAreYaScore,
  FAN_FAVORITES_MAX, fanFavoritesScore,
  WORDLE_MAX_GUESSES, wordlePoints,
  TTT_CELLS, TTT_POINTS, tttScore,
  CONTEXTO_MAX, contextoScore,
  SERIES_POINTS, SERIES_ROUNDS, levelPoints,
} from "../src/utils/gameScoring.ts";

test("series winner: 10 / 20 / 40 per right pick by level, 200 for a perfect Hard game", () => {
  assert.deepEqual(SERIES_POINTS, { easy: 10, medium: 20, hard: 40 });
  const game = { maxPoints: SERIES_POINTS.hard * SERIES_ROUNDS, difficulties: ["easy", "medium", "hard"].map((key) => ({ key, label: key, points: SERIES_POINTS[key] })) };
  assert.deepEqual(levelPoints(game, "easy"), { each: 10, max: 50 });
  assert.deepEqual(levelPoints(game, "medium"), { each: 20, max: 100 });
  assert.deepEqual(levelPoints(game, "hard"), { each: 40, max: 200 });
});

test("a game whose levels all pay the same, or that has none, has no points per level", () => {
  assert.equal(levelPoints({ maxPoints: 300, difficulties: [{ key: "easy", label: "Easy" }] }, "easy"), null);
  assert.equal(levelPoints({ maxPoints: 100 }, "medium"), null);
  assert.equal(levelPoints(undefined, "medium"), null);
});

test("career path: 200 minus 40 per miss, never below 40", () => {
  assert.equal(CAREER_PATH_MAX, 200);
  assert.equal(careerPathScore(0), 200);
  assert.equal(careerPathScore(2), 120);
  assert.equal(careerPathScore(6), 40);
  assert.equal(careerPathScore(9), 40);
});

test("who are ya: 250 minus 30 per miss, lowest win 40", () => {
  assert.equal(WHO_ARE_YA_MAX, 250);
  assert.equal(WHO_ARE_YA_COST, 30);
  assert.equal(whoAreYaScore(0), 250);
  assert.equal(whoAreYaScore(1), 220);
  assert.equal(whoAreYaScore(4), 130);
  assert.equal(whoAreYaScore(7), 40);
});

test("fan favorites: proportional to answers found, 200 for a clear", () => {
  assert.equal(FAN_FAVORITES_MAX, 200);
  assert.equal(fanFavoritesScore(8, 8), 200);
  assert.equal(fanFavoritesScore(3, 8), 75);
  assert.equal(fanFavoritesScore(0, 8), 0);
  assert.equal(fanFavoritesScore(0, 0), 0);
});

test("wordle: 500 jackpot solo, 200 online, minus one step per used attempt", () => {
  assert.equal(WORDLE_MAX_GUESSES, 5);
  assert.equal(wordlePoints(0, false), 500);
  assert.equal(wordlePoints(4, false), 100);
  assert.equal(wordlePoints(0, true), 200);
  assert.equal(wordlePoints(4, true), 40);
});

test("tic-tac-toe solo: 10 / 20 / 40 per cell by level, one cell extra for a cleared board", () => {
  assert.deepEqual(TTT_POINTS, { easy: 10, medium: 20, hard: 40 });
  assert.equal(tttScore(0, TTT_POINTS.medium), 0);
  assert.equal(tttScore(8, TTT_POINTS.medium), 160);
  assert.deepEqual(Object.values(TTT_POINTS).map((p) => tttScore(TTT_CELLS, p)), [100, 200, 400]);
});

test("starting five: no full-lineup bonus any more", () => {
  assert.equal("STARTING_FIVE_BONUS" in scoring, false);
});

test("contexto: 350 through ten guesses, minus 10 per guess after, floor 100", () => {
  assert.equal(CONTEXTO_MAX, 350);
  assert.equal(contextoScore(1), 350);
  assert.equal(contextoScore(10), 350);
  assert.equal(contextoScore(11), 340);
  assert.equal(contextoScore(40), 100);
  assert.equal(contextoScore(100), 100);
  // each hint takes 30 more, never below the floor
  assert.equal(contextoScore(16, 1), 260);
  assert.equal(contextoScore(21, 2), 180);
  assert.equal(contextoScore(40, 3), 100);
});
