// The clearing classes of the owner gate (docs/team/PIPELINE.md §17): when may a change to an owner-only surface ship
// on the owner agent's approval alone? Pure functions of the diff (lib/diff-read.mjs) and of the records the gate trusts:
// the private draft security advisory a card names (lib/finding-scope.mjs) and, for owner-rules, his answers on the
// board. Nothing here reads a verdict, a ticket's text, the run directory or a build report. Every rule is a list of what
// is allowed: what it cannot prove is held.
//
//   security-fix    a pin moved within its major version, or a Python file of the data code, named by the advisory; a
//                   workflow whose actions are pinned or whose permissions got narrower, named by the advisory
//   ads-off         code on an ads path while the ads flag and the publisher id stay read from the environment
//   inert-workflow  comment lines of an existing workflow and the time of a schedule it already has
//   fixture-mute    a scanner value the advisory places in a test fixture, muted in .security/ignore.json with a reason
//   owner-rules     the night's rules ticket: the guideline files are, byte for byte, what lib/guidelines.mjs writes for
//                   the rules filed on the board, each from a recorded answer of his (ownerRules(); the whole diff, not
//                   one file, and only for that ticket)
//
// sameAsApproved() is the sixth class: the change Stefan already approved, rebased, renumbered or with the row he was
// offered. It clears for dev only. Of the others only security-fix reaches main without him.
import { insertRule, entriesOf, isTarget, removeRule, RULE_MARK_RX, ruleProblem, sameRule } from "./guidelines.mjs";
import { NEVER_CLEARED, ownerOnlyHits } from "./owner-rules.mjs";

/** @typedef {import("./diff-read.mjs").FileChange} FileChange */
/** @typedef {{ ids: string[], files: string[], secretFiles: Record<string, string>, text: string }} FindingScope */

/** `promote`: may a commit cleared by this class reach main without Stefan? false keeps it on dev for his promote. */
export const CLEAR_CLASSES = [
  { id: "security-fix", n: 1, promote: true },
  { id: "ads-off", n: 2, promote: false },
  { id: "inert-workflow", n: 3, promote: false },
  { id: "fixture-mute", n: 1, promote: false },
  { id: "owner-rules", n: 7, promote: false },
];

/** Paths whose secret-looking values are made up. */
export const FIXTURE_RE = /(^|\/)(tests?|__tests__|fixtures)\/|\.test\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|^scripts\/test-[^/]+\.mjs$/;
/** Text and tests that never run in the app: they may name the ads flag, a publisher id or an ad host. */
export const isTestPath = (path) => /^docs\/|\.md$|^scripts\/test-[^/]+\.mjs$|^scripts\/(.*\/)?[^/]+\.test\.mjs$|^scripts\/ui-check\//.test(path);

const ok = { ok: true, why: "" };
const no = (why) => ({ ok: false, why });
const own = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);
const lines = (text) => String(text).split(/\r?\n/);
const parse = (text) => { try { const v = JSON.parse(text); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Both texts were read: an edit of an ordinary file, not added, deleted, retyped or too large. */
const isEdit = (c) => c.status === "M" && !c.special && typeof c.before === "string" && typeof c.after === "string";
/** -1, 0 or 1 on the dotted numeric parts; a pre-release suffix is ignored. */
function cmp(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split(/[-+]/)[0].split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}
/** The advisory names this package at this major, at this version or an older one, as `name@version` on an affected-file
 *  line or in a numbered fix step. A bare word proves nothing: the fix steps are ordinary sentences. */
function vouched(text, name, version) {
  const token = new RegExp(`(?<![A-Za-z0-9_./@-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}@(\\d+(?:\\.\\d+)*)`, "gi");
  const at = lines(text || "").filter((l) => /^(- `[^`]+` — |\d+\. )/.test(l)).flatMap((l) => [...l.matchAll(token)].map((m) => m[1]));
  return at.some((v) => v.split(".")[0] === String(version).split(".")[0] && cmp(version, v) >= 0);
}

/**
 * The files a private advisory names, in the format scripts/security/lib/report.mjs writes.
 * @param {string} advisoryText
 * @returns {{ files: string[], secretFiles: Record<string, string> }} secretFiles: fingerprint → file of a leaked secret
 */
export function namedFiles(advisoryText) {
  const files = [], secretFiles = {};
  let listed = false, secrets = false;
  for (const l of lines(advisoryText)) {
    if (/^#{1,6}\s/.test(l)) {
      if (/^## /.test(l)) secrets = /^## \d+\. \[[A-Z]+\] Leaked secrets \(\d+\)( \(continued\))?$/.test(l);
      listed = l.trim() === "### Affected files";
      continue;
    }
    const m = listed && l.match(/^- `([^`]+)` — .* \[(?:critical|high|medium|low), confidence \d+, fp ([0-9a-f]{16})\]$/);
    if (!m) continue;
    const file = m[1].replace(/:\d+$/, "");
    if (file === "(repo)" || file.startsWith("/") || file.split("/").includes("..")) continue;
    if (!files.includes(file)) files.push(file);
    if (secrets) secretFiles[m[2]] = file;
  }
  return { files, secretFiles };
}

// ---------- class 1: dependency pins ----------

const DIRECT = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
/** Where in the tree a package is needed; every other key of an entry says what the package is or pulls in. */
const TREE_KEYS = ["dev", "optional", "devOptional", "peer"];
const content = (e) => JSON.stringify(Object.entries(e).filter(([k]) => !TREE_KEYS.includes(k)).sort(([x], [y]) => (x < y ? -1 : 1)));
const pkgName = (path) => { const at = path.lastIndexOf("node_modules/"); return at >= 0 ? path.slice(at + "node_modules/".length) : null; };
/** package name → its entries, wherever they are in the tree */
function byName(lock) {
  const all = new Map();
  for (const [path, e] of Object.entries(lock.packages)) { const n = path && pkgName(path); if (n) all.set(n, [...(all.get(n) || []), e]); }
  return all;
}
const highest = (entries) => entries.map((e) => e.version).reduce((x, y) => (cmp(y, x) > 0 ? y : x));
const RANGE_RE = /^(?:\^|~|>=|=)?\s*(\d+)(?:\.\d+){0,2}(?:-[\w.]+)?$/;
const major = (v) => String(v ?? "").match(/^(\d+)\./)?.[1] ?? null;

/** Versions and ranges of the npm registry only: no tag, alias, URL, path or repository. */
const RANGE_PART_RE = /^(?:[~^=]|[<>]=?)?v?[\dxX*]+(?:\.[\dxX*]+){0,2}(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
const plainRange = (spec) => typeof spec === "string" && spec.trim().replace(/([~^<>=])\s+/g, "$1").split(/\s*\|\|\s*|\s+-\s+|\s+/).every((p) => RANGE_PART_RE.test(p));
/** The copy node and npm would use for `name` from the package at `path`: its own node_modules, then each one above. */
function resolves(packages, path, name) {
  for (let at = path; ; at = at.slice(0, Math.max(at.lastIndexOf("/node_modules/"), 0))) {
    if (own(packages, `${at ? `${at}/` : ""}node_modules/${name}`)) return true;
    if (!at) return false;
  }
}
/** What `npm install` would fetch by itself for this entry: the first dependency the lockfile does not hold, or null. */
function looseEdge(packages, path, e) {
  for (const group of ["dependencies", "optionalDependencies", "peerDependencies"]) for (const [name, spec] of Object.entries(own(e, group) || {})) {
    if (!plainRange(spec)) return `${name} by something else than a version range`;
    if (!resolves(packages, path, name)) return `${name}, which is not in the lockfile`;
  }
  return null;
}

function lockfile(change, scope) {
  const a = parse(change.before), b = parse(change.after);
  if (!a?.packages || !b?.packages || !own(a.packages, "") || !own(b.packages, "")) return no("the lockfile could not be read");
  if (!same(a.lockfileVersion, b.lockfileVersion)) return no("the lockfile version changed");
  if (!same(a.dependencies, b.dependencies)) return no("the old-format dependency tree changed");
  const direct = (lock) => {
    const all = new Map();
    for (const group of DIRECT) for (const [name, range] of Object.entries(own(lock.packages[""], group) || {})) all.set(`${group} ${name}`, { name, range });
    return all;
  };
  const was = direct(a), now = direct(b);
  for (const [key, { name }] of was) if (!now.has(key)) return no(`${name} was removed or moved to another group`);
  const known = new Set([...was.values()].map((d) => d.name));
  for (const [key, { name, range }] of now) {
    const old = was.get(key), to = own(b.packages, `node_modules/${name}`)?.version;
    if (!old) {
      if (known.has(name)) return no(`${name} was moved to another group`);
      if (!RANGE_RE.test(range) || !major(to)) return no(`${name} is new and its version is not a plain one`);
      if (!vouched(scope?.text, name, to)) return no(`${name} is a new package the advisory does not name with its version`);
      continue;
    }
    if (old.range !== range) {
      const [x, y] = [old.range, range].map((r) => String(r).match(RANGE_RE)?.[1]);
      if (!x || !y) return no(`the range of ${name} is not a plain version`);
      if (x !== y) return no(`${name} ${x} → ${y} changes its major`);
    }
    const from = own(a.packages, `node_modules/${name}`)?.version;
    if (from === to) continue;
    if (!major(from) || !major(to)) return no(`the installed version of ${name} could not be compared`);
    if (major(from) !== major(to)) return no(`${name} ${major(from)} → ${major(to)} changes its major`);
    if (cmp(to, from) <= 0) return no(`${name} goes back from ${from} to ${to}`);
  }
  const [had, has] = [byName(a), byName(b)];
  for (const [path, e] of Object.entries(b.packages)) {
    const old = own(a.packages, path);
    if (path === "" || (old && content(old) === content(e))) continue;
    // each package comes from the public registry, under its own name and version, with a checksum
    const name = pkgName(path);
    if (!name || e.link || e.name || !major(e.version)) return no(`${path} is not a plain registry package`);
    if (old && old.version === e.version) return no(`${name} ${e.version} has other content under the same version`);
    if (e.resolved !== `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${e.version}.tgz`) return no(`${name} does not come from its own page of the npm registry`);
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(e.integrity || "")) return no(`${name} has no sha512 checksum`);
    const loose = looseEdge(b.packages, path, e);
    if (loose) return no(`${name} asks for ${loose}`);
    const before = had.get(name);
    if (!before && !vouched(scope?.text, name, e.version)) return no(`${name} is a new package the advisory does not name with its version`);
    if (e.hasInstallScript && !before?.some((x) => x.hasInstallScript)) return no(`${name} brings an install script it did not have`);
    if (old ? cmp(e.version, old.version) <= 0 : before && !before.some((x) => cmp(e.version, x.version) >= 0)) return no(`${name} goes back to ${e.version}`);
  }
  // a removed copy can leave its users on an older one
  for (const [name, entries] of had) if (has.has(name) && cmp(highest(has.get(name)), highest(entries)) < 0) return no(`${name} goes back to ${highest(has.get(name))}`);
  return ok;
}

const PIN_RE = /^([A-Za-z0-9_.-]+)(?:\[[a-z,]+\])?(==|>=|~=)(\d+(?:\.\d+)*)\s*(#.*)?$/;
const pipName = (n) => n.toLowerCase().replace(/[-_.]+/g, "-");

function requirements(change, scope) {
  // every line that names a package, in the whole file: a name listed twice cannot be judged
  const read = (text) => {
    const all = new Map();
    for (const l of lines(text)) {
      const n = l.trim().match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)/)?.[1];
      if (n) all.set(pipName(n), [...(all.get(pipName(n)) || []), l.trim()]);
    }
    return all;
  };
  const was = read(change.before), added = new Set();
  for (const raw of change.added) {
    const m = raw.trim().match(PIN_RE);
    if (!m) return no("an added line is not a plain version pin");
    const name = pipName(m[1]), old = was.get(name);
    if (added.has(name)) return no(`${m[1]} is pinned twice`);
    added.add(name);
    if (!old) {
      if (!vouched(scope?.text, m[1], m[3])) return no(`${m[1]} is a new package the advisory does not name with its version`);
      continue;
    }
    const spec = old.length === 1 ? old[0].replace(/\s*#.*$/, "").match(/^[A-Za-z0-9_.-]+(?:\[[a-z,]+\])?\s*(==|>=|~=)\s*(\d+(?:\.\d+)*)\s*(,.*)?$/) : null;
    if (!spec) return no(`the old pin of ${m[1]} could not be compared`);
    if (spec[2].split(".")[0] !== m[3].split(".")[0]) return no(`${m[1]} ${spec[2].split(".")[0]} → ${m[3].split(".")[0]} changes its major`);
    if (cmp(m[3], spec[2]) < 0) return no(`${m[1]} goes back from ${spec[2]} to ${m[3]}`);
    if ((spec[1] !== ">=" || spec[3]) && m[2] === ">=") return no(`${m[1]} loses its upper bound`);
  }
  for (const raw of change.removed) {
    const n = raw.trim().match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)/)?.[1];
    if (!n || !added.has(pipName(n))) return no("a line was removed without a new version of the same package");
  }
  return ok;
}

/** A lockfile or requirements edit that keeps every direct package on its major version. @param {FileChange} change */
export function depsWithinMajor(change, scope) {
  if (!isEdit(change)) return no("not an edit that can be read (added, deleted or too large to prove)");
  return /(^|\/)package-lock\.json$/.test(change.path) ? lockfile(change, scope) : requirements(change, scope);
}

// ---------- class 2: ads paths while ads stay off ----------

const ADS_CONFIG = "src/configurations/ads.ts";
const AD_SLOT = "src/components/ads/AdSlot.tsx";
const ADS_CLEARABLE = /^src\/(configurations\/ads\.ts$|components\/ads\/|components\/Ads[^/]*\.tsx$|components\/PrivacySettingsButton\.tsx$)/;
const FLAG_LINES = [
  ["ADS_ENABLED", 'export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";'],
  ["ADSENSE_PUB_ID", 'export const ADSENSE_PUB_ID = process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? "";'],
];
const AD_HOST_RE = /googlesyndication|doubleclick|googleadservices|googletagservices|fundingchoicesmessages/i;
/** The code without its comments: a flag named only in a comment guards nothing. It does not understand strings, so
 *  nothing below rests on it alone. */
const code = (text) => String(text).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, " ");
const flagUses = (text) => (code(text).match(/\bADS_ENABLED\b/g) || []).length;
const count = (text, word) => (text.match(new RegExp(`\\b${word}\\b`, "g")) || []).length;
const FLAG_RE = /\b(ADS_ENABLED|ADSENSE_PUB_ID)\b/;
/** The only lines that may name the flag or the publisher id outside ads.ts. A declaration, a parameter, a destructuring,
 *  an alias or another condition is none of them. */
const FLAG_USES = [
  /^import \{(?:(?! as )[^{}])*\} from "(?:\.\.?\/)+configurations\/ads";$/,
  /^if \(!ADS_ENABLED \|\| !ADSENSE_PUB_ID\) return null;$/,
  /^if \(ADSENSE_PUB_ID\) ensureAdsTag\(ADSENSE_PUB_ID\);$/,
  /^\{ADS_ENABLED && ADSENSE_PUB_ID \? <[^?:]*> : null\}$/,
  /^data-ad-client=\{ADSENSE_PUB_ID\}$/,
];
const MARK_IN_STRING_RE = /(["'`])(?:\\.|(?!\1).)*(?:\/\*|\*\/|\/\/)/;
const SLOT_START = "export default function AdSlot({ placement }: { placement: AdPlacement }) {\n  if (!ADS_ENABLED || !ADSENSE_PUB_ID) return null;\n";

/** The ads flag, the publisher id and every guard on them are as they were. @param {FileChange[]} changes the whole diff */
export function adsOff(changes) {
  for (const c of changes) {
    if (isTestPath(c.path)) continue;
    if (c.path !== ADS_CONFIG && /(^|\/)configurations\/ads[./]/.test(c.path)) return no(`${c.path} could stand in for the ads settings`);
    if (ADS_CLEARABLE.test(c.path) && !isEdit(c)) return no(`${c.path} is new, gone or too large to compare`);
    const [before, after] = isEdit(c) ? [c.before, c.after] : [c.removed.join("\n"), c.added.join("\n")];
    if (flagUses(after) < flagUses(before)) return no(`${c.path} checks the ads flag less often than before`);
    if (c.path.startsWith("src/") && c.added.some((l) => /\\u\{?[0-9a-f]/i.test(l))) return no(`${c.path} spells a character as an escape, which can hide a name`);
    if (c.path === ADS_CONFIG) {
      // counted in the raw text, comments and strings included: the one place that names them is the line that reads
      // the environment, so nothing hidden in a string or a comment can set them a second time
      for (const [name, line] of FLAG_LINES) if (count(c.after, name) !== 1 || lines(c.after).filter((l) => l === line).length !== 1) return no(`${name} is no longer read from the environment only`);
      // the module is loaded on every page, so the tag may be defined in it and never added by it
      if (count(c.after, "ensureAdsTag") > 1) return no("the ad tag is added by the settings file itself");
      continue;
    }
    if (c.added.some((l) => AD_HOST_RE.test(l))) return no(`${c.path} names an ad host`);
    if (c.path === AD_SLOT && (count(c.after, "export default") !== 1 || /\bas default\b/.test(c.after) || !c.after.includes(SLOT_START))) return no("AdSlot no longer returns nothing while ads are off");
    if (!FLAG_RE.test(`${before}\n${after}`)) continue;
    const odd = c.added.find((l) => FLAG_RE.test(l) && !FLAG_USES.some((re) => re.test(l.trim())));
    if (odd !== undefined) return no(`${c.path} names the ads flag or the publisher id in a way that is not on the list`);
    if (c.added.some((l) => MARK_IN_STRING_RE.test(l))) return no(`${c.path} has a comment mark inside a string`);
  }
  return ok;
}

// ---------- class 3 and the workflow part of class 1 ----------

const WORKFLOW_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/;
/** The workflows that feed or run this gate: not even their schedule is the agent's. */
const GATE_WORKFLOW_RE = /^\.github\/workflows\/(security|auto-promote|dev-ci)\.ya?ml$/;
const CRON_RE = /^- cron: "([^"]+)"(?:\s+#.*)?$/;
const inertLine = (l) => { const t = l.trim(); return !t || t.startsWith("#") || CRON_RE.test(t); };

/** The lines of a workflow that mean something: comments and blank lines drop out, except inside a block text
 *  (`run: |`), where a # or an empty line is part of a script. → [{ text, block }] */
function meaning(yaml) {
  const out = [];
  let block = -1, blanks = [];
  for (const raw of lines(yaml)) {
    const text = raw.trimEnd(), indent = text.length - text.trimStart().length;
    if (!text) { if (block >= 0) blanks.push({ text: "", block: true }); continue; }
    if (block >= 0 && indent > block) { out.push(...blanks, { text: raw, block: true }); blanks = []; continue; }
    block = -1; blanks = [];
    if (text.trimStart().startsWith("#")) continue;
    out.push({ text, block: false });
    if (/(?:^|\s)[|>][-+1-9]{0,2}(?:\s+#.*)?$/.test(text)) {
      const [, lead, dashes, rest] = text.match(/^(\s*)((?:-\s+)*)(.*)$/);
      block = /^[|>]/.test(rest) ? lead.length : lead.length + dashes.length;
    }
  }
  return out;
}

/** A quoted text that runs on over the next line: there a # is text, not a comment. */
const runsOn = (ls) => ls.some((l) => !l.block && /(?:^\s*|[:[{,-]\s*)(?:"(?:[^"\\]|\\.)*\\?|'(?:[^']|'')*)$/.test(l.text));

/** A plain weekly or daily time: a date that never comes switches a check off, and a tighter schedule spends minutes
 *  and model usage. An hour that is not a number only when the workflow already had that same one. */
function plainCron(cron, was) {
  const f = cron.split(" ");
  const range = f[4]?.match(/^([0-6])-([0-6])$/);
  return f.length === 5 && /^[0-5]?\d$/.test(f[0]) && f[2] === "*" && f[3] === "*"
    && (/^([01]?\d|2[0-3])$/.test(f[1]) || (!/^\d+$/.test(f[1]) && was.some((c) => c.split(" ")[1] === f[1])))
    && (range ? range[1] < range[2] : /^(\*|[0-6](,[0-6])*)$/.test(f[4]));
}

/** Only comments and the time of an existing schedule changed. @param {FileChange} change */
export function inertWorkflow(change) {
  if (GATE_WORKFLOW_RE.test(change.path)) return no("this workflow feeds or runs the gate");
  if (!isEdit(change)) return no("not an edit of an existing workflow that can be read");
  if (![...change.added, ...change.removed].every(inertLine)) return no("more than comment and cron lines changed");
  const crons = (ls) => ls.filter((l) => !l.block && CRON_RE.test(l.text.trim())).map((l) => l.text.trim().match(CRON_RE)[1]);
  const rest = (ls) => ls.filter((l) => l.block || !CRON_RE.test(l.text.trim()));
  const a = meaning(change.before), b = meaning(change.after);
  if (runsOn(a) || runsOn(b)) return no("a quoted text runs over several lines");
  if (!same(rest(a), rest(b))) return no("a line inside a script changed");
  const [was, now] = [crons(a), crons(b)];
  if (!was.length !== !now.length) return no("a schedule was added to or removed from the workflow");
  if (now.length > was.length) return no("the workflow gets more schedules than it had");
  if (now.some((c) => !was.includes(c) && !plainCron(c, was))) return no("a new schedule is not a plain daily or weekly time");
  return ok;
}

const USES_RE = /^(\s*(?:-\s+)?)uses:\s+([\w.-]+\/[\w./-]+)@(\S+)(?:\s+#.*)?$/;
const SCOPE_RE = /^(\s+)(actions|attestations|checks|contents|deployments|discussions|id-token|issues|models|packages|pages|pull-requests|repository-projects|security-events|statuses):\s+(write|read|none)(?:\s+#.*)?$/;

/**
 * Only narrower permissions and actions pinned to a commit changed. A pin counts when the workflow already used that
 * commit or the advisory names it: GitHub also resolves a commit of somebody's fork under the action's own name, so a
 * hash nobody vouched for proves nothing.
 * @param {FileChange} change  @param {FindingScope|null} [scope]
 */
export function narrowedWorkflow(change, scope = null) {
  if (GATE_WORKFLOW_RE.test(change.path)) return no("this workflow feeds or runs the gate");
  if (!isEdit(change)) return no("not an edit of an existing workflow that can be read");
  const a = meaning(change.before), b = meaning(change.after);
  if (runsOn(a) || runsOn(b)) return no("a quoted text runs over several lines");
  if (a.length !== b.length) return no("a line was added or removed");
  const parent = (ls, i) => {
    const depth = (l) => l.text.length - l.text.trimStart().length;
    for (let j = i - 1; j >= 0; j--) if (!ls[j].block && depth(ls[j]) < depth(ls[i])) return ls[j].text.trim().replace(/\s+#.*$/, "");
    return "";
  };
  for (let i = 0; i < b.length; i++) {
    if (same(a[i], b[i])) continue;
    if (a[i].block || b[i].block) return no("a line inside a script changed");
    const [u, v] = [a[i].text.match(USES_RE), b[i].text.match(USES_RE)];
    if (u && v && u[1] === v[1] && u[2] === v[2] && /^[0-9a-f]{40}$/.test(v[3])) {
      const used = a.some((l) => { const m = !l.block && l.text.match(USES_RE); return m && m[2] === v[2] && m[3] === v[3]; });
      if (used || String(scope?.text || "").includes(v[3])) continue;
      return no(`nothing vouches for the commit ${v[2]} is pinned to`);
    }
    const [p, q] = [a[i].text.match(SCOPE_RE), b[i].text.match(SCOPE_RE)];
    if (p && q && p[1] === q[1] && p[2] === q[2] && p[3] === "write" && q[3] !== "write" && parent(b, i) === "permissions:") continue;
    return no("more than a pinned action or a narrower permission changed");
  }
  return ok;
}

// ---------- false positives ----------

/** Only new entries at the end of the ignore list, each for a value the advisory places in a test fixture. */
export function fixtureMute(change, scope) {
  if (!isEdit(change)) return no("not an edit that can be read");
  const a = parse(change.before), b = parse(change.after);
  if (!a || !b || !Array.isArray(a.ignore) || !Array.isArray(b.ignore)) return no("the ignore list could not be read");
  if (!same({ ...a, ignore: 0 }, { ...b, ignore: 0 }) || !same(b.ignore.slice(0, a.ignore.length), a.ignore)) return no("an existing entry or setting changed");
  for (const e of b.ignore.slice(a.ignore.length)) {
    const fp = own(e, "fingerprint");
    if (typeof fp !== "string" || !/^[0-9a-f]{16}$/.test(fp)) return no("a new entry has no fingerprint");
    if (typeof e.reason !== "string" || e.reason.trim().length < 20) return no(`mute ${fp}: no real reason`);
    if (Object.keys(e).some((k) => !["fingerprint", "reason", "until"].includes(k))) return no(`mute ${fp}: an unknown field`);
    if (!FIXTURE_RE.test(own(scope?.secretFiles, fp) || "")) return no(`mute ${fp}: the advisory does not place it in a test fixture`);
  }
  return ok;
}

// ---------- the decision per file ----------

/** Python that is data, or that publishes it: the question writer's, whatever an advisory names. */
const DATA_MODULE_RE = /(^|\/)(publish|curated|heatmap_gen)[^/]*\.py$/;

/** @returns {{ class: string } | { why: string }} */
function judge(surface, file, change, changes, scope) {
  const held = (why) => ({ why });
  if (!change) return held("the change could not be read");
  if (change.special) return held("a link, not a file");
  if (surface === "gate" && file === ".security/ignore.json") { const r = fixtureMute(change, scope); return r.ok ? { class: "fixture-mute" } : held(r.why); }
  if (NEVER_CLEARED.includes(surface)) return held("");
  const named = Boolean(scope?.files?.includes(file));
  const unnamed = "no readable security advisory names this file";
  if (surface === "deps") {
    if (!named) return held(unnamed);
    const r = depsWithinMajor(change, scope);
    return r.ok ? { class: "security-fix" } : held(r.why);
  }
  if (surface === "ci") {
    if (!WORKFLOW_RE.test(file)) return held("");
    const inert = inertWorkflow(change);
    if (inert.ok) return { class: "inert-workflow" };
    if (!named) return held(inert.why);
    const r = narrowedWorkflow(change, scope);
    return r.ok ? { class: "security-fix" } : held(r.why);
  }
  if (surface === "game-data") {
    if (!file.endsWith(".py") || DATA_MODULE_RE.test(file)) return held("");
    if (!isEdit(change)) return held("not an edit that can be read");
    return named ? { class: "security-fix" } : held(unnamed);
  }
  if (surface === "ads") {
    if (!ADS_CLEARABLE.test(file)) return held("");
    const r = adsOff(changes);
    return r.ok ? { class: "ads-off" } : held(r.why);
  }
  return held("");
}

/**
 * Which owner-only files of a diff a class clears.
 * @param {{ hits: Array<{ id: string, files: string[] }>, changes: FileChange[], scope?: FindingScope|null }} o
 * @returns {{ cleared: Array<{ surface: string, file: string, class: string }>, held: Array<{ surface: string, file: string, why: string }> }}
 *   why: the first thing that could not be proved; empty when no class exists for the file at all
 */
export function classClears({ hits, changes, scope = null }) {
  const cleared = [], held = [];
  for (const h of hits) for (const file of h.files) {
    const r = judge(h.id, file, (changes || []).find((c) => c.path === file), changes || [], scope);
    if ("class" in r) cleared.push({ surface: h.id, file, class: r.class }); else held.push({ surface: h.id, file, why: r.why });
  }
  return { cleared, held };
}

// ---------- class 6: what Stefan approved, again ----------

const MIGRATION_RE = /^backend\/([^/]+)\/migrations\/(\d{4})_([A-Za-z0-9_]+)\.py$/;
const DEPENDENCY_RE = /^\s*\(\s*["'][a-z_]+["']\s*,\s*["']\d{4}_[a-z0-9_]+["']\s*\),?\s*$/;
const LEGAL_PAGE_RE = /^src\/app\/(\([^/]+\)\/)*(privacy|terms|credits)\/.*\.tsx$/;
const isNew = (c) => c.status === "A" && !c.special && !c.removed.length;
/** The texts he was offered: what stands between quotes in the inbox item, at least 10 characters each, in order. */
const offeredTexts = (offered) => [...String(offered || "").matchAll(/"([^"]{10,})"|“([^”]{10,})”|(?<!\w)'(.{10,}?)'(?!\w)/g)]
  .map((m) => m[1] ?? m[2] ?? m[3]);

function renumbered(c, now, approved) {
  const m = c.path.match(MIGRATION_RE);
  if (!m || !isNew(c)) return false;
  const ofApp = (list) => list.map((x) => ({ x, m: x.path.match(MIGRATION_RE) })).filter((e) => e.m && e.m[1] === m[1]);
  const [mine, theirs] = [ofApp(now), ofApp(approved)];
  const twins = theirs.filter((e) => e.m[3] === m[3]);
  if (mine.length !== theirs.length || twins.length !== 1 || mine.filter((e) => e.m[3] === m[3]).length !== 1) return false;
  const twin = twins[0];
  const body = (x) => x.added.filter((l) => !DEPENDENCY_RE.test(l));
  return isNew(twin.x) && Number(m[2]) >= Number(twin.m[2]) && body(c).length > 0 && same(body(c), body(twin.x));
}

/** The same edit of the same text. Changed lines alone do not say where they stand in the file, so a file that moved on
 *  since he saw it is not compared but held. */
const sameEdit = (c, old) => !c.special && !old.special && c.status === old.status && c.before === old.before && c.after === old.after
  && (c.status === "D" || typeof c.after === "string") && (c.status === "A" || typeof c.before === "string");

function offeredRow(c, old, texts) {
  if (!texts.length || !LEGAL_PAGE_RE.test(c.path) || !isEdit(c)) return false;
  if (old && (!isEdit(old) || old.before !== c.before)) return false;
  // what he approved (or the page as it was) with one block of new lines put in, and nothing else
  const [a, b] = [lines(old ? old.after : c.before), lines(c.after)];
  const n = b.length - a.length;
  const at = b.findIndex((l, i) => l !== a[i]);
  if (n < 1 || !same(a.slice(at), b.slice(at + n))) return false;
  let block = b.slice(at, at + n).join("\n"), from = 0;
  // every text he was offered, once and in the order he read them
  for (const t of texts) {
    const i = block.indexOf(t, from);
    if (i < 0 || block.split(t).length !== 2) return false;
    block = block.slice(0, i) + block.slice(i + t.length);
    from = i;
  }
  // around his words only the marks and tags of a row
  return /^[\s[\](){}<>"'`,;]*$/.test(block.replace(/<\/?(tr|td|th|li|p)>/g, ""));
}

/**
 * Is every owner-only file of this diff the one Stefan was shown, apart from a rebase, a new migration number or the
 * row he was offered? The other files are the agent's to review, as for any card.
 * @param {{ approved: FileChange[], now: FileChange[], offered?: string }} o approved: the diff on review/<slug>
 * @returns {{ ok: boolean, files: Array<{ file: string, how: "same"|"renumbered"|"offered-row" }>, why: string }}
 */
export function sameAsApproved({ approved, now, offered = "" }) {
  const owned = (list) => { const paths = new Set(ownerOnlyHits(list.map((c) => c.path)).flatMap((h) => h.files)); return list.filter((c) => paths.has(c.path)); };
  const texts = offeredTexts(offered), files = [], used = new Set();
  for (const c of owned(now)) {
    const old = approved.find((x) => x.path === c.path);
    let how = null;
    if (old && sameEdit(c, old)) how = "same";
    else if (renumbered(c, now, approved)) how = "renumbered";
    else if (offeredRow(c, old, texts)) how = "offered-row";
    if (!how) return { ok: false, files: [], why: `${c.path} is not what Stefan approved` };
    files.push({ file: c.path, how });
    used.add(how === "renumbered" ? c.path.replace(/\/\d{4}_/, "/_") : c.path);
  }
  // a part he approved together with the rest and that is gone now (a privacy row, say) is a new decision too
  const gone = owned(approved).find((c) => !used.has(c.path) && !used.has(c.path.replace(/\/\d{4}_/, "/_")));
  if (gone) return { ok: false, files: [], why: `${gone.path} was in the change Stefan approved and is gone` };
  return files.length ? { ok: true, files, why: "" } : { ok: false, files: [], why: "nothing to compare" };
}

// ---------- class 7: rules from his recorded answers ----------

/** What a rule may not be about without him. Tested on subjectText(): wide on purpose, a needless hold costs him one
 *  inbox item and a missed one changes what the agents do about it unasked. */
export const HELD_SUBJECTS = [
  { id: "money", why: "money", re: /[$€£]|\b(?:money|costs?|costing|costly|paid|pay(?:s|ing|ments?)?|pric(?:es?|ed|ing)|bill(?:s|ed|ing)?|budgets?|spen(?:ds?|ding|t)|fees?|charg(?:es?|ed|ing)|euros?|dollars?|subscri(?:bes?|bed|bing|ptions?)|plan upgrades?|upgrad(?:es?|ed|ing) (?:the |a |our |his )?(?:\w+ )?plan|free tiers?|purchas(?:es?|ed|ing)|buy(?:s|ing)?|bought|revenue|ads?|adsense|advert\w*|paywall\w*|sponsor\w*|donat\w*|moneti[sz]\w*|premium|affiliat\w*)\b/i },
  { id: "sign-in", why: "sign-in, accounts or permissions", re: /\b(?:sign(?:s|ed|ing)?[ -]?(?:in|up|out)(?:to)?|log(?:s|ged|ging)?[ -]?(?:in|out)(?:s|to)?|auth\w*|pass(?:words?|codes?|keys?)|sessions?|oauth|accounts?|ban(?:s|ned|ning)?|permissions?)\b/i },
  { id: "legal", why: "legal text", re: /\b(?:legal\w*|laws?|privacy|personal data|terms|consent\w*|gdpr|cookies?|licen[cs]\w*|copyright\w*|trademarks?|credits?|polic(?:y|ies))\b/i },
  { id: "secrets", why: "secrets", re: /(?<!\w)\.env\b|\b(?:secrets?|credentials?|tokens?|api ?keys?|keys?)\b/i },
  { id: "releases", why: "production releases", re: /\b(?:production|prod|releas(?:es?|ed|ing)|promot(?:es?|ed|ing|ions?)|deploy\w*|hotfix\w*|roll(?:s|ed|ing)?[ -]?backs?|(?:to|on|into) (?:the )?main|main branch|live|ship(?:s|ped|ping)?|merg(?:es?|ed|ing)|publish\w*|push(?:es|ed|ing)?|launch\w*)\b/i },
  { id: "gate", why: "what the agents may clear without him", re: /\b(?:approv\w*|clear(?:s|ed|ing|ance)?|hold(?:s|ing)?|held|gates?|owner[ -]only|owner[ -]agent|owner[ -]review|review(?:s|ed|ing|ers?)?|auto[ -]?promot\w*|trailers?|unattended|autonomous\w*|automatic(?:ally)?|agents? (?:may|can)|decid(?:es?|ed|ing)|decisions?|ask(?:s|ed|ing)?|wait(?:s|ing)? (?:for|on) (?:him|his|stefan|the owner)|skip(?:s|ped|ping)?|escalat\w*|sign(?:s|ed|ing)?[ -]?offs?|check(?:s|ed|ing)? with|confirm\w*|tell(?:s|ing)?|told|notif(?:y|ies|ied|ying|ications?)|says? yes|second look|without (?:him|his|stefan|the owner)|by (?:itself|themselves)|(?:itself|themselves)|on (?:its|their) own|alone)\b/i },
  { id: "surface", why: "the database, the relay, CI, dependencies, game data or motion timing", re: /\b(?:migrat\w*|databases?|sql|schemas?|relay|multiplayer server|socket server|workflows?|ci|github actions?|pipelines?|dependenc\w*|lockfiles?|(?:question|game|player) (?:data|banks?|pools?)|(?:new|add|write|generate|publish)(?:s|ing)? questions?|timings?|durations?|\d+ ?ms|milliseconds?|security)\b/i },
  { id: "owner", why: "what the owner is not told, shown or asked", re: /^(?=.*\b(?:stefan|owner|he|him|his|himself)\b)(?=.*(?:\b(?:no|not|never|without|nothing|nobody|none|cannot|stop|avoid|instead|unless|needless|only)\b|n['’]t\b))/i },
];

/** A rule as it reads: no markdown marks, one kind of dash and space, nothing invisible inside a word. */
const subjectText = (t) => String(t).normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\p{Pd}/gu, "-").replace(/[`*~]/g, "").replace(/[_\s]+/g, " ");

/** The first subject of HELD_SUBJECTS a rule is about, or null. @returns {{ id: string, why: string } | null} */
export function heldSubject(rule) {
  const hit = HELD_SUBJECTS.find((s) => s.re.test(subjectText(rule)));
  return hit ? { id: hit.id, why: hit.why } : null;
}

/** Words that say nothing about a rule's subject. The ones that turn a rule round (never, always, not) are here, so
 *  that "always X" and "never X" count as the same subject. */
const STOP_WORDS = new Set(("never always not only every must should from with that this when then they them have into more than does each before after "
  + "without while also which their there what been will same owner rule inferred").split(" "));
/** The words of a rule or of a doc's entry, without the tag and the marker insertRule puts around it. */
function subjectWords(text) {
  const t = subjectText(String(text).replace(RULE_MARK_RX, "").replace(/\[(?:high|medium|low)\]/g, " ")).toLowerCase();
  const words = (t.match(/\p{L}{4,}/gu) || []).filter((w) => !STOP_WORDS.has(w)).map((w) => w.replace(/s$/, ""));
  return new Set(words.filter((w) => !STOP_WORDS.has(w)));
}

/**
 * Do two rules speak about the same thing? Whether they agree cannot be told from the words, so the gate holds both.
 * At least 60 % of the shorter one's words are in the other, and at least 3 of them (all of them when it has fewer).
 */
export function sameSubject(a, b) {
  const [x, y] = [subjectWords(a), subjectWords(b)].sort((p, q) => p.size - q.size);
  const shared = [...x].filter((w) => y.has(w)).length;
  return x.size > 0 && shared >= Math.min(3, x.size) && shared >= 0.6 * x.size;
}

/**
 * Files where a line with the marker of a rule from his answers was added or removed, on any path: such a commit stays
 * on dev until Stefan promotes it.
 * @param {FileChange[]|null|undefined} changes
 * @returns {Array<{ id: string, why: string, files: string[] }>}
 */
export function ruleLineHits(changes) {
  const files = (changes || []).filter((c) => [...c.added, ...c.removed].some((l) => RULE_MARK_RX.test(l))).map((c) => c.path);
  return files.length ? [{ id: "owner-rule", why: "adds or removes a rule from the owner's answers", files }] : [];
}

/** Is this removed line one insertRule wrote for the rule `r`? */
function lineOf(r, line) {
  const l = line.trim(), rule = r.rule.trim(), mark = `(owner, ${r.date}, ${r.id})`;
  return l.endsWith(`${rule} ${mark}`) || l === `- **${r.date}** [${r.confidence}] ${mark}` || (l.startsWith("### ") && l.endsWith(rule));
}

/**
 * Is the diff of the rules ticket exactly the rules filed on it, and is each of them one that needs no yes of his?
 * Recomputed, never read from the diff's own words: `filed`, `answers` and `drops` come from the board.
 * @param {{ changes: FileChange[], filed: object[]|null, answers: Array<{ ref: string, at: string, note: string }>, drops: Array<{ ref: string, rule: string, file: string }> }} o
 *   filed: the ticket's guidelines.json. answers: allAnswers(). drops: the rules he dropped.
 * @returns {{ ok: boolean, why: string, files: string[] }} why: the first point that is not proved
 */
export function ownerRules({ changes, filed, answers, drops }) {
  const held = (why) => ({ ok: false, why, files: [] });
  // 1. the ticket's rules can be read and each may be written at all
  if (!Array.isArray(filed) || !filed.length) return held("the filed rules could not be read from the board");
  for (const r of filed) {
    const problem = r && typeof r === "object" && typeof r.file === "string" ? ruleProblem(r) : "a filed entry is not a rule";
    if (problem) return held(problem);
  }
  const named = (r) => `"${r.rule.trim()}"`;
  // 2. nothing that stands is replaced
  const swap = filed.find((r) => r.replaces || r.removes);
  if (swap) return held(`${named(swap)} replaces a rule that stands`);
  // 3. each rule names the recorded answer it came from, each removal the drop he recorded
  for (const r of filed) {
    if (r.id !== String(r.ref).split("@")[0]) return held(`${named(r)} does not carry the id of its answer`);
    // the promote gate knows a rule by this marker: one it would not see could reach production unasked
    if (!RULE_MARK_RX.test(`(owner, ${r.date}, ${r.id})`)) return held(`${named(r)} has a date or an id that makes no readable marker`);
    if (r.drop) {
      if (!drops.some((d) => d.ref === r.ref && sameRule(d, r))) return held(`no recorded drop of ${named(r)}`);
      continue;
    }
    const answer = answers.find((a) => a.ref === r.ref && a.note);
    if (!answer) return held(`${named(r)} names no recorded answer of the owner`);
    if (r.date !== answer.at.slice(0, 10)) return held(`${named(r)} does not carry the date of its answer`);
  }
  // 4. what `owner-feedback.mjs write` applies: a rule dropped while the ticket waited is left out
  const live = filed.filter((r) => r.drop || !drops.some((d) => d.ref === r.ref));
  const adds = live.filter((r) => !r.drop);
  for (const r of adds) {
    const subject = heldSubject(r.rule);
    if (subject) return held(`${named(r)} is about ${subject.why}`);
    if (drops.some((d) => sameRule(d, r))) return held(`${named(r)} is a rule the owner dropped before`);
  }
  // 5. no rule about the same thing stands or comes with it: it could contradict this one
  for (const [i, r] of adds.entries()) {
    if (!subjectWords(r.rule).size) return held(`${named(r)} has too few words to compare with the rules that stand`);
    const before = changes.find((c) => c.path === r.file)?.before;
    const standing = typeof before === "string" ? entriesOf(before, r.file).find((e) => sameSubject(r.rule, e)) : undefined;
    if (standing) return held(`${named(r)} may contradict or repeat a rule of ${r.file}: "${standing.slice(0, 200)}"`);
    const other = adds.slice(i + 1).find((x) => sameSubject(r.rule, x.rule));
    if (other) return held(`${named(r)} and ${named(other)} are about the same thing`);
  }
  // 6. the diff edits the files those rules name, all of them, and no other
  for (const c of changes) {
    if (!isTarget(c.path) || !live.some((r) => r.file === c.path)) return held(`${c.path} is not a file a filed rule names`);
    if (!isEdit(c)) return held(`${c.path} is not an edit that can be read`);
  }
  const missing = live.find((r) => !changes.some((c) => c.path === r.file));
  if (missing || !live.length) return held(missing ? `${named(missing)} is filed for ${missing.file}, which did not change` : "no filed rule is left to write");
  for (const c of changes) {
    // 7. the new text is what the writer makes of the old one, to the byte
    const own = live.filter((r) => r.file === c.path);
    let text = c.before;
    for (const r of own) {
      const next = (r.drop ? removeRule : insertRule)(text, r);
      if (r.drop && next === text) return held(`the dropped rule ${named(r)} is not in ${c.path} exactly once`);
      text = next;
    }
    if (text !== c.after) return held(`${c.path} holds more, less or other text than the filed rules`);
    // 8. and no line went that is not of a rule he dropped
    const gone = c.removed.find((l) => l.trim() && !own.some((r) => r.drop && lineOf(r, l)));
    if (gone !== undefined) return held(`${c.path} loses a line that is not of a dropped rule: "${gone.trim().slice(0, 200)}"`);
  }
  return { ok: true, why: "", files: changes.map((c) => c.path) };
}
