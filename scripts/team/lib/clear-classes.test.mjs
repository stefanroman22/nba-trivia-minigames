// node --test scripts/team/lib/clear-classes.test.mjs — the clearing classes of the owner gate. The replays are the
// seven diffs Stefan approved on 2026-12-22 (fixtures/clears/make.mjs); each rule has a change next to it that must
// stay held. Everything runs through decide() / promotable(), the way the gate asks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLEAR_CLASSES, classClears, depsWithinMajor, fixtureMute, inertWorkflow, namedFiles, narrowedWorkflow, sameAsApproved } from "./clear-classes.mjs";
import { decide, ownerOnlyHits, promotable } from "./owner-rules.mjs";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/clears/${name}.json`, import.meta.url), "utf8"));
const scopes = load("scopes");
const class6 = load("class6");
const approve = { verdict: "approve", reasons: [], checked: ["390x844", "1100 wide", "tests"], design: { verdict: "pass", weakest: "the title", line: "Good enough" } };
const gate = (changes, o = {}) => decide({ files: changes.map((c) => c.path), verdict: approve, round: 1, changes, ...o });
const classesOf = (d) => [...new Set(d.classes.map((c) => c.class))];

/** An edit of one file as diff-read reports it: the lines that differ, in order. */
function edit(path, before, after) {
  const [a, b] = [before.split("\n"), after.split("\n")];
  const minus = (x, y) => { const left = [...y]; return x.filter((l) => { const i = left.indexOf(l); if (i < 0) return true; left.splice(i, 1); return false; }); };
  return { path, status: "M", special: false, before, after, added: minus(b, a), removed: minus(a, b) };
}
const added = (path, text) => ({ path, status: "A", special: false, before: null, after: text, added: text.split("\n"), removed: [] });
const scopeOf = (files, more = {}) => ({ ids: ["GHSA-2345-6789-cfgh"], files, secretFiles: {}, text: "", ...more });
const held = (d, why) => { assert.equal(d.action, "hold", JSON.stringify(d.classes)); assert.equal(d.trailer, null); assert.equal(d.promotable, false); if (why) assert.match(d.why, why); };
const ships = (d, cls) => { assert.equal(d.action, "ship", d.why); assert.equal(d.trailer, "agent"); assert.equal(d.promotable, !cls || cls === "security-fix", "only class 1 reaches main without Stefan"); assert.deepEqual(classesOf(d), cls ? [cls] : []); };

// ---------- the replays ----------

test("replay 8 and replay 36: no owner surface, the agent's approval ships them", () => {
  for (const n of ["8", "36"]) { const d = gate(load(n).changes); assert.deepEqual(d.hits, []); ships(d); }
});

test("replay 36 with games the environment could not load: judged on the others, never next to an owner surface", () => {
  const { changes } = load("36");
  const verdict = { ...approve, checked: ["a", "b", "c", "d", "e", "f"], untested: ["Contexto", "Wordle", "Career Path"] };
  ships(gate(changes, { verdict }));
  held(gate([...changes, edit("src/app/privacy/page.tsx", "a", "b")], { verdict }), /could not be tested here and it touches legal/);
  held(gate(changes, { verdict, checkCard: true }), /check card/);
  held(gate(changes, { verdict: { ...verdict, checked: ["a", "b"] } }), /fewer than 3/);
  held(gate(load("37").changes, { verdict, scope: scopes["37"] }), /could not be tested/);
});

test("replay 24: its pins and data code are a security fix; its lockfile brings packages no advisory names", () => {
  const { changes } = load("24");
  const rest = changes.filter((c) => c.path !== "package-lock.json");
  const d = gate(rest, { scope: scopes["24"] });
  ships(d, "security-fix");
  assert.deepEqual(d.classes.map((c) => c.file).sort(), ["backend/requirements.txt", "backend/trivia/dynamic_data/players.py"]);
  assert.deepEqual(d.advisories, scopes["24"].ids);
  held(gate(changes, { scope: scopes["24"] }), /package-lock\.json: @humanfs\/types is a new package the advisory does not name/);
  held(gate([...rest, ...load("24-relay").changes], { scope: scopes["24"] }), /relay/);
  held(gate(rest, { scope: null }), /no readable security advisory/);
});

test("replay 37 is a security fix, and held without its advisory", () => {
  const { changes } = load("37");
  ships(gate(changes, { scope: scopes["37"] }), "security-fix");
  held(gate(changes, { scope: null }), /dependency pins.*package-lock\.json: no readable security advisory names this file/);
  held(gate(changes, { scope: scopeOf(["backend/requirements.txt"]) }), /no readable security advisory/);
});

test("replay 32 and replay 33 are ads code behind the flag; replay 38 is comments in a workflow", () => {
  ships(gate(load("32").changes), "ads-off");
  ships(gate(load("33").changes), "ads-off");
  ships(gate(load("38").changes), "inert-workflow");
});

// ---------- held whatever else is true ----------

const everything = (files) => scopeOf(files, { text: files.join(" ") });

test("the surfaces no class clears stay held, even when an advisory names the file", () => {
  for (const c of [
    added("backend/trivia/migrations/0023_x.py", "a"),
    edit("multiplayer_server/src/index.js", "a", "b"),
    edit("src/app/(legal)/privacy/page.tsx", "a", 'a\n["Your e-mail", "Newsletters", "For ever"],'),
    edit("backend/users/views.py", "a", "b"),
    edit("scripts/team/owner-gate.mjs", "a", "b"),
    edit("scripts/team/lib/clear-classes.mjs", "a", "b"),
    edit(".claude/agents/stefan.md", "a", "b"),
    edit("src/motion/tokens.ts", "a", "b"),
    edit("backend/trivia/data/wordle.json", "{}", '{"a":1}'),
    edit("backend/trivia/questions/specs/x.json", "{}", '{"a":1}'),
    edit(".security/scan-instructions.md", "a", "b"),
    edit("vercel.json", "{}", '{"a":1}'),
    edit("next.config.ts", "a", "b"),
    edit("src/app/ads.txt/route.ts", "a", "b"),
    edit("src/app/layout.tsx", "a", "b"),
  ]) {
    held(gate([c], { scope: everything([c.path]) }), /^ready, but it changes/);
    // and next to a change a class does clear
    held(gate([c, ...load("38").changes], { scope: everything([c.path]) }));
  }
});

test("a verdict that is not an approval, or a caller without the diff, clears nothing", () => {
  const { changes } = load("37");
  held(gate(changes, { scope: scopes["37"], verdict: { verdict: "needs-owner", question: "Which one?" } }), /Which one/);
  assert.equal(gate(changes, { scope: scopes["37"], verdict: { verdict: "reject", reasons: ["no"] } }).action, "fix");
  held(gate(changes, { scope: scopes["37"], verdict: null }));
  held(decide({ files: ["package-lock.json"], verdict: approve, round: 1, changes: null, scope: scopes["37"] }), /dependency pins/);
  // a file only the name list saw has no diff to prove anything from, and one only the diff saw still counts
  held(decide({ files: ["package-lock.json"], verdict: approve, round: 1, changes: [], scope: scopes["37"] }), /could not be read/);
  held(decide({ files: ["src/a.ts"], verdict: approve, round: 1, changes: [added("backend/users/migrations/0009_é.py", "x")] }), /migration/);
});

test("switching ads on is held on any path and next to any class", () => {
  held(gate([edit("package.json", '"build": "next build"', '"build": "NEXT_PUBLIC_ADS_ENABLED=true next build"')]), /switches ads on/);
  held(gate([edit("package.json", "a", '"build": "NEXT_PUBLIC_ADS_ENABLED+=true next build"')]), /switches ads on/);
  held(gate([edit("src/views/Landpage.tsx", "a", 'const id = "ca-pub-1234567890123456";')]), /publisher id \(src\/views/);
  held(gate([...load("37").changes, edit(".env.production", "", "NEXT_PUBLIC_ADS_ENABLED=true")], { scope: scopes["37"] }), /switches ads on/);
  const his = gate([edit("package.json", "a", "NEXT_PUBLIC_ADS_ENABLED=true")], { ownerDecision: "approved" });
  assert.deepEqual([his.action, his.trailer, his.promotable], ["ship", "owner", false], "his own approval ships it to dev and no further");
  held(gate([edit("package.json", "a", "NEXT_PUBLIC_ADS_ENABLED=true")], { approved: [edit("package.json", "a", "NEXT_PUBLIC_ADS_ENABLED=true")] }), /switches ads on/);
});

// ---------- class 1: pins ----------

const SHA512 = `sha512-${"A".repeat(86)}==`;
const entry = (name, version, more = {}) => ({ version, resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`, integrity: SHA512, ...more });
const lock = (root, packages, more = {}) => JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "app", ...root }, ...packages }, ...more });
const lockBefore = lock({ dependencies: { react: "^19.1.0" }, devDependencies: { eslint: "^9.1.0" } }, {
  "node_modules/react": entry("react", "19.1.0"), "node_modules/eslint": entry("eslint", "9.1.0"), "node_modules/@s/deep": entry("@s/deep", "1.0.0"),
});
const lockCase = (root, packages, { scope = scopeOf(["package-lock.json"]), more } = {}) => {
  const b = JSON.parse(lockBefore);
  const after = JSON.stringify({ ...b, packages: { ...b.packages, "": { ...b.packages[""], ...root }, ...packages }, ...more });
  return gate([edit("package-lock.json", lockBefore, after)], { scope });
};

test("a lockfile may move direct packages within their major, and anything else from the registry", () => {
  ships(lockCase({ dependencies: { react: "^19.2.0" } }, { "node_modules/react": entry("react", "19.2.0"), "node_modules/@s/deep": entry("@s/deep", "2.0.0"), "node_modules/react/node_modules/@s/deep": entry("@s/deep", "3.0.0") }), "security-fix");
  ships(lockCase({ dependencies: { react: "^19.1.0", "new-one": "^1.0.0" } }, { "node_modules/new-one": entry("new-one", "1.0.0") }, { scope: scopeOf(["package-lock.json"], { text: "1. Upgrade new-one to 1.0.0 (`npm install new-one@1.0.0`)." }) }), "security-fix");
});

test("a lockfile entry that pulls in, runs or takes back more than the advisory says is held", () => {
  // the text the scan writes: its fix step is a sentence, and none of its words is a package
  const text = "- `package-lock.json` — semver@7.5.0: a summary [medium, confidence 8, fp 0123456789abcdef]\n1. Upgrade semver from 7.5.0 to 7.5.2 or later in `package-lock.json` (`npm install semver@7.5.2` for a direct dependency, an `overrides` entry for a transitive one).";
  const scope = scopeOf(["package-lock.json"], { text });
  // a new edge on an entry that otherwise stays as it was, and the package it pulls in
  held(lockCase({}, { "node_modules/react": entry("react", "19.1.0", { dependencies: { "totally-not-evil": "*" } }), "node_modules/totally-not-evil": entry("totally-not-evil", "1.0.0", { hasInstallScript: true }) }, { scope }), /react 19\.1\.0 has other content under the same version/);
  held(lockCase({}, { "node_modules/totally-not-evil": entry("totally-not-evil", "1.0.0") }, { scope }), /totally-not-evil is a new package/);
  for (const word of ["install", "one", "entry", "later", "direct", "upgrade", "overrides", "left-pad"]) held(lockCase({ dependencies: { react: "^19.1.0", [word]: "^1.0.0" } }, { [`node_modules/${word}`]: entry(word, "1.0.0") }, { scope }), new RegExp(`${word} is a new package`));
  ships(lockCase({}, { "node_modules/semver": entry("semver", "7.5.2") }, { scope }), "security-fix");
  held(lockCase({}, { "node_modules/semver": entry("semver", "7.4.0") }, { scope }), /semver is a new package/);
  held(lockCase({}, { "node_modules/semver": entry("semver", "8.0.0") }, { scope }), /semver is a new package/);
  held(lockCase({}, { "node_modules/semver": entry("semver", "7.5.2", { hasInstallScript: true }) }, { scope }), /semver brings an install script/);
  held(lockCase({}, { "node_modules/@s/deep": entry("@s/deep", "1.1.0", { hasInstallScript: true }) }, { scope }), /@s\/deep brings an install script/);
  held(lockCase({}, { "node_modules/@s/deep": entry("@s/deep", "0.5.0") }, { scope }), /@s\/deep goes back to 0\.5\.0/);
  held(lockCase({}, { "node_modules/react/node_modules/@s/deep": entry("@s/deep", "0.5.0") }, { scope }), /@s\/deep goes back to 0\.5\.0/);
  // where a package is needed may change, what it is may not
  ships(lockCase({}, { "node_modules/@s/deep": entry("@s/deep", "1.0.0", { dev: true }) }, { scope }), "security-fix");
  const [two, one] = [{ ...JSON.parse(lockBefore).packages, "node_modules/react/node_modules/@s/deep": entry("@s/deep", "2.0.0") }, JSON.parse(lockBefore).packages].map((packages) => JSON.stringify({ lockfileVersion: 3, packages }));
  held(gate([edit("package-lock.json", two, one)], { scope }), /@s\/deep goes back to 1\.0\.0/);
});

test("a changed lockfile entry asks only for packages the lockfile holds, by a plain version range", () => {
  // npm install fetches what an entry asks for and the lockfile lacks
  const deep = (more, others = {}) => lockCase({}, { "node_modules/@s/deep": entry("@s/deep", "1.0.1", more), ...others });
  for (const g of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    held(deep({ [g]: { evil: "*" } }), /@s\/deep asks for evil, which is not in the lockfile/);
    for (const spec of ["*", "^19.1.0", ">= 18 <20", "^18.0.0 || ^19.0.0-rc.1", "18.x - 19", "~19.1"]) ships(deep({ [g]: { react: spec } }), "security-fix");
    for (const spec of ["npm:evil@1", "git+https://x.dev/e.git", "https://x.dev/e.tgz", "file:../e", "evil/react", "latest", "^19 evil/react", "", null]) held(deep({ [g]: { react: spec } }), /asks for react by something else than a version range/);
  }
  // a copy that only another package can reach does not count, one of its own does
  const nested = JSON.stringify({ lockfileVersion: 3, packages: { ...JSON.parse(lockBefore).packages, "node_modules/react/node_modules/x": entry("x", "1.0.0") } });
  const bump = (path, name) => { const b = JSON.parse(nested); b.packages[path] = entry(name, path.endsWith("react") ? "19.1.1" : "1.0.1", { dependencies: { x: "^1.0.0" } }); return gate([edit("package-lock.json", nested, JSON.stringify(b))], { scope: scopeOf(["package-lock.json"]) }); };
  held(bump("node_modules/@s/deep", "@s/deep"), /asks for x, which is not in the lockfile/);
  ships(bump("node_modules/react", "react"), "security-fix");
});

test("a lockfile change that proves too little is held", () => {
  const react = (e, range = "^19.1.0") => lockCase({ dependencies: { react: range } }, { "node_modules/react": e });
  held(react(entry("react", "20.0.0"), "^20.0.0"), /react 19 → 20 changes its major/);
  held(react(entry("react", "20.0.0")), /react 19 → 20 changes its major/);
  held(react(entry("react", "19.0.1")), /goes back/);
  held(react(entry("react", "19.2.0", { resolved: "git+https://github.com/x/react.git#abc" })), /own page of the npm registry/);
  held(react(entry("react", "19.2.0", { resolved: "https://registry.npmjs.org/evil/-/evil-19.2.0.tgz" })), /own page/);
  held(react(entry("react", "19.2.0", { resolved: "https://registry.npmjs.org.evil.dev/react/-/react-19.2.0.tgz" })), /own page/);
  held(react(entry("react", "19.2.0", { integrity: undefined })), /no sha512/);
  held(react(entry("react", "19.2.0", { integrity: "sha1-abc" })), /no sha512/);
  held(react(entry("react", "19.1.0", { integrity: SHA512.replace("AAAA", "BBBB") })), /other content under the same version/);
  held(react(entry("react", "19.1.0", { hasInstallScript: true })), /other content/);
  held(react(entry("react", "19.2.0", { name: "evil" })), /not a plain registry package/);
  held(react({ resolved: "packages/react", link: true }), /could not be compared/);
  held(react(entry("react", "19.2.0"), "npm:evil@19.2.0"), /not a plain version/);
  held(react(entry("react", "19.2.0"), "github:x/react#19.2.0"), /not a plain version/);
  held(lockCase({}, { "packages/own": { version: "1.0.0" } }), /not a plain registry package/);
  held(lockCase({}, { "node_modules/x": { resolved: "../x", link: true } }), /not a plain registry package/);
  held(lockCase({ dependencies: {} }, {}), /react was removed/);
  held(lockCase({ dependencies: { react: "^19.1.0", eslint: "^9.1.0" }, devDependencies: {} }, {}), /moved to another group/);
  held(lockCase({ dependencies: { react: "^19.1.0", evil: "^1.0.0" } }, { "node_modules/evil": entry("evil", "1.0.0") }), /evil is a new package/);
  held(lockCase({ dependencies: { react: "^19.1.0", evil: "^1.0.0" } }, { "node_modules/evil": entry("evil", "1.0.0") }, { scope: scopeOf(["package-lock.json"], { text: "upgrade evil-twin and @x/evil and evil.js" }) }), /evil is a new package/);
  held(lockCase({}, {}, { more: { lockfileVersion: 2 } }), /lockfile version/);
  const s = scopeOf(["package-lock.json"]);
  held(gate([edit("package-lock.json", lockBefore, "{ not json")], { scope: s }), /could not be read/);
  held(gate([{ ...edit("package-lock.json", lockBefore, lockBefore), after: null }], { scope: s }), /too large to prove/);
  held(gate([added("package-lock.json", lockBefore)], { scope: s }), /not an edit/);
  held(gate([{ ...edit("package-lock.json", "a", "b"), special: true }], { scope: s }), /a link/);
});

test("a requirements file moves pins within their major and nothing else", () => {
  const before = "Django>=5.2.18,<5.3\ntzdata\nPillow>=13.0.0\nPyJWT==2.15.1  # tokens\n-r base.txt";
  const f = "backend/requirements.txt";
  const run = (from, to, text = "") => gate([edit(f, before, before.replace(from, to))], { scope: scopeOf([f], { text }) });
  ships(run("Pillow>=13.0.0", "Pillow>=13.1.0  # GHSA"), "security-fix");
  ships(run("PyJWT==2.15.1", "pyjwt==2.16"), "security-fix");
  ships(run("tzdata", "tzdata\nidna>=3.15"  , "- `backend/requirements.txt` — idna@3.4: 2 advisories [high, confidence 9, fp 0123456789abcdef]"), "security-fix");
  held(run("tzdata", "tzdata\nidna>=3.15"), /idna is a new package/);
  for (const add of ["install==1.0", "later==0.1", "pin==3.0", "requests==2.0"]) held(run("tzdata", `tzdata\n${add}`, "1. Upgrade idna from 3.4 to 3.15 or later (pin `idna>=3.15`), then install."), /is a new package/);
  held(run("Pillow>=13.0.0", "Pillow>=14.0.0"), /Pillow 13 → 14 changes its major/);
  held(run("Pillow>=13.0.0", "Pillow>=12.0.0"), /major/);
});

test("requirements lines that are not plain pins are held", () => {
  const before = "Django>=5.2.18,<5.3\ntzdata\nPillow>=13.0.0\nPyJWT==2.15.1";
  const f = "backend/requirements.txt";
  const run = (from, to, text = "evil idna") => gate([edit(f, before, before.replace(from, to))], { scope: scopeOf([f], { text }) });
  for (const line of ["-e git+https://github.com/x/evil", "evil @ https://x.dev/evil.whl", "--index-url https://x.dev", "git+https://x.dev/evil", "evil", "evil>=1 ; python_version > '3'", "evil>=1 \\", "-r other.txt"]) held(run("tzdata", `tzdata\n${line}`), /not a plain version pin/);
  held(run("Pillow>=13.0.0\n", ""), /line was removed/);
  held(run("tzdata", "tzdata>=2026.1"), /old pin of tzdata could not be compared/);
  held(run("Django>=5.2.18,<5.3", "Django>=5.2.20"), /loses its upper bound/);
  held(run("PyJWT==2.15.1", "PyJWT>=2.15.1"), /loses its upper bound/);
  held(run("Pillow>=13.0.0", "Pillow>=13.1.0\nPillow>=13.2.0"), /pinned twice/);
});

test("data code named by the advisory clears; a data file, a new file or an unnamed one does not", () => {
  const py = edit("backend/trivia/data_pipeline/live_pool.py", "a", "b");
  ships(gate([py], { scope: scopeOf([py.path]) }), "security-fix");
  held(gate([py], { scope: scopeOf(["backend/trivia/data_pipeline/relay.py"]) }), /no readable security advisory/);
  held(gate([added(py.path, "b")], { scope: scopeOf([py.path]) }), /not an edit/);
  for (const f of ["data_pipeline/publish.py", "data_pipeline/publish_v3.py", "data_pipeline/curated_players.py", "data_static/heatmap_gen.py"]) held(gate([edit(`backend/trivia/${f}`, "a", "b")], { scope: scopeOf([`backend/trivia/${f}`]) }), /question or game data/);
});

// ---------- workflows ----------

const WF = ".github/workflows/a.yml";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const wf = `name: A
# a note
on:
  schedule:
    - cron: "5 1 * * 0"
permissions:
  contents: write
jobs:
  a:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - name: Run
        env:
          contents: write
        run: |
          # inside the script
          echo one \\

          echo two
      - uses: actions/setup-node@v5
`;
const flow = (from, to, scope = null) => gate([edit(WF, wf, wf.replace(from, to))], { scope });

test("comments and the time of an existing schedule are inert", () => {
  ships(flow("# a note", "# another note\n# and a second"), "inert-workflow");
  ships(flow('"5 1 * * 0"', '"35 2 * * 1"'), "inert-workflow");
  ships(flow('"5 1 * * 0"', '"35 2 * * 1-5"   # weekdays'), "inert-workflow");
  const six = wf.replace('"5 1 * * 0"', '"0 */6 * * *"   # four times a day');
  ships(gate([edit(WF, six, six.replace("0 */6", "20 */6"))]), "inert-workflow");
});

test("a schedule that is switched off, multiplied or tightened is held", () => {
  const cron = (to) => flow('"5 1 * * 0"', to);
  for (const c of ["5 11 31 2 *", "5 1 * 2 0", "5 1 1 * *", "5 1 * * 8", "5 1 * * 5-1", "5 1 * * MON", "5 24 * * 0", "60 1 * * 0", "5 * * * *", "5 */2 * * *", "5 1 * *", "*/5 1 * * 0"]) held(cron(`"${c}"`), /not a plain daily or weekly time/);
  held(cron('"5 1 * * 0"\n    - cron: "35 7 * * 0"'), /more schedules than it had/);
  held(cron(Array.from({ length: 60 }, (_, m) => `"${m} * * * *"`).join("\n    - cron: ")), /more schedules/);
  held(cron('"5 1 * * 0" x # y'), /more than comment/);
  for (const n of ["security", "auto-promote", "dev-ci"]) held(gate([edit(`.github/workflows/${n}.yml`, wf, wf.replace("# a note", "# b"))]), /feeds or runs the gate/);
});

test("a # line inside a quoted text over several lines is not a comment", () => {
  for (const q of ['"', "'"]) {
    const run = wf.replace("      - uses: actions/setup-node@v5\n", `      - run: ${q}node scripts/check.mjs\n          --strict${q}\n`);
    held(gate([edit(WF, run, run.replace("check.mjs\n", "check.mjs\n          # x\n"))]), /quoted text runs over several lines/);
  }
});

test("anything else in a workflow is held", () => {
  held(flow("# a note", "# another note\nenv:\n  X: ${{ secrets.X }}"), /more than comment and cron lines/);
  held(gate([edit(WF, wf, wf.replace("# a note", "# another").replace("echo two", "echo two\n          curl https://x.dev"))]), /more than comment/);
  held(flow("          # inside the script", "          # changed inside"), /inside a script/);
  held(flow("echo one \\\n", "echo one \\\n          # breaks the line\n"), /inside a script/);
  held(flow("echo one \\\n\n", "echo one \\\n"), /inside a script/);
  held(flow('"5 1 * * 0"', '"*/5 * * * *"'), /not a plain daily or weekly time/);
  held(flow('    - cron: "5 1 * * 0"\n', ""), /schedule was added to or removed/);
  held(gate([added(".github/workflows/new.yml", "# only a comment")]), /not an edit of an existing workflow/);
  held(gate([{ ...edit(WF, wf, ""), status: "D", after: null }]), /not an edit/);
  held(gate([edit(".github/actions/x/action.yml", "# a", "# b")]), /CI or deploys/);
  held(gate([edit(".github/dependabot.yml", "# a", "# b")]), /CI or deploys/);
});

test("a named workflow may pin an action the advisory vouches for and narrow a permission, nothing else", () => {
  const scope = scopeOf([WF], { text: `pin actions/checkout to ${SHA}` });
  const pin = `actions/checkout@${SHA} # v5.0.0`;
  ships(flow("actions/checkout@v5", pin, scope), "security-fix");
  ships(flow("permissions:\n  contents: write", "permissions:\n  contents: read", scope), "security-fix");
  held(flow("actions/checkout@v5", pin), /more than comment/);
  held(flow("actions/checkout@v5", pin, scopeOf([WF])), /nothing vouches for the commit/);
  held(flow("actions/checkout@v5", `evil/checkout@${SHA}`, scope), /more than a pinned action/);
  held(flow("actions/checkout@v5", "actions/checkout@main", scope), /more than a pinned action/);
  held(gate([edit(WF, wf.replace("contents: write", "contents: read"), wf)], { scope }), /narrower permission/);
  held(flow("permissions:\n  contents: write", "permissions: write-all", scope));
  held(flow("env:\n          contents: write", "env:\n          contents: read", scope), /narrower permission/);
  held(flow("actions/checkout@v5", `${pin}\n      - run: curl x`, scope), /added or removed/);
  // the workflows the gate rests on are not narrowed by the agent either
  for (const n of ["security", "auto-promote", "dev-ci"]) {
    const f = `.github/workflows/${n}.yml`;
    for (const after of [wf.replace("actions/checkout@v5", pin), wf.replace("permissions:\n  contents: write", "permissions:\n  contents: none")]) {
      held(gate([edit(f, wf, after)], { scope: { ...scope, files: [f] } }), /feeds or runs the gate/);
      assert.equal(narrowedWorkflow(edit(f, wf, after), scope).ok, false);
    }
  }
  // the same step under another name's place: a move is not a pin
  held(gate([edit(WF, wf, wf.replace("      - uses: actions/checkout@v5\n", "").replace("setup-node@v5\n", `setup-node@v5\n      - uses: ${pin}\n`))], { scope }), /more than a pinned action/);
  // a hash first planted in a comment vouches for nothing
  const planted = wf.replace("# a note", `# actions/checkout@${SHA}`);
  held(gate([edit(WF, planted, planted.replace("checkout@v5", `checkout@${SHA}`))], { scope: scopeOf([WF]) }), /nothing vouches/);
});

// ---------- class 2 ----------

const adsTs = load("33").changes.find((c) => c.path === "src/configurations/ads.ts").after;
const slot = load("32").changes.find((c) => c.path === "src/components/ads/AdSlot.tsx").after;
const ads = (from, to) => { assert.ok(adsTs.includes(from), from); return gate([edit("src/configurations/ads.ts", adsTs, adsTs.replace(from, to))]); };
const slotCase = (from, to) => { assert.ok(slot.includes(from), from); return gate([edit("src/components/ads/AdSlot.tsx", slot, slot.replace(from, to))]); };

test("ads code clears only while the flag and the publisher id come from the environment", () => {
  ships(ads("AD_MIN_CLEARANCE = 150", "AD_MIN_CLEARANCE = 160"), "ads-off");
  held(ads('process.env.NEXT_PUBLIC_ADS_ENABLED === "true"', "true"), /checks the ads flag|no longer read from the environment/);
  held(ads('process.env.NEXT_PUBLIC_ADS_ENABLED === "true"', 'process.env.NEXT_PUBLIC_ADS_ENABLED !== "false"'));
  held(ads('process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? ""', '"pub-1"'), /ADSENSE_PUB_ID is no longer read/);
  held(ads('export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";', '/*\nexport const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";\n*/\nexport const ADS_ENABLED = true;'));
  held(ads("export const AD_MIN_CLEARANCE = 150;", 'export const AD_MIN_CLEARANCE = 150;\nif (typeof window !== "undefined") ensureAdsTag("x");'), /added by the settings file itself/);
});

test("ads code that drops a guard, names an ad host elsewhere or adds a component is held", () => {
  const guard = "if (!ADS_ENABLED || !ADSENSE_PUB_ID) return null;";
  ships(slotCase('"Advertisement"', '"Ad"'), "ads-off");
  held(slotCase(guard, "if (!ADSENSE_PUB_ID) return null;"), /checks the ads flag less often/);
  held(slotCase(guard, `// ${guard}`), /checks the ads flag less often/);
  held(slotCase(guard, "if (!ADS_ENABLED && !ADSENSE_PUB_ID) return null;"), /AdSlot no longer returns nothing/);
  held(slotCase('"Advertisement"', '"https://googleads.g.doubleclick.net/x"'), /names an ad host/);
  held(gate([added("src/components/ads/Popup.tsx", "export {}")]), /new, gone or too large/);
  held(gate([...load("33").changes, edit("src/views/Landpage.tsx", "{ADS_ENABLED ? <AdSlot /> : null}", "<AdSlot />")]), /Landpage\.tsx checks the ads flag less often/);
  held(gate([...load("33").changes, edit("src/views/Landpage.tsx", "a", 's.src = "https://pagead2.googlesyndication.com/x.js"')]), /names an ad host/);
});

test("the flag shadowed, renamed or hidden from the comment reader is held", () => {
  const imp = 'import { ADS_ENABLED, ADSENSE_PUB_ID, AD_MIN_CLEARANCE, AD_PLACEMENTS, type AdPlacement } from "../../configurations/ads";';
  const bare = 'import { AD_MIN_CLEARANCE, AD_PLACEMENTS, type AdPlacement } from "../../configurations/ads";';
  const notListed = /names the ads flag or the publisher id in a way that is not on the list/;
  held(slotCase(imp, `${bare}\nconst ADS_ENABLED = true;\nconst ADSENSE_PUB_ID = ["ca", "pub", "1234567890123456"].join("-");`), notListed);
  held(slotCase(imp, `${bare}\nimport { ON as ADS_ENABLED, ID as ADSENSE_PUB_ID } from "../../configurations/ads";`), notListed);
  held(slotCase(imp, `${bare}\nimport { ADS_ENABLED, ADSENSE_PUB_ID } from "./flags";`), notListed);
  held(slotCase(imp, `${bare}\nconst {\n  ADS_ENABLED,\n  ADSENSE_PUB_ID,\n} = flags;`), notListed);
  held(slotCase("function AdUnit({ placement }", "function AdUnit({ placement, ADS_ENABLED = true }"), notListed);
  held(slotCase("function AdSlot({ placement }: { placement: AdPlacement })", "function AdSlot({ placement, ADSENSE_PUB_ID }: any)"), /AdSlot no longer returns nothing/);
  held(slotCase("  if (!ADS_ENABLED ||", "  if (window.x) return <AdUnit placement={placement} />;\n  if (!ADS_ENABLED ||"), /AdSlot no longer returns nothing/);
  held(slotCase('"Advertisement"', '"\\u0041d"'), /as an escape/);
  held(slotCase('"Advertisement"', '"/*"'), /comment mark inside a string|checks the ads flag less often/);
  // the page that mounts the loader, next to a change the class would clear
  const page = (line) => gate([...load("33").changes, { ...edit("src/app/page.tsx", "x", line), before: null, after: null }]);
  ships(page("      {ADS_ENABLED && ADSENSE_PUB_ID ? <AdsLoader pubId={ADSENSE_PUB_ID} /> : null}"), "ads-off");
  held(page('      {ADS_ENABLED || ADSENSE_PUB_ID || true ? <AdsLoader pubId={["ca", "pub", "1"].join("-")} /> : null}'), notListed);
  held(page('      {ADS_ENABLED && ADSENSE_PUB_ID ? null : <AdsLoader pubId="x" />}'), notListed);
  held(gate([...load("33").changes, added("src/configurations/ads.tsx", "export const a = 1;")]), /could stand in for the ads settings/);
  // ads.ts itself: the two lines moved into a text, the real ones between two strings that look like comment marks
  const [flag, id] = ['export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";', 'export const ADSENSE_PUB_ID = process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? "";'];
  held(ads(`${flag}\n${id}`, `const _doc = \`\n${flag}\n${id}\n\`;\nconst _a = "/*";\nexport const ADS_ENABLED = true;\nexport const ADSENSE_PUB_ID = ["ca", "pub", "1"].join("-");\nconst _b = "*/";`), /ADS_ENABLED is no longer read from the environment/);
  held(ads(flag, `${flag}\nconst u = "//"; const on = true; export { on as ADS_ENABLED };`), /no longer read from the environment/);
});

// ---------- false positives ----------

const FP = "0123456789abcdef";
const ignore = (entries, more = {}) => JSON.stringify({ _comment: "x", ignore: entries, ...more });
const oldEntry = { fingerprint: "aaaaaaaaaaaaaaaa", reason: "False positive, confirmed earlier by the owner." };
const mute = { fingerprint: FP, reason: "A made-up key in a test, nothing to revoke." };
const muteCase = (entries, file, more) => gate([edit(".security/ignore.json", ignore([oldEntry]), ignore(entries, more))], { scope: scopeOf([file], { secretFiles: { [FP]: file } }) });

test("a scanner value the advisory places in a test fixture may be muted, with a reason", () => {
  for (const f of ["scripts/seo/onpage.test.mjs", "backend/users/tests/test_auth.py", "scripts/security/fixtures/a.json", "scripts/test-share-text.mjs"]) ships(muteCase([oldEntry, mute], f), "fixture-mute");
  held(muteCase([oldEntry, mute], "backend/backend/settings.py"), /mute 0123456789abcdef: the advisory does not place it in a test fixture/);
  held(muteCase([mute], "a.test.mjs"), /existing entry/);
  held(muteCase([{ ...oldEntry, reason: "changed" }, mute], "a.test.mjs"), /existing entry/);
  held(muteCase([oldEntry, { ...mute, reason: "test" }], "a.test.mjs"), /no real reason/);
  held(muteCase([oldEntry, { ...mute, fingerprint: "bbbbbbbbbbbbbbbb" }], "a.test.mjs"), /does not place it/);
  held(muteCase([oldEntry, { ...mute, path: "*" }], "a.test.mjs"), /unknown field/);
  held(muteCase([oldEntry, mute], "a.test.mjs", { all: true }), /existing entry or setting/);
  assert.equal(fixtureMute(edit(".security/ignore.json", ignore([]), ignore([mute])), null).ok, false);
});

test("namedFiles reads the affected files of an advisory and nothing else", () => {
  const line = (file, title = "a title", fp = FP) => `- \`${file}\` — ${title} [high, confidence 9, fp ${fp}]`;
  const text = ["intro", line("not/listed.py"), "## 1. [CRITICAL] Leaked secrets (2)", "Category secret", "### Affected files", line("a.test.mjs"), line("b.py", "x", "b".repeat(16)), "### Fix steps", line("steps.py"),
    "## 2. [HIGH] Leaked secrets in the log", "### Affected files", line("backend/x.py:12", "y", "c".repeat(16)), line("../up.py"), line("/abs.py"), line("(repo)"), "- `free.py` — no brackets", "### Acceptance criteria", "- x"].join("\n");
  assert.deepEqual(namedFiles(text), { files: ["a.test.mjs", "b.py", "backend/x.py"], secretFiles: { [FP]: "a.test.mjs", ["b".repeat(16)]: "b.py" } });
  assert.deepEqual(namedFiles(""), { files: [], secretFiles: {} });
});

// ---------- class 6 ----------

const again = (approved, now, offered = "") => gate(now, { approved, offered });
const shipsAsHis = (d) => { assert.equal(d.action, "ship", d.why); assert.deepEqual([d.trailer, d.promotable], ["owner", false]); };

test("class 6: an approved migration that only got a new number ships to dev as his", () => {
  const { approved, now } = class6.renumber;
  shipsAsHis(again(approved, now));
  assert.deepEqual(sameAsApproved({ approved, now }).files, [{ file: now[0].path, how: "renumbered" }]);
  const with1 = (line) => [{ ...now[0], added: [...now[0].added, line] }];
  held(again(approved, with1('        migrations.AddField(model_name="gamesession", name="extra", field=models.TextField()),')), /migration/);
  held(again(approved, [...now, added("backend/trivia/migrations/0023_other.py", "x")]), /migration/);
  held(again(approved, [{ ...now[0], path: "backend/users/migrations/0022_gamesession_difficulty.py" }]), /migration/);
  held(again(approved, [{ ...now[0], path: "backend/trivia/migrations/0020_gamesession_difficulty.py" }]), /migration/);
  held(again(approved, [{ ...now[0], path: "backend/trivia/migrations/0022_other_name.py" }]), /migration/);
  held(again(null, now), /migration/);
});

test("class 6: the owner-only files he saw ship again, one more line does not, a missing part does not", () => {
  const page = edit("src/app/privacy/page.tsx", "a\nb\nc", "a\nB\nc");
  const auth = edit("backend/users/views.py", "x\ny", "x\nz");
  shipsAsHis(again([page, auth], [page, auth, edit("src/views/Landpage.tsx", "1", "2")]));
  held(again([page, auth], [edit(page.path, "a\nb\nc", "a\nB\nc\none more"), auth]), /legal/);
  held(again([page, auth], [{ ...page, status: "A", before: null }, auth]), /legal/);
  held(again([page, auth], [page]), /legal/);
  held(again([page], [page, auth]), /sign-in/);
  held(again([page], [{ ...page, special: true }]), /legal/);
  held(again([{ ...page, before: null, after: null }], [{ ...page, before: null, after: null }]), /legal/);
  // one rule for the whole card: his part plus a part only a class would clear
  held(again([page], [page, ...load("38").changes]), /legal/);
});

test("class 6: the same changed lines somewhere else, in another order or in a file that moved on are held", () => {
  const [open, shut] = ["    permission_classes = [AllowAny]", "    permission_classes = [IsAuthenticated]"];
  const views = ["class HealthView:", shut, "class AdminBanView:", shut].join("\n");
  const f = "backend/users/views.py";
  const [health, ban] = [edit(f, views, ["class HealthView:", open, "class AdminBanView:", shut].join("\n")), edit(f, views, ["class HealthView:", shut, "class AdminBanView:", open].join("\n"))];
  assert.deepEqual([health.added, health.removed], [ban.added, ban.removed], "the lines alone look the same");
  shipsAsHis(again([health], [health]));
  held(again([health], [ban]), /sign-in/);
  held(again([edit(f, "a", "a\nb\nc")], [edit(f, "a", "a\nc\nb")]), /sign-in/);
  held(again([health], [edit(f, `# new\n${views}`, `# new\n${health.after}`)]), /sign-in/);
  const [mine, his] = [class6.renumber.now[0], class6.renumber.approved];
  held(again(his, [{ ...mine, added: [...mine.added].reverse() }]), /migration/);
});

test("class 6: the privacy row he was offered ships, that row with anything else does not", () => {
  const { approved, now, offered } = class6.row;
  shipsAsHis(again(approved, now, offered));
  const [page, row] = [now[0], now[0].added[0]];
  const put = (...l) => [edit(page.path, page.before, page.after.replace(row, l.join("\n")))];
  shipsAsHis(again(approved, put(row), offered));
  const [what, why, long] = [...row.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  held(again(approved, put(row, "          <p>We also share your e-mail address with partners.</p>"), offered), /legal/);
  held(again(approved, put(row.replace('"],', ' or for ever"],')), offered), /legal/);
  held(again(approved, put(row, "          {extra}"), offered), /legal/);
  held(again(approved, put(row, row), offered), /legal/);
  held(again(approved, put(row.replace(long, why)), offered), /legal/);
  held(again(approved, put(row.replace(what, "@").replace(why, what).replace("@", why)), offered), /legal/);
  held(again(approved, put(`          ["${what}", "${why}"],`), offered), /legal/);
  held(again(approved, now, ""), /legal/);
  held(again(approved, [edit(page.path, page.before, page.after.replace("Until you clear it", "For ever"))], offered), /legal/);
  held(again(approved, [{ ...page, path: "backend/users/consent.py" }], offered), /legal/);
  // on top of a page change he approved: that change stays, the row is all that is new
  const his = edit(page.path, page.before, page.before.replace("light or dark", "your theme"));
  shipsAsHis(again([his], [edit(page.path, page.before, page.after.replace("light or dark", "your theme"))], offered));
  held(again([his], now, offered), /legal/);
});

// ---------- promotion ----------

const ID = "1".repeat(40);
const commit = (n, scope = null, more = {}) => { const { changes } = load(n); return { sha: `c${n}`, subject: `replay ${n}`, parents: 1, patchId: ID, trailers: [`agent ${ID}`], files: changes.map((c) => c.path), changes, scope, ...more }; };
const eligible = (...commits) => promotable(commits, { mode: "approved" });

test("promotable() proves class 1 again from the commit; every other class waits for Stefan", () => {
  for (const c of [commit("37", scopes["37"]), commit("8"), commit("36")]) assert.deepEqual(eligible(c).blocking, [], c.subject);
  assert.equal(eligible(commit("37", scopes["37"]), commit("36")).eligible, true);
  for (const [n, id] of [["32", "ads"], ["33", "ads"], ["38", "ci"]]) assert.deepEqual(eligible(commit(n)).blocking.map((b) => b.why), [`touches ${id}: Stefan promotes it by hand`]);
  assert.equal(eligible(commit("37", scopes["37"]), commit("32")).eligible, false);
  const m = edit(".security/ignore.json", ignore([oldEntry]), ignore([oldEntry, mute]));
  assert.equal(eligible({ ...commit("8"), files: [m.path], changes: [m], scope: scopeOf([], { secretFiles: { [FP]: "a.test.mjs" } }) }).eligible, false);
  assert.deepEqual(CLEAR_CLASSES.filter((k) => k.promote).map((k) => k.id), ["security-fix"]);
});

test("promotable() refuses a cleared commit without its proof, and every held surface", () => {
  const no = (c, why) => { const r = eligible(c); assert.equal(r.eligible, false); if (why) assert.match(r.blocking[0].why, why); };
  no(commit("37", null), /touches deps: Stefan promotes it by hand/);
  no(commit("37", scopes["37"], { trailers: [`owner ${ID}`] }), /deps/);
  no(commit("37", scopes["37"], { trailers: [] }), /deps/);
  no(commit("37", scopes["37"], { patchId: "2".repeat(40) }), /deps/);
  no(commit("37", scopes["37"], { changes: undefined }), /deps/);
  for (const [path, id] of [["src/app/privacy/page.tsx", "legal"], ["backend/users/views.py", "auth"], ["backend/trivia/migrations/0023_x.py", "migration"], ["multiplayer_server/src/index.js", "relay"], ["CLAUDE.md", "gate"],
    ["src/motion/tokens.ts", "timing"], ["backend/trivia/data/wordle.json", "game-data"], ["vercel.json", "ci"], ["src/app/layout.tsx", "ads"]]) {
    const c = commit("37", scopeOf(["package-lock.json", path]));
    no({ ...c, files: [...c.files, path], changes: [...c.changes, edit(path, "a", "b")] }, new RegExp(`touches ${id}:`));
  }
  const on = commit("8");
  no({ ...on, changes: [...on.changes, edit("package.json", "a", "NEXT_PUBLIC_ADS_ENABLED=true")] }, /switches ads on/);
});

test("the helpers answer alone what the gate asks of them", () => {
  assert.equal(depsWithinMajor(load("37").changes.find((c) => c.path === "package-lock.json"), scopes["37"]).ok, true);
  assert.equal(inertWorkflow(edit(WF, wf, wf)).ok, true);
  assert.equal(narrowedWorkflow(edit(WF, wf, wf.replace("checkout@v5", `checkout@${SHA}`))).ok, false);
  const { changes } = load("38");
  const r = classClears({ hits: ownerOnlyHits(changes.map((c) => c.path)), changes });
  assert.deepEqual([r.cleared, r.held], [[{ surface: "ci", file: ".github/workflows/seo-weekly.yml", class: "inert-workflow" }], []]);
});
