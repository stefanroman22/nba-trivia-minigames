// Node test for src/utils/guestIdentity.ts (who a visitor without an account is online), no dependencies:
//   npm run test:guest-identity      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
let page = 0;
/** The module as a freshly loaded page has it. */
const load = () => import(`../src/utils/guestIdentity.ts?page=${++page}`);

test("nothing is stored until the visitor goes online; then a reload is the same guest", async () => {
  store.clear();
  const a = await load();
  const g = a.readGuest();
  assert.match(g.key, /^[a-f0-9]{64}$/);
  assert.match(a.guestDisplayName(g), /^Guest\d{4}$/);
  assert.equal(store.size, 0);
  a.setGuestName(" Dunker ");
  a.storeGuest();
  const b = await load();
  assert.deepEqual(b.readGuest(), { ...g, name: "Dunker" });
  assert.equal(b.guestDisplayName(b.readGuest()), "Dunker");
});

test("an emptied name falls back to the default; a bad stored one is dropped", async () => {
  const a = await load();
  a.setGuestName("");
  assert.equal(a.guestDisplayName(a.readGuest()), a.readGuest().fallback);
  store.set("sq:guest", JSON.stringify({ ...a.readGuest(), name: "<b>" }));
  assert.equal((await load()).readGuest().name, "");
  store.set("sq:guest", "{broken");
  assert.match((await load()).readGuest().key, /^[a-f0-9]{64}$/);
});

test("names follow the username rule", async () => {
  const { isGuestName } = await load();
  for (const ok of ["abc", "Guest4821", "a_b_c", "x".repeat(20)]) assert.ok(isGuestName(ok), ok);
  for (const bad of ["", "ab", "a b", "é_é_é", "x".repeat(21)]) assert.ok(!isGuestName(bad), bad);
});

test("the stand-in's name is never a visitor's", async () => {
  store.set("sq:guest", JSON.stringify({ ...(await load()).readGuest(), fallback: "Guest9917", name: "" }));
  assert.notEqual((await load()).readGuest().fallback, "Guest9917");
  // The number that would make it: the next one is taken.
  store.clear();
  const real = crypto.getRandomValues.bind(crypto);
  const numbers = [8917, 8917, 5];
  crypto.getRandomValues = (a) => { if (a instanceof Uint16Array) { a[0] = numbers.shift(); return a; } return real(a); };
  try {
    assert.equal((await load()).readGuest().fallback, "Guest1005");
  } finally {
    crypto.getRandomValues = real;
  }
});
