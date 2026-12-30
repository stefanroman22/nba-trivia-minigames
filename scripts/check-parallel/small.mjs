// The lane that needs no browser: do the checks still match the app (scripts/check-coverage), and every small test of the
// app's own code: the site (scripts/test-*.mjs), the game server, Django. Found by looking, so a new one joins by itself.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { coverage, readMap } from '../check-coverage/run.mjs';
import { words } from '../check-coverage/lib.mjs';

/** Small tests that do not run here, each with the reason. */
export const NOT_HERE = {
  'test:privacy-settings': 'builds the site twice; run by hand after a change of the privacy settings',
};
/** A test that hangs may not eat the lane's time: nothing here took over 6 minutes. */
const LIMIT_MIN = 12;
const python = (repo) => [path.join(repo, 'backend', '.venv', 'bin', 'python'), path.join(repo, 'backend', '.venv', 'Scripts', 'python.exe')].find(existsSync) || 'python';

/** Every npm script that is one file scripts/test-*.mjs → { id, title, cmd, cwd }; a test file no script runs is an error. */
export function siteTests(repo) {
  const { scripts } = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'));
  const found = Object.entries(scripts).flatMap(([name, line]) => {
    const m = /^node ((?:--[\w-]+ )*)(scripts\/test-[\w-]+\.mjs)$/.exec(line);
    return m ? [{ name, file: m[2], args: [...m[1].split(' ').filter(Boolean), m[2]] }] : [];
  });
  const lost = readdirSync(path.join(repo, 'scripts')).filter((f) => /^test-.*\.mjs$/.test(f) && !found.some((t) => t.file === `scripts/${f}`));
  if (lost.length) throw new Error(`no npm script runs ${lost.join(', ')}`);
  return found.filter((t) => !NOT_HERE[t.name]).map((t) => ({ id: `SRC-${t.name.slice('test:'.length)}`, title: `Small test: ${t.name.slice('test:'.length).replaceAll('-', ' ')}`, cmd: [process.execPath, ...t.args], cwd: repo }));
}

export const bigTests = (repo) => [
  { id: 'SRC-game-server', title: 'Small tests of the game server', cmd: [process.platform === 'win32' ? 'npm.cmd' : 'npm', 'test'], cwd: path.join(repo, 'multiplayer_server') },
  { id: 'SRC-backend', title: 'Small tests of the backend', cmd: [python(repo), 'manage.py', 'test', '--noinput', '--parallel'], cwd: path.join(repo, 'backend'),
    // the full test suite needs the data pipeline's packages, which the check machine does not install
    before: process.env.CI ? [python(repo), '-m', 'pip', 'install', '-q', '-r', 'requirements-pipeline.txt'] : null, env: { DJANGO_DEBUG: 'True' } },
];

/** The names in a test runner's output that say what failed (node --test, unittest). */
export const failedNames = (text) => [...new Set([...text.matchAll(/^\s*(?:✖ |not ok \d+ - |(?:FAIL|ERROR): )(.+?)(?: \([\d.]+ms\))?\s*$/gm)].map((m) => m[1].trim()))].filter((n) => n !== 'failing tests:');

const exec = (cmd, cwd, env) => new Promise((done) => {
  const c = spawn(cmd[0], cmd.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], shell: cmd[0].endsWith('.cmd') });
  let text = '';
  const timer = setTimeout(() => { text += `\nstopped after ${LIMIT_MIN} minutes\n`; c.kill('SIGKILL'); }, LIMIT_MIN * 60_000);
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { text += d; });
  c.on('error', (e) => { clearTimeout(timer); done({ code: -1, text: String(e.message) }); });
  c.on('close', (code) => { clearTimeout(timer); done({ code: code ?? -1, text }); });
});

/** One test → null (passed) or the failure as a lane file keeps it. */
async function attempt(t) {
  let r = t.before ? await exec(t.before, t.cwd, t.env) : { code: 0 };
  if (r.code === 0) r = await exec(t.cmd, t.cwd, t.env);
  if (r.code === 0) return null;
  console.log(`\n--- ${t.id} failed (exit ${r.code})\n${r.text.split('\n').slice(-120).join('\n')}`);
  return { id: t.id, project: 'code@small tests', title: `[${t.id}] ${t.title}`, rules: failedNames(r.text).slice(0, 5) };
}

/** Do the checks match the app? → { failing: [] | [one], page: what the summary says }. */
export async function matchesApp(base, read = coverage) {
  const fail = (text) => [{ id: 'SRC-COVERAGE', project: 'code@the checks', title: `[SRC-COVERAGE] ${text}`, rules: [] }];
  try {
    const r = await read({ base });
    const [first, ...more] = r.problems;
    const page = `## Do the checks match the app?\n\n${first && !r.stops ? '_Only a warning: `stopRelease` is off in scripts/check-coverage/map.json._\n\n' : ''}${words(r)}`;
    return { failing: r.stops ? fail(`${first.text}${more.length ? ` And ${more.length} more.` : ''}`) : [], page };
  } catch (e) {
    const why = `The checks could not be compared with the app: ${String(e.message).split('\n')[0]}`;
    let stops = true;
    try { stops = readMap().stopRelease !== false; } catch { /* the map itself is broken */ }
    return { failing: stops ? fail(why) : [], page: `## Do the checks match the app?\n\n${why}\n` };
  }
}

/** The whole lane, everything at once; what failed runs once more on its own. */
export async function runSmall(repo, base, tests = [...siteTests(repo), ...bigTests(repo)]) {
  const total = { passed: 0, skipped: 0, failing: [], flaky: [], infra: null };
  const app = await matchesApp(base);
  total.page = app.page;
  total.failing.push(...app.failing);
  total.passed += app.failing.length ? 0 : 1;
  const big = tests.filter((t) => /^SRC-(game-server|backend)$/.test(t.id)), queue = tests.filter((t) => !big.includes(t));
  const bad = [];
  const one = async (t) => { const f = await attempt(t); if (f) bad.push([t, f]); else total.passed++; };
  // the two long ones beside the short ones, which take turns: two at a time
  await Promise.all([...big.map(one), ...[0, 1].map(async () => { while (queue.length) await one(queue.shift()); })]);
  for (const [t, f] of bad) {
    const again = await attempt(t);
    (again ? total.failing : total.flaky).push(again || f);
  }
  return total;
}
