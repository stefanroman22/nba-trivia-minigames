// Node test for the pure parts behind GAME_DESIGN_CONSTRAINTS Rule 4.9 and 4.11: how far a game scrolls to show
// something, where the page rests for a game (src/utils/bringIntoView.ts deltaFor, restFor) and how wide a name is on two lines (src/utils/nameFit.ts twoLineEm).
//   npm run test:in-view      (node --experimental-strip-types; Node >= 22.6)
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

// The utils import each other bundler style, without extensions.
register("data:text/javascript," + encodeURIComponent(`
  import { existsSync } from "node:fs";
  export async function resolve(spec, ctx, next) {
    if (/^\\.\\.?\\//.test(spec) && !/\\.[cm]?[jt]sx?$/.test(spec) && ctx.parentURL?.includes("/src/")) {
      const url = new URL(spec + ".ts", ctx.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(spec, ctx);
  }
`));
const { deltaFor, followY, restFor } = await import("../src/utils/bringIntoView.ts");
const { longestPart, twoLineEm } = await import("../src/utils/nameFit.ts");

const band = { top: 60, bottom: 660 };

test("already visible: no scroll", () => {
  assert.equal(deltaFor({ top: 60, bottom: 660 }, band), 0);
  assert.equal(deltaFor({ top: 200, bottom: 300 }, band), 0);
});
test("above or below: the least that shows it, with 12px of air", () => {
  assert.equal(deltaFor({ top: 0, bottom: 100 }, band), -72);
  assert.equal(deltaFor({ top: 640, bottom: 740 }, band), 92);
});
test("nearly as tall as the band: the air shrinks so both edges stay in", () => {
  assert.equal(deltaFor({ top: 100, bottom: 690 }, band), 35);
});
test("taller than the band: its top lines up", () => {
  assert.equal(deltaFor({ top: 100, bottom: 900 }, band), 40);
});

// A 708px screen with a 64px header.
const rest = (top, bottom, must) => restFor({ top, bottom }, 708, 64, must);
test("a card that fits from the top of the page: the page rests at the top", () => {
  assert.equal(rest(132, 640), 0);
  assert.equal(rest(132, 708), 0);
  assert.equal(rest(132, 640, { bottom: 800, with: 812 }), 0);
});
test("a card that does not fit: its top 8px under the header, also when it is taller than the screen", () => {
  assert.equal(rest(132, 709), 60);
  assert.equal(rest(132, 1500), 60);
  assert.equal(rest(40, 900), 0);
});
test("the answer row sideways, or a result's buttons, only when they would be off the screen", () => {
  assert.equal(rest(132, 900, { bottom: 768, with: 780 }), 60);
  assert.equal(rest(132, 900, { bottom: 850, with: 862 }), 154);
});

test("to a message under a growing board: the growth at once, the rest gliding, never past the goal", () => {
  assert.equal(followY(100, 150, 0, 0), 100);
  assert.equal(followY(100, 110, 10, 16), 110);
  assert.equal(followY(100, 110, 40, 16), 110);
  assert.ok(followY(100, 150, 10, 16) > 110 && followY(100, 150, 10, 16) < 125);
  assert.equal(followY(100, 150, 0, 5000), 150);
});

test("a name takes its best break: at a space or after a hyphen, never inside a word", () => {
  assert.equal(twoLineEm("Nene"), twoLineEm("Nene Nene"));
  assert.ok(twoLineEm("Giannis Antetokounmpo") === twoLineEm("Antetokounmpo"));
  assert.ok(twoLineEm("Shai Gilgeous-Alexander") < twoLineEm("GilgeousAlexander"));
  assert.ok(twoLineEm("") === 0);
});
test("longestPart counts the letters of the longest unbreakable part", () => {
  assert.equal(longestPart("Shai Gilgeous-Alexander"), 9);
  assert.equal(longestPart("Nene"), 4);
});
