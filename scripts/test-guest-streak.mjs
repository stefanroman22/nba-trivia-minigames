// Node test for src/utils/guestStreak.ts (the guest's daily streak kept in localStorage), no dependencies:
//   npm run test:guest-streak      (node --experimental-strip-types; Node >= 22.6)
// Run it under different machine time zones: TZ=UTC and TZ=Asia/Tokyo must both pass.
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

// The app's modules import each other without a file extension (bundler resolution); Node needs one.
register(
  "data:text/javascript," +
    encodeURIComponent(`export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); }
  catch (e) { if (spec.startsWith(".")) return next(spec + ".ts", ctx); throw e; }
}`),
);

// Minimal browser localStorage; `blocked` makes every call throw like a blocked storage.
const store = new Map();
let blocked = false;
globalThis.localStorage = {
  getItem: (k) => { if (blocked) throw new Error("blocked"); return store.has(k) ? store.get(k) : null; },
  setItem: (k, v) => { if (blocked) throw new Error("blocked"); store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};

const { previousParisDay, nextGuestStreak, readGuestStreak, recordGuestStreak, subscribeGuestStreak } = await import("../src/utils/guestStreak.ts");
const KEY = "sq:daily-streak";
const at = (iso) => new Date(iso);
const reset = () => { store.clear(); blocked = false; };

test("first play gives 1", () => {
  assert.deepEqual(nextGuestStreak(null, "2026-12-23", 120), { day: "2026-12-23", count: 1 });
});

test("yesterday + 3 and a play today gives 4", () => {
  assert.deepEqual(nextGuestStreak({ day: "2026-12-22", count: 3 }, "2026-12-23", 80), { day: "2026-12-23", count: 4 });
});

test("the same day twice stays", () => {
  const stored = { day: "2026-12-23", count: 4 };
  assert.deepEqual(nextGuestStreak(stored, "2026-12-23", 80), stored);
});

test("a later day already stored is never moved backwards", () => {
  const stored = { day: "2026-12-24", count: 5 };
  assert.deepEqual(nextGuestStreak(stored, "2026-12-23", 80), stored);
});

test("a gap of two days resets to 1", () => {
  assert.deepEqual(nextGuestStreak({ day: "2026-12-21", count: 9 }, "2026-12-23", 80), { day: "2026-12-23", count: 1 });
});

test("a score of 0 never counts", () => {
  assert.equal(nextGuestStreak(null, "2026-12-23", 0), null);
  const stored = { day: "2026-12-22", count: 3 };
  assert.deepEqual(nextGuestStreak(stored, "2026-12-23", 0), stored);
  assert.deepEqual(nextGuestStreak(stored, "2026-12-23", -5), stored);
});

test("previousParisDay over a month, a year and a DST boundary", () => {
  assert.equal(previousParisDay("2026-03-01"), "2026-02-28");
  assert.equal(previousParisDay("2028-03-01"), "2028-02-29");
  assert.equal(previousParisDay("2027-01-01"), "2026-12-31");
  assert.equal(previousParisDay("2026-03-29"), "2026-03-28"); // spring forward (Paris)
  assert.equal(previousParisDay("2026-03-30"), "2026-03-29");
  assert.equal(previousParisDay("2026-10-25"), "2026-10-24"); // fall back (Paris)
  assert.equal(previousParisDay("2026-10-26"), "2026-10-25");
});

test("record then read: a play today shows 1; a play the day after adds one", () => {
  reset();
  recordGuestStreak("2026-12-23", 100);
  assert.equal(readGuestStreak(at("2026-12-23T10:00:00Z")), 1);
  recordGuestStreak("2026-12-24", 100);
  assert.equal(readGuestStreak(at("2026-12-24T10:00:00Z")), 2);
  recordGuestStreak("2026-12-24", 100);
  assert.equal(readGuestStreak(at("2026-12-24T10:00:00Z")), 2);
});

test("the stored count shows until the day after, then it is stale", () => {
  reset();
  store.set(KEY, JSON.stringify({ day: "2026-12-22", count: 3 }));
  assert.equal(readGuestStreak(at("2026-12-22T12:00:00Z")), 3);
  assert.equal(readGuestStreak(at("2026-12-23T12:00:00Z")), 3); // yesterday: can still be extended
  assert.equal(readGuestStreak(at("2026-12-24T12:00:00Z")), 0); // stale
});

test("the Paris day decides, not the machine's", () => {
  reset();
  store.set(KEY, JSON.stringify({ day: "2026-12-22", count: 3 }));
  // 23:30 UTC on the 23rd is already the 24th in Paris: the 22nd is two days back.
  assert.equal(readGuestStreak(at("2026-12-23T23:30:00Z")), 0);
});

test("readGuestStreak is 0 for corrupt or odd storage", () => {
  reset();
  assert.equal(readGuestStreak(at("2026-12-23T12:00:00Z")), 0); // nothing stored
  for (const raw of ["not json", "null", "[]", "{}", '{"day":"2026-12-23"}', '{"day":"2026-12-23","count":0}', '{"day":5,"count":2}', '{"day":"today","count":2}']) {
    store.set(KEY, raw);
    assert.equal(readGuestStreak(at("2026-12-23T12:00:00Z")), 0, raw);
  }
});

test("a corrupt value is replaced by the next play", () => {
  reset();
  store.set(KEY, "not json");
  recordGuestStreak("2026-12-23", 50);
  assert.equal(readGuestStreak(at("2026-12-23T12:00:00Z")), 1);
});

test("blocked storage never throws", () => {
  reset();
  blocked = true;
  assert.doesNotThrow(() => recordGuestStreak("2026-12-23", 100));
  assert.equal(readGuestStreak(at("2026-12-23T12:00:00Z")), 0);
});

test("a recorded play notifies subscribers after the write, until they unsubscribe", () => {
  reset();
  const now = at("2026-12-23T12:00:00Z");
  const seen = [];
  const off = subscribeGuestStreak(() => seen.push(readGuestStreak(now)));
  recordGuestStreak("2026-12-23", 100);
  off();
  recordGuestStreak("2026-12-24", 100);
  assert.deepEqual(seen, [1]);
});
