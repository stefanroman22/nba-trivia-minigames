// The Search Console MCP server for a chat session (.mcp.json → "search-console"): starts the open-source
// mcp-search-console (MIT, read-only here) with the service account key from the env var GSC_CREDENTIALS. The key may
// be the raw JSON or that JSON in base64, which fits on the one line an environment variable has. Without a key the
// server still starts and its tools answer with an authentication error. The key is never printed.
// The weekly SEO run does not use this: it has its own client (lib/gsc-client.mjs).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The reviewed version; read its diff before raising it. DEPS_UNTIL holds its dependencies at the same review date. */
export const PACKAGE = 'mcp-search-console==0.6.0';
export const DEPS_UNTIL = '2026-12-20';

/** GSC_CREDENTIALS (raw JSON or base64) → the JSON on one line, or null when unset. Throws without quoting the value. */
export function credentialsJson(value) {
  const text = value?.trim();
  if (!text) return null;
  let doc;
  try {
    doc = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('GSC_CREDENTIALS is neither JSON nor base64 of JSON');
  }
  if (doc?.type !== 'service_account' || !doc.client_email || !doc.private_key) throw new Error('GSC_CREDENTIALS is not a service account key');
  return JSON.stringify(doc);
}

/** The server's env: read-only (no write or delete tools), service account only (no browser login). */
export function serverEnv(env = process.env) {
  const { GSC_CREDENTIALS, GSC_ALLOW_WRITE, GSC_ALLOW_DESTRUCTIVE, ...rest } = env; // eslint-disable-line no-unused-vars
  const key = credentialsJson(GSC_CREDENTIALS);
  return { ...rest, GSC_SKIP_OAUTH: 'true', ...(key && { GSC_CREDENTIALS: key }) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let env;
  try {
    env = serverEnv();
  } catch (e) {
    console.error(`gsc-mcp: ${e.message}`);
    process.exit(1);
  }
  const child = spawn('uvx', ['--exclude-newer', DEPS_UNTIL, PACKAGE], { stdio: 'inherit', env });
  child.on('error', (e) => { console.error(`gsc-mcp: uvx did not start (${e.code}); install uv: https://docs.astral.sh/uv/`); process.exit(1); });
  child.on('exit', (code) => process.exit(code ?? 1));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
}
