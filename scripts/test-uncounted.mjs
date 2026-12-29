// Node test for src/utils/uncounted.ts (logged-out games of an admin's browser are not sent), no dependencies:
//   npm run test:uncounted      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
let blocked = false;
globalThis.localStorage = {
  getItem: (k) => { if (blocked) throw new Error("blocked"); return store.has(k) ? store.get(k) : null; },
  setItem: (k, v) => { if (blocked) throw new Error("blocked"); store.set(k, String(v)); },
};
const { isBrowserUncounted, markAdminBrowser, setBrowserUncounted, skipsRecording } = await import("../src/utils/uncounted.ts");

const LIVE = "https://api.example.com/trivia";
const LOCAL = "http://localhost:8000/trivia";
const HOST = "example.com";
const reset = () => { store.clear(); blocked = false; };

test("an ordinary visitor's games are sent and nothing is stored", () => {
  reset();
  assert.equal(skipsRecording(`${LIVE}/log-session/`, false, HOST), false);
  assert.equal(skipsRecording(`${LIVE}/log-guesses/`, false, HOST), false);
  assert.equal(store.size, 0);
});

test("a browser an admin signed in on sends no logged-out games, only signed-in ones", () => {
  reset();
  markAdminBrowser();
  assert.equal(skipsRecording(`${LIVE}/log-session/`, false, HOST), true);
  assert.equal(skipsRecording(`${LIVE}/log-guesses/`, false, HOST), true);
  assert.equal(skipsRecording(`${LIVE}/log-session/`, true, HOST), false);
  assert.equal(skipsRecording(`${LIVE}/daily-play/`, false, HOST), false);
});

test("the switch wins over a later admin sign-in", () => {
  reset();
  setBrowserUncounted(false);
  markAdminBrowser();
  assert.equal(isBrowserUncounted(), false);
  setBrowserUncounted(true);
  assert.equal(isBrowserUncounted(), true);
});

test("a local copy on the deployed backend sends nothing, on a local backend it does", () => {
  reset();
  assert.equal(skipsRecording(`${LIVE}/log-session/`, false, "localhost"), true);
  assert.equal(skipsRecording(`${LOCAL}/log-session/`, false, "localhost"), false);
});

test("blocked storage counts as an ordinary browser and never throws", () => {
  reset();
  blocked = true;
  markAdminBrowser();
  assert.equal(skipsRecording(`${LIVE}/log-session/`, false, HOST), false);
});
