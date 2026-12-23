#!/usr/bin/env node
// Writes the replay fixtures of scripts/team/lib/clear-classes.test.mjs from the real commits: the seven diffs Stefan
// approved on 2026-12-22 (numbered as in his inbox that day) → <n>.json { source, files, changes }. The refs are the
// held commits of review/<slug>, or the commit that reached dev; a clone without them cannot run this, and the tests
// only read the JSON. A lockfile keeps its root entry, the entries that differ and every copy
// of those packages and of what they depend on, and no changed lines.
// Usage: node scripts/team/lib/fixtures/clears/make.mjs
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fileChanges } from "../../diff-read.mjs";
import { ownerOnlyHits } from "../../owner-rules.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../../..");
const relay = (f) => f.startsWith("multiplayer_server/");
const REPLAYS = {
  8: { from: "b91f060", to: "be5c177", what: "a daily game survives a reload" },
  24: { from: "f1de1e8^", to: "f1de1e8", what: "security scan 2026-12-12, without its relay part", part: (f) => !relay(f) },
  "24-relay": { from: "f1de1e8^", to: "f1de1e8", what: "security scan 2026-12-12, its relay part (never cleared, so no whole texts)", part: relay },
  32: { from: "cc61b30^", to: "cc61b30", what: "ad slots behind the flag" },
  33: { from: "cc01468^", to: "cc01468", what: "the consent button behind the flag" },
  36: { from: "c0c583f^", to: "c0c583f", what: "Share result on every game" },
  37: { from: "d83be58^", to: "b2041b8", what: "security scan 2026-12-18" },
  38: { from: "fe7ff3c^", to: "fe7ff3c", what: "a read-only SEO pull" },
};

function smallLock(c) {
  const [a, b] = [JSON.parse(c.before), JSON.parse(c.after)];
  const nameOf = (k) => k.split("node_modules/").pop();
  const differs = (k) => JSON.stringify(a.packages[k]) !== JSON.stringify(b.packages[k]);
  const names = new Set([...Object.keys(a.packages), ...Object.keys(b.packages)].filter((k) => k && differs(k))
    .flatMap((k) => [nameOf(k), ...["dependencies", "optionalDependencies", "peerDependencies"].flatMap((g) => Object.keys(b.packages[k]?.[g] || {}))]));
  const keep = (lock) => JSON.stringify({ lockfileVersion: lock.lockfileVersion, packages: Object.fromEntries(Object.entries(lock.packages).filter(([k]) => k === "" || names.has(nameOf(k)))) });
  return { ...c, before: keep(a), after: keep(b), added: [], removed: [] };
}

for (const [n, r] of Object.entries(REPLAYS)) {
  const plain = fileChanges(ROOT, r.from, r.to);
  const blobs = ownerOnlyHits(plain.map((c) => c.path)).flatMap((h) => h.files).filter((f) => !relay(f));
  const changes = fileChanges(ROOT, r.from, r.to, { blobs }).filter((c) => r.part?.(c.path) ?? true)
    .map((c) => (c.path === "package-lock.json" ? smallLock(c) : c));
  const text = JSON.stringify({ source: `${r.from}..${r.to}: ${r.what}`, files: changes.map((c) => c.path), changes }, null, 1) + "\n";
  writeFileSync(resolve(HERE, `${n}.json`), text);
  console.log(`${n}.json ${Math.round(text.length / 1024)} KB, ${changes.length} files`);
}
