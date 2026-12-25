// Node test for Who Are Ya's chip feedback (src/utils/whoAreYa.ts): the position chip, above all a missing position.
//   npm run test:who-are-ya      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// The sources import their siblings without extensions (bundler style): add ".ts", as test-name-lookup.mjs does.
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (/^\\.\\.?\\//.test(spec) && !/\\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.includes("/src/")) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  }`));
const { buildFeedback } = await import("../src/utils/whoAreYa.ts");

const player = (person_id, position) =>
  ({ person_id, full_name: `Player ${person_id}`, position, teams: [], birth_year: 1990, jersey: 1, draft: null });
const pos = (guess, mystery) => buildFeedback(player(1, guess), player(2, mystery)).pos;

test("a missing position on either side cannot be compared", () => {
  assert.deepEqual(pos(null, "G"), { text: "—", state: "na" });
  assert.deepEqual(pos("G", null), { text: "G", state: "na" });
  assert.deepEqual(pos(null, null), { text: "—", state: "na" });
});

test("equal positions hit, a shared family is close, unrelated positions miss", () => {
  assert.equal(pos("G", "G").state, "hit");
  assert.equal(pos("G", "G-F").state, "close");
  assert.equal(pos("G", "C").state, "miss");
});
