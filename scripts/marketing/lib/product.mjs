// The product numbers: scripts/marketing/product_stats.py (Django ORM, read-only transaction) in a child process.
// The database URL is given to that child only: MARKETING_DATABASE_URL (a read-only role, preferred) else DATABASE_URL.
//   mode 'auto'  run when one of the two is set, else skip (a run without a database is a normal week)
//   mode 'local' run against whatever backend/.env or sqlite the checkout has (a developer's machine)
//   mode 'off'   skip
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';

/** The python to use: the backend's venv when it exists, else python3 / python on PATH. */
export function pythonFor(root) {
  const venv = WIN ? path.join(root, 'backend', '.venv', 'Scripts', 'python.exe') : path.join(root, 'backend', '.venv', 'bin', 'python');
  if (existsSync(venv)) return venv;
  return WIN ? 'python' : 'python3';
}

/** The child's env → { env, source: 'marketing'|'database'|'local' } | null (nothing to read in 'auto'). */
export function productEnv(env, mode) {
  if (mode === 'off') return null;
  const url = env.MARKETING_DATABASE_URL?.trim() || env.DATABASE_URL?.trim() || '';
  if (!url && mode !== 'local') return null;
  const out = { ...env };
  delete out.MARKETING_DATABASE_URL;
  if (url) out.DATABASE_URL = url;
  for (const k of ['GOOGLE_SEO_CLIENT_ID', 'GOOGLE_SEO_CLIENT_SECRET', 'GOOGLE_SEO_REFRESH_TOKEN', 'NOTION_TOKEN', 'SLACK_BOT_TOKEN', 'CHECKS_STATE_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']) delete out[k];
  return { env: out, source: env.MARKETING_DATABASE_URL?.trim() ? 'marketing' : url ? 'database' : 'local' };
}

/**
 * Runs product_stats.py → { ok: true, data, file, via } | { ok: false, why }. The script prints one JSON document
 * (or, with --out, writes it). Its stderr is one line without the URL (product_stats.py replaces a message that
 * contains it); this function also cuts anything after "://" defensively.
 */
export function readProduct({ root, mode = 'auto', env = process.env, now = null, outFile, spawn = spawnSync, timeoutMs = 180_000 }) {
  const e = productEnv(env, mode);
  if (!e) return { ok: false, why: mode === 'off' ? 'off (--product off)' : 'no database configured (MARKETING_DATABASE_URL / DATABASE_URL)' };
  const args = [path.join(root, 'scripts', 'marketing', 'product_stats.py'), '--out', outFile, ...(now ? ['--now', new Date(now).toISOString()] : [])];
  const r = spawn(pythonFor(root), args, { cwd: root, env: e.env, encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
  if (r.status !== 0) {
    const why = String(r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n').pop().replace(/\S*:\/\/\S*/g, '<url>');
    return { ok: false, why: why.slice(0, 200) };
  }
  try { return { ok: true, data: JSON.parse(readFileSync(outFile, 'utf8')), file: outFile, via: e.source }; } catch { return { ok: false, why: 'product_stats.py wrote no JSON' }; }
}
