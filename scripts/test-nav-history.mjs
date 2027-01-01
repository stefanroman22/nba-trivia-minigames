// Node test for src/utils/navHistory.ts (Back closes an open window first, Back returns to the y you left), no dependencies:
//   npm run test:nav-history      (node --experimental-strip-types; Node >= 22.6)
//
// Drives the module with a small fake browser: a history stack with async traversals, a page whose
// height can change, and a hand-cranked clock. The real thing is covered by the browser checks (UI-25).
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createNavHistory } from "../src/utils/navHistory.ts";

function fakeBrowser() {
  const listeners = {};
  const on = (type, fn) => { (listeners[type] ??= new Set()).add(fn); };
  const emit = (type, e = {}) => {
    let stopped = false;
    const ev = { ...e, stopImmediatePropagation: () => { stopped = true; } };
    for (const fn of [...(listeners[type] ?? [])]) { if (stopped) break; fn(ev); }
    return stopped;
  };
  const entries = [{ url: "https://x.test/", state: null }];
  let at = 0;
  let y = 0;
  const loc = {};
  for (const k of ["pathname", "hash", "href", "search"]) Object.defineProperty(loc, k, { get: () => new URL(entries[at].url)[k] });
  const abs = (url) => (url == null ? entries[at].url : new URL(url, entries[at].url).href);
  const history = {
    scrollRestoration: "auto",
    get state() { return entries[at].state; },
    pushState(state, _t, url) { entries.splice(at + 1, Infinity, { url: abs(url), state: structuredClone(state) }); at++; },
    replaceState(state, _t, url) { entries[at] = { url: abs(url), state: structuredClone(state) }; },
    go(n) { setTimeout(() => { if (entries[at + n]) { at += n; win.nextSaw += emit("popstate") ? 0 : 1; } }, 5); },
    back() { win.backs++; if (win.backDelay === null) return; setTimeout(() => this.go(-1), win.backDelay); },
    forward() { this.go(1); },
  };
  const root = { scrollHeight: 3000 };
  const lists = []; // the data-keep-scroll lists on screen
  const win = {
    nextSaw: 0, backs: 0, backDelay: 0 /* null: the browser drops it */, lists, history, location: loc, innerHeight: 600, document: { documentElement: root, readyState: "complete", querySelectorAll: () => lists },
    get scrollY() { return y; },
    scrollTo({ top }) { y = Math.max(0, Math.min(top, root.scrollHeight - 600)); emit("scroll"); },
    setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t),
    requestAnimationFrame: (fn) => setTimeout(fn, 16), cancelAnimationFrame: (t) => clearTimeout(t),
    addEventListener: on, removeEventListener: (type, fn) => listeners[type]?.delete(fn),
  };
  return { win, root, emit, entries, at: () => at };
}

const NEXT = { __NA: true };
function setup() {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  mock.method(performance, "now", () => Date.now());
  const b = fakeBrowser();
  const nav = createNavHistory(b.win);
  b.win.history.replaceState(NEXT, "", undefined); // Next's first write
  nav.committed("/");
  const run = (ms) => { for (let i = 0; i < ms; i += 5) mock.timers.tick(5); };
  run(20);
  const go = (path) => { nav.mark(); b.win.history.pushState(NEXT, "", path); nav.committed(new URL(path, "https://x.test").pathname); run(5); };
  const back = () => { b.win.history.go(-1); run(10); };
  return { ...b, nav, run, go, back, done: () => { mock.timers.reset(); mock.restoreAll(); } };
}

test("Back and Forward return to the exact y; a new page opens at the top", () => {
  const t = setup();
  t.win.scrollTo({ top: 700 });
  t.go("/wordle");
  assert.equal(t.win.scrollY, 0);
  t.win.scrollTo({ top: 350 });
  t.back();
  t.nav.committed("/");
  assert.equal(t.win.scrollY, 700);
  t.run(2000);
  t.win.history.go(1); t.run(10);
  t.nav.committed("/wordle");
  assert.equal(t.win.scrollY, 350);
  t.done();
});

test("a page that is still short is followed as it grows, and input ends that", () => {
  const t = setup();
  t.win.scrollTo({ top: 2000 });
  t.go("/wordle");
  t.root.scrollHeight = 1000;
  t.back();
  t.nav.committed("/");
  assert.equal(t.win.scrollY, 400);
  t.run(1800); t.root.scrollHeight = 3000; t.run(40);
  assert.equal(t.win.scrollY, 2000);
  t.done();

  const u = setup();
  u.win.scrollTo({ top: 2000 });
  u.go("/wordle");
  u.root.scrollHeight = 1000;
  u.back();
  u.nav.committed("/");
  u.emit("wheel");
  u.root.scrollHeight = 3000; u.run(100);
  assert.equal(u.win.scrollY, 400);
  u.done();
});

test("Back closes the window, stays on the page, and the router never sees it", () => {
  const t = setup();
  t.go("/wordle");
  t.win.nextSaw = 0;
  let closed = 0;
  t.nav.registerOverlay(() => { closed++; });
  t.run(5);
  assert.equal(t.entries.length, 3);
  t.back();
  assert.deepEqual([closed, t.at(), t.win.nextSaw], [1, 1, 0]);
  t.back();
  assert.deepEqual([t.win.location.pathname, t.win.nextSaw], ["/", 1]);
  t.done();
});

test("closing by hand leaves no extra step; a drawer that opens a modal reuses the entry", () => {
  const t = setup();
  t.go("/wordle");
  const offDrawer = t.nav.registerOverlay(() => {});
  t.run(5);
  offDrawer();
  const offModal = t.nav.registerOverlay(() => {});
  t.run(20);
  assert.deepEqual([t.entries.length, t.at()], [3, 2]);
  let settled = 0;
  offModal();
  t.nav.whenSettled(() => { settled = t.at(); });
  t.run(60);
  assert.deepEqual([t.at(), settled], [1, 1]);
  // Forward onto the used-up entry steps straight back off it.
  t.win.history.go(1); t.run(70);
  assert.equal(t.at(), 1);
  t.back();
  assert.equal(t.win.location.pathname, "/");
  t.done();
});

test("two windows: Back closes the top one and still guards the other; leaving the page closes what is open", () => {
  const t = setup();
  t.go("/wordle");
  const closed = [];
  t.nav.registerOverlay(() => closed.push("a"));
  t.nav.registerOverlay(() => closed.push("b"));
  t.run(5);
  t.back(); t.run(10);
  assert.deepEqual([closed.join(), t.at()], ["b", 2]);
  t.win.history.go(-2); t.run(10);
  assert.deepEqual([closed.join(), t.at()], ["b,a", 0]);
  t.done();
});

test("a navigation while a window is open replaces its entry", () => {
  const t = setup();
  t.nav.registerOverlay(() => {});
  t.run(5);
  assert.equal(t.nav.onOverlayEntry(), true);
  t.win.history.replaceState(NEXT, "", "/wordle"); // router.replace
  assert.equal(t.nav.onOverlayEntry(), false);
  assert.equal(t.entries.length, 2);
  t.done();
});

test("a list marked data-keep-scroll comes back where it was, also when it renders late; a new page starts at its top", () => {
  const t = setup();
  const grid = () => ({ dataset: { keepScroll: "games" }, scrollTop: 0 });
  t.win.lists.push(grid());
  t.win.lists[0].scrollTop = 420;
  t.emit("scroll", { target: t.win.lists[0] });
  t.run(400);
  assert.equal(Object.values(t.win.history.state.sqPos)[0].lists.games, 420); // a reload has it too
  t.go("/wordle");
  t.win.lists.splice(0, 1);
  t.back();
  t.nav.committed("/");
  t.win.lists.push(grid());
  t.run(40);
  assert.equal(t.win.lists[0].scrollTop, 420);
  t.run(2000);
  t.win.lists[0] = grid();
  t.go("/profile"); t.go("/");
  assert.equal(t.win.lists[0].scrollTop, 0);
  t.done();
});

for (const [how, open] of [["push", (t) => t.go("/profile")], ["replace", (t) => { t.win.history.replaceState(NEXT, "", "/profile"); t.nav.committed("/profile"); }]]) {
  test(`a link (${how}) pressed while Back is still loading its page opens at the top, and is remembered`, () => {
    const t = setup();
    t.win.scrollTo({ top: 700 });
    t.go("/wordle");
    t.win.scrollTo({ top: 350 });
    t.back(); // "/" has not committed yet
    open(t);
    assert.equal(t.win.scrollY, 0);
    t.win.scrollTo({ top: 200 });
    t.go("/terms");
    t.back();
    t.nav.committed("/profile");
    assert.equal(t.win.scrollY, 200);
    t.done();
  });
}

/** A window closed by hand whose history.back() does not answer in time. */
function closedWithoutAnswer(delay) {
  const t = setup();
  t.go("/wordle");
  const off = t.nav.registerOverlay(() => {});
  t.run(5);
  t.win.backs = 0;
  t.win.backDelay = delay;
  off();
  return t;
}

test("a dropped back() is not repeated, and what waited for it runs", () => {
  const t = closedWithoutAnswer(null);
  let ran = 0;
  t.nav.whenSettled(() => { ran++; });
  t.run(4000);
  t.nav.whenSettled(() => { ran++; });
  t.run(20);
  assert.deepEqual([t.win.backs, ran, t.nav.onOverlayEntry()], [1, 2, true]); // navigate() replaces the entry
  // A new window reuses the entry and gives it back normally.
  t.win.backDelay = 0;
  const off = t.nav.registerOverlay(() => {});
  t.run(20);
  assert.equal(t.entries.length, 3);
  off(); t.run(70);
  assert.deepEqual([t.at(), t.win.location.pathname], [1, "/wordle"]);
  t.done();
});

test("a back() that answers late does no harm: same page, a new window, or a new page", () => {
  const t = closedWithoutAnswer(1500);
  t.run(2500);
  assert.deepEqual([t.win.backs, t.at(), t.win.location.pathname, t.nav.onOverlayEntry()], [1, 1, "/wordle", false]);
  t.done();

  const u = closedWithoutAnswer(1500);
  u.run(1200);
  let closed = 0;
  u.nav.registerOverlay(() => { closed++; });
  u.run(1300);
  assert.deepEqual([closed, u.at(), u.nav.onOverlayEntry()], [0, 2, true]);
  u.win.backDelay = 0;
  u.back();
  assert.equal(closed, 1);
  u.done();

  const v = closedWithoutAnswer(1500);
  v.run(1200);
  v.win.history.replaceState(NEXT, "", "/profile"); // navigate() with the entry on top
  v.nav.committed("/profile");
  v.win.nextSaw = 0;
  v.run(1300);
  assert.deepEqual([v.win.location.pathname, v.win.nextSaw], ["/profile", 0]);
  v.back();
  assert.deepEqual([v.win.location.pathname, v.win.nextSaw], ["/wordle", 1]);
  v.done();
});

test("a page load that starts right after a window closed is not cancelled by our Back", () => {
  const t = setup();
  const close = t.nav.registerOverlay(() => {});
  t.run(20);
  assert.equal(t.entries.length, 2);
  close();
  t.run(10);
  t.emit("beforeunload");
  t.run(500);
  assert.equal(t.win.backs, 0);
  t.done();
});

test("a guarded page: Back stays and asks; Stay keeps the guard, Leave goes back for real, and its end leaves no extra step", () => {
  const t = setup();
  t.go("/online");
  const asked = [];
  let off = t.nav.guardPage("/online", (leave) => { asked.push(leave); });
  t.run(20);
  t.win.nextSaw = 0;
  t.back(); t.run(20);
  assert.deepEqual([asked.length, t.win.location.pathname, t.win.nextSaw, t.at()], [1, "/online", 0, 2]);
  t.back(); t.run(20); // stayed: the next Back asks again
  assert.deepEqual([asked.length, t.win.location.pathname], [2, "/online"]);
  off();
  asked[1]();
  t.run(100);
  assert.equal(t.win.location.pathname, "/");

  t.go("/online");
  off = t.nav.guardPage("/online", () => assert.fail("asked after its end"));
  t.run(20);
  off();
  t.run(100);
  t.back();
  assert.equal(t.win.location.pathname, "/");
  t.done();
});
