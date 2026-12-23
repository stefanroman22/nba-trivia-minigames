// Node test for src/utils/dailyResume.ts (the saved board of a running solo daily game: save, resume, finished):
//   npm run check:daily-resume      (also run by `npm run lint`, so CI covers it on Node 20)
//
// dailyResume.ts has no imports, so it is transpiled here with the project's own TypeScript (Node 20 has no
// --experimental-strip-types) and imported from a data: URL, like check-daily-flow.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/utils/dailyResume.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { saveDailyBoard, loadDailyBoard, beforeDailyReset, findDailyBoard, updateDailyGuesses, clearDailyBoard, resumeDailyQuestion } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

/** An in-memory Storage. */
function fakeStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

const KEY = "nba-mg:daily-board:wordle";
const DAY = "2026-12-07";
const board = (over = {}) => ({ game: "wordle", day: DAY, qid: "CURRY", guesses: [], ...over });

test("save then load for the same day returns the board", () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES", "HAYES"] }), s);
  assert.deepEqual(loadDailyBoard("wordle", DAY, s), board({ guesses: ["JAMES", "HAYES"] }));
  assert.ok(s.m.has(KEY));
});

test("an empty board saved at Play resumes with no guesses and the saved qid", () => {
  const s = fakeStore();
  saveDailyBoard(board(), s);
  const loaded = loadDailyBoard("wordle", DAY, s);
  assert.deepEqual(loaded.guesses, []);
  assert.equal(loaded.qid, "CURRY");
});

test("updateDailyGuesses appends and survives a reload (a new load)", () => {
  const s = fakeStore();
  saveDailyBoard(board(), s);
  updateDailyGuesses("wordle", DAY, ["JAMES"], s);
  updateDailyGuesses("wordle", DAY, ["JAMES", "HAYES"], s);
  const loaded = loadDailyBoard("wordle", DAY, s);
  assert.deepEqual(loaded.guesses, ["JAMES", "HAYES"]);
  assert.equal(loaded.qid, "CURRY");
});

test("a different day returns null and removes the record", () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES"] }), s);
  assert.equal(loadDailyBoard("wordle", "2026-12-08", s), null);
  assert.equal(s.m.has(KEY), false);
  assert.equal(loadDailyBoard("wordle", DAY, s), null);
});

test("updateDailyGuesses for another day leaves the record alone", () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES"] }), s);
  updateDailyGuesses("wordle", "2026-12-08", ["MOSES"], s);
  assert.deepEqual(loadDailyBoard("wordle", DAY, s).guesses, ["JAMES"]);
});

test("updateDailyGuesses with no record writes nothing", () => {
  const s = fakeStore();
  updateDailyGuesses("wordle", DAY, ["JAMES"], s);
  assert.equal(s.m.size, 0);
});

test("finished game (won, out of guesses, gave up): clear makes the next load null", () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES", "CURRY"] }), s);
  clearDailyBoard("wordle", s);
  assert.equal(loadDailyBoard("wordle", DAY, s), null);
  assert.equal(s.m.size, 0);
  // a late update after the finish must not bring the board back
  updateDailyGuesses("wordle", DAY, ["JAMES", "CURRY"], s);
  assert.equal(s.m.size, 0);
});

test("games are stored apart", () => {
  const s = fakeStore();
  saveDailyBoard(board(), s);
  saveDailyBoard({ game: "contexto", day: DAY, qid: "201939", guesses: ["2544"] }, s);
  clearDailyBoard("wordle", s);
  assert.equal(loadDailyBoard("wordle", DAY, s), null);
  assert.deepEqual(loadDailyBoard("contexto", DAY, s).guesses, ["2544"]);
});

test("malformed JSON or shape returns null (and is dropped)", () => {
  for (const raw of ["{nope", "null", "[]", JSON.stringify({ game: "wordle", day: DAY, qid: "CURRY", guesses: [1] }), JSON.stringify({ game: "contexto", day: DAY, qid: "CURRY", guesses: [] })]) {
    const s = fakeStore({ [KEY]: raw });
    assert.equal(loadDailyBoard("wordle", DAY, s), null, raw);
    assert.equal(s.m.has(KEY), false, raw);
  }
});

test("a store whose getItem/setItem/removeItem throw never throws and loads null", () => {
  const boom = () => { throw new Error("blocked"); };
  const s = { getItem: boom, setItem: boom, removeItem: boom };
  assert.doesNotThrow(() => saveDailyBoard(board(), s));
  assert.equal(loadDailyBoard("wordle", DAY, s), null);
  assert.doesNotThrow(() => updateDailyGuesses("wordle", DAY, ["MOSES"], s));
  assert.doesNotThrow(() => clearDailyBoard("wordle", s));
});

test("no storage at all (null) plays on without throwing", () => {
  assert.doesNotThrow(() => saveDailyBoard(board(), null));
  assert.equal(loadDailyBoard("wordle", DAY, null), null);
  assert.doesNotThrow(() => updateDailyGuesses("wordle", DAY, ["MOSES"], null));
  assert.doesNotThrow(() => clearDailyBoard("wordle", null));
});

test("the default store is globalThis.localStorage (absent in Node: no throw, null)", () => {
  assert.doesNotThrow(() => saveDailyBoard(board()));
  assert.equal(loadDailyBoard("wordle", DAY), null);
  assert.doesNotThrow(() => clearDailyBoard("wordle"));
});

test("a status answer is current only before the reset it named", () => {
  const reset = "2026-12-07T23:00:00Z";
  assert.equal(beforeDailyReset(reset, Date.parse(reset) - 1), true);
  assert.equal(beforeDailyReset(reset, Date.parse(reset)), false);
  assert.equal(beforeDailyReset(reset, Date.parse(reset) + 3_600_000), false);
  assert.equal(beforeDailyReset(undefined, 0), false);
  assert.equal(beforeDailyReset("soon", 0), false);
});

// ---- A start answered "already played" with no board resumed (MiniGame.handleStart) ----
test("already played: the board saved for the day the server names now is found", async () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES"] }), s);
  assert.deepEqual(await findDailyBoard("wordle", async () => ({ day: DAY }), s), board({ guesses: ["JAMES"] }));
});

test("already played: a finished game has no board to find", async () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["CURRY"] }), s);
  clearDailyBoard("wordle", s);
  assert.equal(await findDailyBoard("wordle", async () => ({ day: DAY }), s), null);
});

test("already played: no day from the server finds nothing and keeps the board", async () => {
  for (const status of [async () => null, async () => ({})]) {
    const s = fakeStore();
    saveDailyBoard(board(), s);
    assert.equal(await findDailyBoard("wordle", status, s), null);
    assert.ok(s.m.has(KEY));
  }
});

test("already played: a board of another day than the server's is dropped, not resumed", async () => {
  const s = fakeStore();
  saveDailyBoard(board({ guesses: ["JAMES"] }), s);
  assert.equal(await findDailyBoard("wordle", async () => ({ day: "2026-12-08" }), s), null);
  assert.equal(s.m.has(KEY), false);
});

// ---- Resume of a Contexto board (wordleDaily.resumeDailyPlay's logic, with the question load stubbed) ----
const CX_KEY = "nba-mg:daily-board:contexto";
const cxBoard = { game: "contexto", day: DAY, qid: "201939", guesses: ["2544", "201142"] };
const question = (personId) => ({ day: DAY, secret: { person_id: personId }, ranking: [] });
const qidOf = (q) => String(q.secret.person_id);

test("resume: the day's question is the board's -> ok, the board stays for the guesses to come", async () => {
  const s = fakeStore();
  saveDailyBoard(cxBoard, s);
  const days = [];
  const r = await resumeDailyQuestion(cxBoard, { load: async (d) => { days.push(d); return question(201939); }, qidOf }, s);
  assert.equal(r.kind, "ok");
  assert.equal(r.question.secret.person_id, 201939);
  assert.deepEqual(days, [DAY], "loads the question of the board's (server) day");
  assert.deepEqual(loadDailyBoard("contexto", DAY, s), cxBoard);
});

test("resume: a failed load (null or thrown, e.g. offline) keeps the board for the next Play", async () => {
  for (const load of [async () => null, async () => { throw new Error("offline"); }]) {
    const s = fakeStore();
    saveDailyBoard(cxBoard, s);
    const r = await resumeDailyQuestion(cxBoard, { load, qidOf }, s);
    assert.equal(r.kind, "unavailable");
    assert.ok(s.m.has(CX_KEY));
    assert.deepEqual(loadDailyBoard("contexto", DAY, s).guesses, ["2544", "201142"]);
  }
});

test("resume: a loaded question that is not the board's drops the board (the day reads as played)", async () => {
  const s = fakeStore();
  saveDailyBoard(cxBoard, s);
  const r = await resumeDailyQuestion(cxBoard, { load: async () => question(1628983), qidOf }, s);
  assert.equal(r.kind, "mismatch");
  assert.equal(s.m.has(CX_KEY), false);
  assert.equal(loadDailyBoard("contexto", DAY, s), null);
});

test("resume with a throwing store never throws", async () => {
  const boom = () => { throw new Error("blocked"); };
  const s = { getItem: boom, setItem: boom, removeItem: boom };
  const r = await resumeDailyQuestion(cxBoard, { load: async () => question(1628983), qidOf }, s);
  assert.equal(r.kind, "mismatch");
});
