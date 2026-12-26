import { test } from "node:test";
import assert from "node:assert/strict";
import { lookRoutes, newLookFindings, parseLook, resolveQa, globToRegExp } from "./qa-map.mjs";

const MAP = {
  "src/Game Renderers/CareerPath.tsx": { game: "career-path", routes: ["/career-path"] },
  "src/components/ScorePanel.tsx": { games: "*", routes: ["/"] },
  "src/components/ui/**": { games: "*", routes: ["/"] },
  "backend/users/**": { routes: ["/"], backend: true },
  "src/app/page.tsx": { routes: ["/"] },
};

test("globToRegExp handles ** and *", () => {
  assert.equal(globToRegExp("src/components/ui/**").test("src/components/ui/Button.tsx"), true);
  assert.equal(globToRegExp("src/components/ui/**").test("src/components/ux/Button.tsx"), false);
  assert.equal(globToRegExp("src/views/Leaderboard*").test("src/views/Leaderboard.tsx"), true);
});

test("a renderer maps to its game and route", () => {
  const r = resolveQa(["src/Game Renderers/CareerPath.tsx"], MAP);
  assert.deepEqual(r.games, ["career-path"]);
  assert.deepEqual(r.routes, ["/career-path"]);
  assert.equal(r.backend, false);
});

test("a shared component expands to all games", () => {
  const r = resolveQa(["src/components/ScorePanel.tsx", "src/Game Renderers/CareerPath.tsx"], MAP);
  assert.equal(r.games, "*");
  assert.deepEqual(r.routes, ["/", "/career-path"]);
});

test("backend paths set backend and keep routes", () => {
  const r = resolveQa(["backend/users/views.py"], MAP);
  assert.equal(r.backend, true);
  assert.deepEqual(r.routes, ["/"]);
  assert.deepEqual(r.games, []);
});

test("a per-game stylesheet maps to its game", () => {
  const r = resolveQa(["src/styles/CareerPath.css"], MAP);
  assert.deepEqual(r.games, ["career-path"]);
  assert.deepEqual(r.routes, ["/career-path"]);
});

test("unmapped frontend files fall back to the home route", () => {
  const r = resolveQa(["src/hooks/useThing.ts"], MAP);
  assert.deepEqual(r.routes, ["/"]);
  assert.deepEqual(r.unmapped, ["src/hooks/useThing.ts"]);
});

test("the look covers every touched route and audited game once, without /admin", () => {
  assert.deepEqual(lookRoutes({ routes: ["/", "/wordle", "/privacy#cookies", "/admin"] }, ["wordle", "contexto"]), ["/", "/wordle", "/privacy", "/contexto"]);
  assert.deepEqual(lookRoutes({ routes: [] }, []), []);
});

test("every look finding is a failure, and a look that did not finish never passes", () => {
  const line = "card-spill · /wordle · phone-320 end · div.x: \"Report\" sticks out by 61px (expected content inside its card)";
  assert.deepEqual(parseLook(`${line}\nLOOK: 1 finding(s), 0 error(s), 4 picture(s)`, "", 1), { failures: [`look: ${line}`], notes: ["LOOK: 1 finding(s), 0 error(s), 4 picture(s)"] });
  assert.equal(parseLook("ERROR /wordle phone-320: timeout\nLOOK: 0 finding(s), 1 error(s), 0 picture(s)", "", 2).failures.length, 1);
  assert.deepEqual(parseLook("LOOK: 0 finding(s), 0 error(s), 9 picture(s)", "", 0).failures, []);
  assert.match(parseLook("", "boom", null).failures[0], /did not finish.*boom/);
});

test("a look finding the screen had before the card is a note, a new one fails, and without a base all are new", () => {
  const f = (rule, selector) => ({ rule, route: "/wordle", selector, where: ["phone-320 end"], measured: "61px", expected: "inside" });
  const now = { findings: [f("card-spill", "div.x > a:nth-of-type(2)"), f("squeezed", "div.y")] };
  const r = newLookFindings(now, { findings: [f("card-spill", "div.x > a:nth-of-type(3)")] });
  assert.equal(r.fresh.length, 1);
  assert.match(r.fresh[0], /^look: squeezed/);
  assert.match(r.old[0], /^already there before this card: look: card-spill/);
  assert.equal(newLookFindings(now, null).fresh.length, 2);
});

test("a page file maps to its own route, also a nested one", () => {
  assert.deepEqual(resolveQa(["src/app/privacy/page.tsx", "src/app/label/series/page.tsx"], MAP), { games: [], routes: ["/privacy", "/label/series"], backend: false, unmapped: [] });
  assert.deepEqual(resolveQa(["src/app/page.tsx"], MAP).routes, ["/"]);
});
