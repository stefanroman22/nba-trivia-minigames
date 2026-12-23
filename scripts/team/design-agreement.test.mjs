// node --test scripts/team/design-agreement.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./design-agreement.mjs", import.meta.url));
const print = (...a) => execFileSync(process.execPath, [SCRIPT, ...a], { encoding: "utf8" }).trim().split("\n");

test("the rate is computed from the answered rows, and each miss is named", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "agreement-"));
  try {
    const row = (ticket, verdict, answer) => ({ ticket, agent: { verdict }, his: { answer } });
    const run = (rows) => { writeFileSync(path.join(dir, "v.json"), JSON.stringify({ rows })); return print(path.join(dir, "v.json")); };
    assert.deepEqual(run([row("t-1", "pass", "yes"), row("t-2", "fail", "yes"), row("t-3", "fail", "no"), row("t-4", "pass", null)]),
      ["agreement: 2 of 3 (67%)", "always approve would score: 2 of 3 (67%)", "miss: t-2: agent fail, owner yes"]);
    assert.deepEqual(run([]), ["agreement: 0 of 0 (0%)", "always approve would score: 0 of 0 (0%)"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the committed record holds verdicts and answers only, no computed value that can go stale", () => {
  const record = JSON.parse(readFileSync(new URL("../../docs/team/design-verdicts.json", import.meta.url), "utf8"));
  assert.equal("baseline" in record, false);
  for (const r of record.rows) {
    assert.equal("agrees" in r, false, r.ticket);
    assert.ok(["pass", "fail"].includes(r.agent.verdict) && ["yes", "no"].includes(r.his.answer), r.ticket);
  }
  assert.match(print()[0], new RegExp(`^agreement: \\d+ of ${record.rows.length} `));
});
