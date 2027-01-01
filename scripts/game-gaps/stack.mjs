#!/usr/bin/env node
// The whole site on this machine for playing a game by hand or by script: backend, game server with the stand-in bot on
// (the check stack has it off), and `next dev`, with the published questions.
//   node scripts/game-gaps/stack.mjs start [--web 5173 --django 8000 --socket 4000] [--repo <dir>]   a second set of ports = a second stack
//   node scripts/game-gaps/stack.mjs stop  [--web 5173]
// The questions come through a small local copy: the public data host sometimes refuses an automated browser.
import { spawn, execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { djangoEnv, isPortOpen, updateStack, venvPython, waitForUrl } from '../check-core/lib/stack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA_HOST = process.env.GAME_GAPS_DATA || 'https://nba-minigames-data.vercel.app';
const DIR = path.join(ROOT, '.game-gaps');
const WIN = process.platform === 'win32';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i < 0 ? fallback : rest[i + 1]; };
const web = Number(opt('web', 5173)), django = Number(opt('django', 8000)), socket = Number(opt('socket', 4000)), data = web + 7;
const repo = path.resolve(opt('repo', ROOT));
const FILE = path.join(DIR, `stack-${web}.json`);

function serveData() {
  const mem = new Map();
  http.createServer((q, s) => {
    const url = q.url.split('?')[0];
    const send = (body) => { s.writeHead(body ? 200 : 404, { 'access-control-allow-origin': '*', 'content-type': 'application/json' }); s.end(body || ''); };
    if (!/^\/[\w./-]+$/.test(url) || url.includes('..')) return send(null);
    if (mem.has(url)) return send(mem.get(url));
    execFile('curl', ['-sf', '--retry', '3', '--retry-delay', '3', '-m', '25', DATA_HOST + url], { encoding: 'buffer', maxBuffer: 5e7 }, (err, body) => {
      if (err) console.log('miss', url); else mem.set(url, body);
      send(err ? null : body);
    });
  }).listen(data);
}

const kill = (pid) => { try { if (WIN) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F']); else process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ } };

async function start() {
  for (const port of [web, django, socket, data]) if (await isPortOpen(port)) { console.error(`port ${port} is in use: stop what runs there, or pass other ports`); process.exit(1); }
  mkdirSync(DIR, { recursive: true });
  const pids = [];
  const run = (name, file, args, options = {}) => {
    const log = openSync(path.join(DIR, `${name}-${web}.log`), 'w');
    const child = spawn(file, args, { cwd: repo, detached: true, stdio: ['ignore', log, log], ...options, env: { ...process.env, NBA_DEV_ENV_SKIP: '1', ...options.env } });
    child.unref();
    pids.push(child.pid);
  };
  const py = venvPython(repo), backend = path.join(repo, 'backend');
  const secret = 'local-game-gaps';
  const env = djangoEnv({ DJANGO_DEBUG: 'True', CORS_ALLOWED_ORIGINS: `http://localhost:${web}`, MULTIPLAYER_SHARED_SECRET: secret });
  execFileSync(py, ['manage.py', 'migrate', '--noinput'], { cwd: backend, env, stdio: 'ignore' });
  const save = () => writeFileSync(FILE, JSON.stringify({ web, django, socket, data, repo, pids }));
  // The test accounts (phone.mjs) only sign in to a stack that is on record as local.
  updateStack({ django, socket, web }, { mode: 'dev', repo, ports: { django, socket, web }, base: `http://localhost:${web}`, api: `http://localhost:${django}`, socket: `http://localhost:${socket}`, relayKey: secret, keepStack: true }, []);
  const dataUrl = `http://localhost:${data}`, api = `http://localhost:${django}`;
  run('data', process.execPath, [fileURLToPath(import.meta.url), 'data', '--web', String(web)]);
  run('django', py, ['manage.py', 'runserver', String(django), '--noreload'], { cwd: backend, env });
  run('socket', process.execPath, ['src/index.js'], { cwd: path.join(repo, 'multiplayer_server'), env: { PORT: String(socket), API_BASE_URL: api, CORS_ORIGINS: `http://localhost:${web}`, DATA_PUBLIC_BASE: dataUrl, MULTIPLAYER_SHARED_SECRET: secret } });
  run('web', process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', String(web)], { env: { VITE_BACKEND_URL: `${api}/api`, VITE_SOCKET_URL: `http://localhost:${socket}`, VITE_DATA_BASE: dataUrl } });
  save();
  await waitForUrl(`${api}/api/health/`, 60_000);
  await waitForUrl(`http://localhost:${web}/`, 180_000);
  console.log(`ready: http://localhost:${web}  (backend ${django}, game server ${socket}, logs in .game-gaps/)`);
}

function stop() {
  if (!existsSync(FILE)) return console.log('nothing to stop');
  for (const pid of JSON.parse(readFileSync(FILE, 'utf8')).pids) kill(pid);
  rmSync(FILE);
  console.log('stopped');
}

if (cmd === 'data') serveData();
else if (cmd === 'stop') stop();
else if (cmd === 'start') await start().catch((err) => { console.error(err.message); stop(); process.exit(1); });
else { console.error('usage: stack.mjs start|stop [--web n --django n --socket n] [--repo dir]'); process.exit(2); }
