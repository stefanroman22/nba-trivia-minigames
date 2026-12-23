// Node test for src/utils/onlineWire.ts (the relay's turn clock and player photos as the screens get them),
// no dependencies:
//   npm run test:online-wire      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { rebaseTurnClock, withPhoto } from "../src/utils/onlineWire.ts";

const T = Date.parse("2026-12-23T12:00:00.000Z"); // the relay's clock when it sends
// The renderers' countdown formula (TicTacToe.tsx, ImposterGame.tsx).
const secondsLeft = (s, now) => Math.max(0, Math.ceil((s.deadlineTs - now) / 1000));
const urlFor = (id, v) => (v > 0 ? `/users/${id}/photo/?v=${v}` : null);

test("new relay, clocks equal", () => {
  const { state } = rebaseTurnClock({ deadlineTs: T + 25000, remainingMs: 25000 }, null, T);
  assert.equal(secondsLeft(state, T), 25);
});

test("device clock 90 s behind or ahead counts down the same", () => {
  for (const now of [T - 90000, T + 90000]) {
    const { state } = rebaseTurnClock({ deadlineTs: T + 25000, remainingMs: 25000 }, null, now);
    assert.equal(secondsLeft(state, now), 25);
    assert.equal(secondsLeft(state, now + 10000), 15);
    assert.equal(secondsLeft(state, now + 26000), 0);
  }
});

test("a state delivered 7 s late shows what the relay has left, and a re-broadcast never adds time", () => {
  for (const skew of [-90000, 0, 90000]) {
    const first = rebaseTurnClock({ deadlineTs: T + 25000, remainingMs: 25000 }, null, T + skew);
    // Sent 1 s later (a new 25 s turn), handled when the relay's clock is at T + 8000.
    const late = rebaseTurnClock({ deadlineTs: T + 26000, remainingMs: 25000 }, first.offset, T + 8000 + skew);
    assert.equal(secondsLeft(late.state, T + 8000 + skew), 18);
    // The same deadline again (an Imposter vote), 3 s late.
    const again = rebaseTurnClock({ deadlineTs: T + 26000, remainingMs: 16000 }, late.offset, T + 13000 + skew);
    assert.equal(again.state.deadlineTs, late.state.deadlineTs);
  }
});

test("a clamped remainingMs of 0 shows no time left and is not used as a clock sample", () => {
  const alone = rebaseTurnClock({ deadlineTs: T, remainingMs: 0 }, null, T + 90000);
  assert.equal(secondsLeft(alone.state, T + 90000), 0);
  assert.equal(alone.offset, null);
  assert.equal(rebaseTurnClock({ deadlineTs: T, remainingMs: 0 }, 90000, T + 95000).offset, 90000);
});

test("old relay (no remainingMs): the state and its deadlineTs are untouched", () => {
  const state = { deadlineTs: T + 25000 };
  const out = rebaseTurnClock(state, null, T - 90000);
  assert.equal(out.state, state);
  assert.equal(out.state.deadlineTs, T + 25000);
  assert.equal(out.offset, null);
});

test("no clock running, or no state: returned as is, offset kept", () => {
  const state = { deadlineTs: null, remainingMs: null };
  assert.equal(rebaseTurnClock(state, 5, T).state, state);
  assert.equal(rebaseTurnClock(state, 5, T).offset, 5);
  assert.equal(rebaseTurnClock(null, null, T).state, null);
});

test("new relay player: profile_photo is the photo URL, or null without one", () => {
  assert.equal(withPhoto({ id: "K7F3QD", photo_version: 3 }, urlFor).profile_photo, "/users/K7F3QD/photo/?v=3");
  assert.equal(withPhoto({ id: "K7F3QD", photo_version: 0 }, urlFor).profile_photo, null);
  assert.equal(withPhoto({ id: "K7F3QD" }, urlFor).profile_photo, null);
  assert.equal(withPhoto({ id: null, photo_version: 3 }, urlFor).profile_photo, null);
});

test("old relay player: the inline photo is kept", () => {
  const p = { id: "K7F3QD", profile_photo: "data:image/jpeg;base64,AAAA" };
  assert.equal(withPhoto(p, urlFor), p);
});
