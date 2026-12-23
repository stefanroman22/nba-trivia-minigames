// Processes of the upgrade check: one-off commands, servers, the throwaway Postgres. Only pids started here are ever stopped.
import { spawn, spawnSync } from 'node:child_process';
import { chownSync, closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { isPortOpen, waitForUrl } from '../../check-core/lib/stack.mjs';

/** A problem of the setup (build, port, unknown version), not of the release: exit 2. */
export class SetupError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const live = new Set(); // { name, pid, port }
let stopping = false; // once everything is being stopped, nothing new may start

/** The environment every child gets: this process's, minus anything that could name a real service or carry its key. */
const DROP = /^(DATABASE_URL|REDIS_URL|PG[A-Z]+|DJANGO_.*|VITE_.*|NEXT_PUBLIC_.*|VERCEL.*|RAILWAY.*|SUPABASE.*|MODERATION_.*|IMAGE_MODERATION_.*|MULTIPLAYER_.*|DATA_PUBLIC_BASE|QUESTIONS_PUBLIC_BASE|API_BASE_URL|CORS_.*|GH_TOKEN|GITHUB_TOKEN)$/;
export function childEnv(extra = {}) {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !DROP.test(k))), NEXT_TELEMETRY_DISABLED: '1', PYTHONUNBUFFERED: '1', ...extra };
}

export const tail = (file, n = 25) => { try { return readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-n).join('\n'); } catch { return ''; } };

function start(name, cmd, args, { cwd, env, logDir, uid, gid, port }) {
  if (stopping) throw new Error(`${name} not started: the check is stopping`);
  mkdirSync(logDir, { recursive: true });
  const log = path.join(logDir, `${name}.log`);
  const fd = openSync(log, 'a');
  const child = spawn(cmd, args, { cwd, env: env || childEnv(), detached: true, stdio: ['ignore', fd, fd], uid, gid });
  closeSync(fd);
  const entry = { name, pid: child.pid, port, log, child };
  live.add(entry);
  const done = new Promise((resolve) => { child.once('error', (e) => resolve({ error: e })); child.once('exit', (code) => resolve({ code })); });
  done.then(() => live.delete(entry));
  return { entry, done };
}

/** Run a command to its end; its output goes to <logDir>/<name>.log. → the log's text. Throws with the log's tail. */
export async function sh(name, cmd, args, opts) {
  const { entry, done } = start(name, cmd, args, opts);
  const { code, error } = await done;
  if (error || code !== 0) throw new Error(`${name} failed (${error ? error.message : `exit ${code}`}), log ${entry.log}\n${tail(entry.log)}`);
  return readFileSync(entry.log, 'utf8');
}

/** Start a server and wait until `url` answers. → its entry (for stop). */
export async function serve(name, cmd, args, { url, timeout = 90_000, ...opts }) {
  const { entry } = start(name, cmd, args, opts);
  await waitForUrl(url, timeout, entry);
  return entry;
}

function signal(entry, sig) { try { process.kill(-entry.pid, sig); } catch { /* already gone */ } }

/** Stop a server started here and wait until its port is free again. */
export async function stop(entry) {
  if (!live.has(entry)) return;
  signal(entry, 'SIGTERM');
  for (let i = 0; i < 100 && (live.has(entry) || (entry.port && await isPortOpen(entry.port))); i++) {
    if (i === 50) signal(entry, 'SIGKILL');
    await sleep(100);
  }
  if (entry.port && await isPortOpen(entry.port)) throw new SetupError(`port ${entry.port} is still in use after stopping ${entry.name}`);
}

export async function stopAll() { stopping = true; for (const e of [...live].reverse()) await stop(e).catch((err) => console.error(String(err.message))); }

export async function requireFreePorts(ports) {
  for (const p of ports) if (await isPortOpen(p)) throw new SetupError(`port ${p} is already in use`);
}

/** A throwaway Postgres cluster from the binaries in `binDir`, trust auth, localhost only. → its URL. */
export async function startPostgres(binDir, { workDir, logDir, port }) {
  const data = path.join(workDir, 'pg');
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true, mode: 0o700 });
  // Postgres refuses to run as root.
  const id = process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
  if (id.uid) chownSync(data, id.uid, id.gid);
  const opts = { cwd: '/', logDir, env: childEnv({ LC_ALL: 'C' }), ...id };
  await sh('pg-initdb', path.join(binDir, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], opts);
  const { entry } = start('postgres', path.join(binDir, 'postgres'), ['-D', data, '-p', String(port), '-c', 'listen_addresses=localhost', '-c', 'unix_socket_directories=', '-c', 'fsync=off'], { ...opts, port });
  for (let i = 0; i < 100; i++) {
    if (spawnSync(path.join(binDir, 'pg_isready'), ['-h', 'localhost', '-p', String(port), '-q']).status === 0) return `postgres://postgres@localhost:${port}/postgres`;
    if (!live.has(entry)) break;
    await sleep(100);
  }
  throw new Error(`Postgres did not start\n${tail(entry.log)}`);
}
