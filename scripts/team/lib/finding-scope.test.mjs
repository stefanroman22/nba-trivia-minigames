import { test } from "node:test";
import assert from "node:assert/strict";
import { advisoryLine, findingScope } from "./finding-scope.mjs";

const [A, B] = ["GHSA-2345-6789-cfgh", "GHSA-jmpq-rvwx-2345"];
const body = (file, fp, heading = "Vulnerable dependencies") => `## 1. [HIGH] ${heading}\n### Affected files\n- \`${file}\` — a title [high, confidence 9, fp ${fp}]\n`;
const NOW = Date.parse("2026-12-23T00:00:00Z");
const created_at = "2026-12-20T10:00:00Z";
const store = {
  [A]: { id: A, state: "draft", created_at, description: body("package-lock.json", "a".repeat(16)) },
  [B]: { id: B, state: "draft", created_at, description: body("scripts/x.test.mjs", "b".repeat(16), "Leaked secrets (1)") },
};
const read = (id) => { if (!store[id]) throw new Error("unreadable"); return store[id]; };
const text = `## Security scan\n${advisoryLine(A)}\nwords\n${advisoryLine(B)}\n${advisoryLine(A)}`;

test("the files of every advisory the text names, together", async () => {
  assert.deepEqual(await findingScope(text, { read, now: NOW }), {
    ids: [A, B], files: ["package-lock.json", "scripts/x.test.mjs"], secretFiles: { ["b".repeat(16)]: "scripts/x.test.mjs" },
    text: `${store[A].description}\n${store[B].description}\n`,
  });
});

test("null on any doubt", async () => {
  assert.equal(await findingScope("", { read }), null);
  assert.equal(await findingScope(`see ${A} for details`, { read }), null, "only the advisory line names one");
  assert.equal(await findingScope(text, { env: {} }), null, "no token");
  assert.equal(await findingScope(`${text}\n${advisoryLine("GHSA-cccc-cccc-cccc")}`, { read, now: NOW }), null, "one id unreadable");
  for (const state of ["published", "closed", "triage", ""]) assert.equal(await findingScope(advisoryLine(A), { now: NOW, read: (id) => ({ ...store[id], state }) }), null, state);
  assert.equal(await findingScope(advisoryLine(A), { now: NOW, read: () => store[B] }), null, "another advisory's answer");
  assert.equal(await findingScope(advisoryLine(A), { now: NOW, read: () => ({ ...store[A], description: null }) }), null);
});

test("the default reader: null while the advisory module is missing, else called with the read-only token", async () => {
  const env = { SECURITY_ADVISORY_READ_TOKEN: "t" };
  assert.equal(await findingScope(advisoryLine(A), { env, load: () => Promise.reject(new Error("ERR_MODULE_NOT_FOUND")) }), null);
  const asked = [];
  const load = async () => ({ readAdvisory: (id, o) => { asked.push([id, o]); return store[id]; } });
  assert.deepEqual((await findingScope(advisoryLine(A), { env, load, now: NOW })).files, ["package-lock.json"]);
  assert.deepEqual(asked, [[A, { token: "t" }]]);
  assert.equal(await findingScope(advisoryLine(A), { env: {}, load }), null);
});

test("an advisory clears for 30 days and no longer, and not at all without a creation time", async () => {
  const at = (created) => findingScope(advisoryLine(A), { now: NOW, read: (id) => ({ ...store[id], created_at: created }) });
  assert.ok(await at("2026-11-23T00:00:01Z"));
  for (const bad of ["2026-11-23T00:00:00Z", "2025-01-01T00:00:00Z", "2026-12-24T00:00:00Z", "soon", "", null, undefined, 1]) assert.equal(await at(bad), null, String(bad));
});
