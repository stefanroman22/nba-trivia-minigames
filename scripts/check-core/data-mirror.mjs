#!/usr/bin/env node
// A saved copy of the published game data for the checks (docs/testers/PARALLEL_CHECKS.md "Game data"). The checks open a
// fresh browser per test, so against the real host one full run asks it for thousands of files, and those count against the
// hosting plan's monthly requests (2026-12-31: the account went over its 1,000,000). Every file but the manifest carries the
// first 12 hex of its own SHA-256 in its name, so a saved one never goes stale; only the manifest is asked for again.
//   node scripts/check-core/data-mirror.mjs fill  --dir <dir> [--from <url>]
//        saves what <dir> misses; `new=<files>` in $GITHUB_OUTPUT. The host down: the saved manifest counts, if complete
//   node scripts/check-core/data-mirror.mjs serve --dir <dir> [--from <url>] [--port 8399]
//        serves <dir> on localhost; a missing file is fetched once and saved. Point the checks at it with
//        UI_CHECK_DATA_BASE = http://localhost:<port>
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST = 'https://nba-minigames-data.vercel.app';
const MANIFEST = 'manifest.json';
const PARALLEL = 24;
const NAME = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.([0-9a-f]{12})\.json$/;

const sha12 = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

/** A published path, or null: only plain names, so nothing outside the folder can be read or written. */
export const safePath = (p) => (p === MANIFEST || NAME.test(p) ? p : null);
/** Are these the bytes the name promises? The manifest has no such name: it must be JSON with games. */
export function genuine(p, bytes) {
  if (p !== MANIFEST) return NAME.exec(p)?.[1] === sha12(bytes);
  try { return !!JSON.parse(bytes).games; } catch { return false; }
}

/** The copy in `dir` of what `from` publishes. `asked` counts the requests made to the real host. */
export function mirror({ dir, from = HOST, get = fetch }) {
  const self = { asked: 0 };
  const file = (p) => path.join(dir, p);
  const saved = (p) => {
    if (!existsSync(file(p))) return null;
    const bytes = readFileSync(file(p));
    return genuine(p, bytes) ? bytes : null;
  };
  self.saved = saved;
  self.fetch = async (p) => {
    for (let t = 1; ; t++) {
      try {
        self.asked++;
        const r = await get(`${from}/${p}`, { signal: AbortSignal.timeout(20_000) });
        if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
        const bytes = Buffer.from(await r.arrayBuffer());
        if (!genuine(p, bytes)) throw new Error(`${p}: not the published file`);
        mkdirSync(path.dirname(file(p)), { recursive: true });
        const tmp = `${file(p)}.${process.pid}.${self.asked}.tmp`;
        writeFileSync(tmp, bytes);
        renameSync(tmp, file(p));
        return bytes;
      } catch (e) {
        if (t >= 3) throw e;
        await new Promise((r) => setTimeout(r, 500 * t));
      }
    }
  };
  const busy = new Map(); // two tests asking for the same missing file: one request
  self.read = async (p) => {
    const have = saved(p);
    if (have) return have;
    if (!busy.has(p)) busy.set(p, self.fetch(p).finally(() => busy.delete(p)));
    return busy.get(p);
  };
  /** The newest manifest; the saved one when the host does not answer. */
  self.manifest = async () => {
    try { return await self.fetch(MANIFEST); } catch (e) {
      const old = saved(MANIFEST);
      if (!old) throw e;
      console.log(`data-mirror: ${e.message}; using the saved manifest`);
      return old;
    }
  };
  return self;
}

/** Every file a manifest publishes, the question files its indexes list included. */
export async function publishedFiles(manifest, read) {
  const files = new Set([manifest.names, manifest.question_names]);
  for (const g of Object.values(manifest.games)) {
    for (const p of [g.file, g.index, ...(g.chunks ?? []), ...Object.values(g.lookups ?? {})]) files.add(p);
    if (!g.index) continue;
    const index = JSON.parse(await read(g.index));
    for (const [qid, sha] of Object.entries(index.files)) files.add(`${index.game}/${qid}.${sha}.json`);
  }
  files.delete(undefined);
  files.delete(null);
  const odd = [...files].filter((p) => !safePath(p));
  if (odd.length) throw new Error(`the manifest names files this copy does not know how to save: ${odd.slice(0, 3).join(', ')}`);
  return [...files];
}

export async function fill(m) {
  const manifest = JSON.parse(await m.manifest());
  const files = await publishedFiles(manifest, m.read);
  const missing = files.filter((p) => !m.saved(p));
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < missing.length) await m.read(missing[next++]); }));
  return { version: manifest.version, files: files.length, asked: m.asked };
}

export function serve(m, port) {
  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60' });
      res.end(body);
    };
    const p = safePath(new URL(req.url, 'http://localhost').pathname.slice(1));
    if (!p) return send(404, '{}');
    try { send(200, await m.read(p)); } catch (e) {
      console.log(`data-mirror: ${e.message}`);
      send(/HTTP 404/.test(e.message) ? 404 : 502, '{}');
    }
  });
  return new Promise((done, fail) => { server.on('error', fail); server.listen(port, () => done(server)); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [what, ...rest] = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < rest.length; i += 2) o[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (!['fill', 'serve'].includes(what) || !o.dir) { console.error('data-mirror: fill|serve --dir <dir> [--from <url>] [--port <port>]'); process.exit(2); }
  const m = mirror({ dir: path.resolve(o.dir), from: (o.from || HOST).replace(/\/+$/, '') });
  if (what === 'fill') {
    const r = await fill(m);
    console.log(`data-mirror: ${r.files} files of version ${r.version} saved, ${r.asked} request(s) to the real host`);
    // The manifest is always asked for; anything beyond it is a new file worth keeping.
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new=${Math.max(0, r.asked - 1)}\n`);
  } else {
    if (!m.saved(MANIFEST)) await m.manifest();
    const port = Number(o.port || 8399);
    await serve(m, port);
    console.log(`data-mirror: http://localhost:${port} serves ${path.resolve(o.dir)}`);
  }
}
