// Node test for src/utils/Api.tsx's token refresh (AUTH-10): which answers clear the shared tokens, and two
// tabs refreshing at once.
//   npm run test:session-refresh
//
// Api.tsx is TSX with relative imports, so it and the modules it loads are transpiled with the project's own
// TypeScript into a temp folder (import specifiers rewritten to .mjs), like check-daily-flow.mjs does for one file.
// localStorage, fetch and navigator.locks are fakes on globalThis; localStorage is shared, as between real tabs.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";

const SRC = new URL("../src/", import.meta.url);
const FILES = ["utils/Api.tsx", "utils/session.ts", "utils/ban.ts", "utils/uncounted.ts", "configurations/backend.tsx"];
const out = mkdtempSync(join(tmpdir(), "sq-api-test-"));
for (const rel of FILES) {
  const source = readFileSync(new URL(rel, SRC), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const code = outputText.replace(/from "(\.\.?\/[^"]+)"/g, (_m, spec) => `from "${spec}.mjs"`);
  const dest = join(out, rel.replace(/\.tsx?$/, ".mjs"));
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, code);
}

// ---- fakes ----
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
/** A JWT-shaped token whose payload carries `exp` (seconds), so isAccessTokenExpired can read it. */
const jwt = (name, expInSec = 3600) =>
  `h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expInSec, name })).toString("base64url")}.s`;
let answer; // (body) => Response | Promise<Response> | throws
let calls;
globalThis.fetch = async (_url, init) => {
  calls.push(JSON.parse(init.body));
  return answer(JSON.parse(init.body));
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
// Web Locks: one holder per name at a time, the rest queue (enough of the API for refreshSession).
const queues = new Map();
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    locks: {
      request(name, fn) {
        const prev = queues.get(name) ?? Promise.resolve();
        const run = prev.then(() => fn());
        queues.set(name, run.catch(() => {}));
        return run;
      },
    },
  },
});

const Api = await import(join(out, "utils/Api.mjs"));
after(() => rmSync(out, { recursive: true, force: true }));
const { refreshSession, SessionNetworkError, getAccessToken, getRefreshToken, setTokens } = Api;

beforeEach(() => {
  store.clear();
  calls = [];
  setTokens(jwt("old-access", -60), "R1");
});

test("a 401 refusal clears the tokens", async () => {
  answer = () => json(401, { code: "token_not_valid" });
  await assert.rejects(refreshSession(), (e) => !(e instanceof SessionNetworkError));
  assert.equal(getRefreshToken(), null);
  assert.equal(getAccessToken(), null);
});

test("a 429 throttle leaves the tokens (S-02)", async () => {
  answer = () => json(429, { detail: "Request was throttled." });
  await assert.rejects(refreshSession(), SessionNetworkError);
  assert.equal(getRefreshToken(), "R1");
});

test("a 5xx leaves the tokens (S-02)", async () => {
  for (const status of [500, 502, 503]) {
    answer = () => json(status, {});
    await assert.rejects(refreshSession(), SessionNetworkError);
    assert.equal(getRefreshToken(), "R1");
  }
});

test("a network failure leaves the tokens", async () => {
  answer = () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(refreshSession(), SessionNetworkError);
  assert.equal(getRefreshToken(), "R1");
});

test("a 200 stores the rotated pair", async () => {
  const access = jwt("new-access");
  answer = () => json(200, { access, refresh: "R2" });
  assert.deepEqual(await refreshSession(), { access });
  assert.equal(getRefreshToken(), "R2");
});

test("concurrent callers in one tab share one refresh", async () => {
  const access = jwt("new-access");
  answer = () => json(200, { access, refresh: "R2" });
  const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
  assert.equal(a.access, access);
  assert.equal(b.access, access);
  assert.equal(calls.length, 1);
});

test("another tab rotated the token while this one waited for the lock: adopt it, no second refresh (S-03)", async () => {
  const otherAccess = jwt("other-tab-access");
  // The other tab holds the lock and finishes its refresh (writes R2) before releasing it.
  let release;
  const held = navigator.locks.request("sq:token-refresh", () => new Promise((r) => { release = r; }));
  await new Promise((r) => setTimeout(r, 0)); // the other tab now holds the lock
  answer = () => json(401, { code: "token_not_valid" }); // R1 is blacklisted now
  const mine = refreshSession();
  setTokens(otherAccess, "R2");
  release();
  await held;
  assert.deepEqual(await mine, { access: otherAccess });
  assert.equal(calls.length, 0);
  assert.equal(getRefreshToken(), "R2");
});

test("refused because another tab (without the lock) rotated it meanwhile: keep its tokens (S-03)", async () => {
  const otherAccess = jwt("other-tab-access");
  answer = () => {
    setTokens(otherAccess, "R2"); // the other tab's answer landed while ours was in flight
    return json(401, { code: "token_not_valid" });
  };
  assert.deepEqual(await refreshSession(), { access: otherAccess });
  assert.equal(getRefreshToken(), "R2");
});

test("a ban (403 account_banned) still clears the tokens", async () => {
  answer = () => json(403, { code: "account_banned", error: "banned" });
  await assert.rejects(refreshSession());
  assert.equal(getRefreshToken(), null);
});
