#!/usr/bin/env node
// Gate 1 (design §4): run only the checks the touched files need, keep failures only (≤100 lines
// total), write .team/run/<slug>/verify.json and exit 0/1.
// Usage: node scripts/team/verify.mjs <slug> --base <sha> [--repo <dir>] [--lane 1|2] [--touched a,b,c]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, loadConfig } from "../lib/team-config.mjs";
import { classifyTouched, seoCheckOnly, touchedFiles } from "./lib/touched.mjs";
import { failuresOnly } from "./lib/output.mjs";
import { runDir, writeJson, readState, writeState } from "./lib/state.mjs";

const argv = process.argv.slice(2);
const slug = argv[0];
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!slug || slug.startsWith("--")) { console.error("usage: verify.mjs <slug> --base <sha> [--repo <dir>] [--lane n] [--touched a,b]"); process.exit(2); }
const repo = resolve(arg("--repo", ROOT));
const base = arg("--base", "origin/dev");
const touched = arg("--touched") ? arg("--touched").split(",").map((s) => s.trim()).filter(Boolean) : touchedFiles(repo, base);
const cls = classifyTouched(touched);
const lane = Number(arg("--lane", "1"));
const ports = (loadConfig().qaPorts?.lanes || [])[lane - 1] || { django: 8100 };

/** The task worktree shares the main checkout's venv (junction/symlink); fall back to the main checkout, then PATH. */
export function venvPython(repoDir) {
  const win = process.platform === "win32";
  const rel = win ? ["backend/.venv/Scripts/python.exe", "backend/venv/Scripts/python.exe"] : ["backend/.venv/bin/python", "backend/venv/bin/python"];
  for (const root of [repoDir, ROOT]) for (const c of rel) if (existsSync(resolve(root, c))) return resolve(root, c);
  return win ? "python" : "python3";
}

/** One warning line (never a failure) when the venv's Python differs from backend/.python-version (3.12). */
function warnVenvVersion(py, repoDir) {
  try {
    const want = readFileSync(resolve(repoDir, "backend/.python-version"), "utf8").trim();
    const r = spawnSync(py, ["--version"], { encoding: "utf8" });
    const have = ((r.stdout || "") + (r.stderr || "")).match(/Python (\d+\.\d+)/)?.[1];
    if (have && want && have !== want.split(".").slice(0, 2).join(".")) console.warn(`verify: warning: backend venv runs Python ${have} but backend/.python-version is ${want}; recreate it with python${want}`);
  } catch { /* advisory only */ }
}

// `npm` needs a shell on Windows (npm.cmd); everything else is called as a node bin directly, no shell.
const bin = (p) => resolve(repo, "node_modules", p);
function run(label, cmd, args, opts = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: opts.cwd || repo, encoding: "utf8", shell: process.platform === "win32" && cmd === "npm", env: { ...process.env, ...(opts.env || {}) }, maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || "") + (r.stderr || "") + (r.error ? `\n${r.error.message}` : "");
  // Next stops a command once, with exit 1, to show an upgrade notice when its version has a published advisory;
  // the same command then runs normally. That is not a failure of the card: run it once more.
  if (r.status !== 0 && !opts.retried && /stopped to show the upgrade recommendation/.test(out)) return run(label, cmd, args, { ...opts, retried: true });
  return { label, cmd: [cmd, ...args].join(" "), ms: Date.now() - t0, exit: r.status ?? 1, out };
}

const ran = [];
if (!touched.length) {
  ran.push({ label: "no changes", cmd: "-", ms: 0, exit: 1, out: "error: the engine changed no files" });
}
if (cls.frontend) {
  ran.push(run("lint", "npm", ["run", "lint", "--silent"]));
  if (ran.at(-1).exit === 0) ran.push(run("typegen", process.execPath, [bin("next/dist/bin/next"), "typegen"]));
  if (ran.at(-1).exit === 0) ran.push(run("tsc", process.execPath, [bin("typescript/bin/tsc"), "--noEmit"]));
  // Gate 2 serves this build with `next start`; VITE_* values are inlined at build time, so point the
  // build at the lane's Django port (QA starts a lane backend whenever the frontend changed) and the lane's relay
  // port (a check card's verify starts a relay there).
  if (ran.every((r) => r.exit === 0)) ran.push(run("build", "npm", ["run", "build", "--silent"], { env: { NBA_DEV_ENV_SKIP: "1", VITE_BACKEND_URL: `http://localhost:${ports.django}/api`, VITE_SOCKET_URL: `http://localhost:${ports.socket || 4100}` } }));
}
// SEO config without page code (e.g. scripts/seo/config.json): the static check only, no build.
if (seoCheckOnly(touched)) ran.push(run("check:seo", "npm", ["run", "check:seo", "--silent"]));
if (cls.backend) {
  const py = venvPython(repo);
  warnVenvVersion(py, repo);
  const env = { DATABASE_URL: "" };
  ran.push(run("django check", py, ["manage.py", "check"], { cwd: resolve(repo, "backend"), env }));
  if (ran.at(-1).exit === 0) ran.push(run("django tests", py, ["manage.py", "test", "users", "trivia", "--noinput"], { cwd: resolve(repo, "backend"), env }));
}
if (cls.multiplayer) ran.push(run("relay syntax", process.execPath, ["--check", "multiplayer_server/src/index.js"]));
if (cls.scripts) {
  // node --test on Node 22 wants files, not directories
  const testFiles = ["scripts/lib", "scripts/team/lib", "scripts/check-core", "scripts/release-gate", "scripts/security", "scripts/smoke"].flatMap((d) => { try { return readdirSync(resolve(repo, d)).filter((f) => f.endsWith(".test.mjs")).map((f) => `${d}/${f}`); } catch { return []; } });
  if (testFiles.length) ran.push(run("script tests", process.execPath, ["--test", ...testFiles], { env: { TEAM_GATE: "1" } }));
}

const failed = ran.filter((r) => r.exit !== 0);
const perCmd = Math.max(20, Math.floor(100 / Math.max(1, failed.length)) - 2);
const failures = failed.map((r) => `### ${r.label} (exit ${r.exit})\n${failuresOnly(r.out, perCmd, { fallbackTail: true })}`).join("\n\n");
const testCount = (() => { const m = ran.find((r) => r.label === "django tests")?.out.match(/Ran (\d+) tests?/); return m ? Number(m[1]) : null; })();
const firstError = failures.split("\n").find((l) => l && !l.startsWith("###")) || null;
const prev = readState(slug);
const sameFirstError = Boolean(firstError) && prev.lastFirstError?.verify === firstError;
const result = {
  pass: failed.length === 0,
  ran: ran.map(({ label, cmd, ms, exit }) => ({ label, cmd, ms, exit })),
  failures,
  firstError,
  sameFirstError,
  testCount,
  touched,
  classes: cls,
  skipped: ran.length ? [] : [cls.docsOnly ? "docs-only" : "nothing to check"],
  at: new Date().toISOString(),
};
writeJson(resolve(runDir(slug), "verify.json"), result);
writeState(slug, { stage: result.pass ? "qa" : "build", lastFirstError: { ...(prev.lastFirstError || {}), verify: firstError } });
console.log(JSON.stringify({ pass: result.pass, ran: result.ran, testCount, skipped: result.skipped, sameFirstError, failures: failures.slice(0, 6000) }, null, 2));
process.exit(result.pass ? 0 : 1);
