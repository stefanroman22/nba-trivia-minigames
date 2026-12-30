// Node test for the pure parts behind GAME_DESIGN_CONSTRAINTS Rule 4.9 and 4.11: how far a game scrolls to show
// something (src/utils/bringIntoView.ts deltaFor) and how wide a name is on two lines (src/utils/nameFit.ts twoLineEm).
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
const { deltaFor, deltaSince } = await import("../src/utils/bringIntoView.ts");
const { longestPart, twoLineEm } = await import("../src/utils/nameFit.ts");

const band = { top: 60, bottom: 660 };

test("already visible: no scroll", () => {
  assert.equal(deltaFor({ top: 60, bottom: 660 }, band, "top"), 0);
  assert.equal(deltaFor({ top: 200, bottom: 300 }, band, "bottom"), 0);
});
test("above or below: the least that shows it, with 12px of air", () => {
  assert.equal(deltaFor({ top: 0, bottom: 100 }, band, "top"), -72);
  assert.equal(deltaFor({ top: 640, bottom: 740 }, band, "top"), 92);
});
test("nearly as tall as the band: the air shrinks so both edges stay in", () => {
  assert.equal(deltaFor({ top: 100, bottom: 690 }, band, "top"), 35);
});
test("taller than the band: its anchor edge lines up", () => {
  assert.equal(deltaFor({ top: 100, bottom: 900 }, band, "top"), 40);
  assert.equal(deltaFor({ top: 100, bottom: 900 }, band, "bottom"), 240);
});

// A field that stood at 560..606 with its message line to 634, and a keyboard that leaves 60..374.
const typing = { top: 60, bottom: 374 };
const field = (y) => ({ top: 560 - y, bottom: 634 - y });
test("the keyboard over the field: the line ends 12px above it, whatever the browser scrolled first", () => {
  assert.equal(deltaSince(field(0), typing, 0), 272);
  assert.equal(deltaSince(field(400), typing, 400), -128); // parked near the top: taken back
  assert.equal(deltaSince(field(150), typing, 150), 122);
  assert.equal(deltaSince(field(272), typing, 272), 0); // there: a second look moves nothing
});
test("a field the keyboard leaves in sight goes back to where it was", () => {
  assert.equal(deltaSince({ top: 200, bottom: 274 }, typing, 0), 0);
  assert.equal(deltaSince({ top: 100, bottom: 174 }, typing, 100), -100);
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
